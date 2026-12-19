#!/usr/bin/env node
/* ================================================================
   test-bridge.js — prueba el PUENTE v6.2.3 (bridge.js) sin internet
   ================================================================
   Simula el flujo completo de la app:

     1. El índice semilla responde "rent a girlfriend" al instante
        (el servidor está bloqueado por el WAF y aún así responde).
     2. La app "abre" la búsqueda con su IP móvil y le trae el HTML
        al servidor → POST /v1/ultra/parse-search (simulado con un
        fixture con la estructura real de la web).
     3. El servidor parsea, devuelve las URLs exactas /es/detail/…,
        y las graba en ultra-index.json.
     4. La siguiente búsqueda del MISMO título responde en modo
        "index" (0 ms, sin tocar la web).
     5. Un título desconocido → modo "puente" con el plan para la app.

   Uso:  node test-bridge.js          (arranca el servidor solo en 8788)
   ================================================================ */
"use strict";

const fs = require("fs");
const path = require("path");

/* fixture: HTML de búsqueda con la estructura del ecosistema
   (enlaces /es/detail/{tipo}/{ID}, título en el anchor, póster en img) */
const FIXTURE_SEARCH = `<!DOCTYPE html>
<html lang="es"><head><title>Buscar: rent a girlfriend - SoloLatino</title></head>
<body>
<div class="search-results">
  <a href="/es/detail/drama/FHlVhWt6O4KFZJnoMQejq-Rent-a-Girlfriend/1">
    <img src="https://latino.solo-latino.com/img/rent-a-girlfriend.jpg" alt="Rent a Girlfriend">
    <h3>Rent a Girlfriend</h3><span>2020 · Anime · 12 capítulos</span>
  </a>
  <a href="/es/detail/movie/ZZk9XqTestMovie99-Blue-Lock-Movie">
    <img src="/img/bluelock.jpg" alt="Blue Lock Movie">
    <h3>Blue Lock: La película</h3><span>2024 · Película</span>
  </a>
  <a href="/es/detail/drama/AaBbCcDdEeFf00112233-Frieren-Sousou-no-Douka">
    <img src="/img/frieren.webp" alt="Frieren">
    <h3>Sousou no Frieren</h3><span>2023 · Anime</span>
  </a>
</div>
</body></html>`;

/* página de bloqueo de Cloudflare (la app NO debe enviar esto, pero si
   lo envía el servidor debe explicar el problema) */
const FIXTURE_BLOCKED = `<!DOCTYPE html><html lang="en-US"><head>
<title>Attention Required! | Cloudflare</title></head>
<body><h1>Attention Required! | Cloudflare</h1></body></html>`;

let PASS = 0, FAIL = 0;
function chk(name, expected, real) {
  if (String(expected) === String(real)) { PASS++; console.log("  ✓ " + name); }
  else { FAIL++; console.log("  ✗ " + name + "  → esperado [" + expected + "] real [" + real + "]"); }
}

(async () => {
  /* ---------- arranque del servidor en 8788 ---------- */
  /* anti-zombis: si una corrida anterior dejó un servidor vivo en 8788,
     este test hablaría con él (índice viejo en memoria) y fallaría sin
     motivo. Detectarlo y avisar. */
  try {
    const prev = await fetch("http://127.0.0.1:8788/v1/health", { signal: AbortSignal.timeout(1500) });
    if (prev.ok) {
      console.error("✗ Hay un servidor Rx vivo en el puerto 8788 (¿zombi de una corrida\n" +
        "  anterior?). Mátalo antes de repetir el test:  pkill -f \"node server.js\"\n" +
        "  (o ciérralo) y vuelve a ejecutar.");
      process.exit(1);
    }
  } catch (e) { /* puerto libre: perfecto */ }
  process.env.PORT = "8788";
  process.chdir(__dirname);
  const { spawn } = require("child_process");
  const srv = spawn(process.execPath, ["server.js"], { stdio: ["ignore", "pipe", "pipe"] });
  let log = "";
  srv.stdout.on("data", d => { log += d; });
  srv.stderr.on("data", d => { log += d; });
  await new Promise(r => setTimeout(r, 2500));

  const BASE = "http://127.0.0.1:8788";
  const j = async (path, opts) => {
    const r = await fetch(BASE + path, opts);
    const t = await r.text();
    try { return { status: r.status, d: JSON.parse(t) }; } catch (e) { return { status: r.status, raw: t }; }
  };

  console.log("── PUENTE v6.2.3 · test del flujo completo ──\n");

  /* 1. el servidor está vivo y anuncia lo nuevo */
  const root = await j("/");
  chk("servidor arriba (v6.2.3)", "200", root.status);
  chk("raíz anuncia ultraParseSearch", "true", String(!!(root.d.endpoints || {}).ultraParseSearch));
  chk("raíz anuncia ultraIndex", "true", String(!!(root.d.endpoints || {}).ultraIndex));

  /* 2. ÍNDICE semilla: rent a girlfriend responde ÉL SOLO (bloqueado igual) */
  const f1 = await j("/v1/ultra/find?q=" + encodeURIComponent("rent a girlfriend") + "&ep=1");
  chk("find rent-a-girlfriend → 200", "200", f1.status);
  chk("modo index (semilla)", "index", f1.d.mode);
  chk("items[0].url EXACTA con episodio",
    "https://latino.solo-latino.com/es/detail/drama/FHlVhWt6O4KFZJnoMQejq-Rent-a-Girlfriend/1",
    f1.d.items[0].url);
  chk("trae las 9 webs (urls)", "9", String(Object.keys(f1.d.items[0].urls || {}).length));
  chk("url de playspelis también", "https://video.playspelis.com/es/detail/drama/FHlVhWt6O4KFZJnoMQejq-Rent-a-Girlfriend/1", (f1.d.items[0].urls || {}).playspelis);

  /* 3. la app trae el HTML de una búsqueda nueva (simulada) */
  const ps = await j("/v1/ultra/parse-search", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ q: "frieren", host: "latino.solo-latino.com", html: FIXTURE_SEARCH, ep: 3 })
  });
  chk("parse-search → 200", "200", ps.status);
  chk("parsea 3 fichas", "3", String(ps.d.total));
  chk("top match = Frieren", "true", String(/frieren/i.test(ps.d.items[0].title)));
  chk("grabó 3 en el índice", "3", String(ps.d.recorded));
  chk("URL del episodio 3 construida",
    "https://latino.solo-latino.com/es/detail/drama/AaBbCcDdEeFf00112233-Frieren-Sousou-no-Douka/3",
    ps.d.items[0].url);
  chk("póster extraído del <img>", "true", String(/^https?:\/\//.test(ps.d.items[0].poster || "")));

  /* 4. HTML crudo (sin JSON) también vale */
  const ps2 = await j("/v1/ultra/parse-search?q=frieren&host=latino.solo-latino.com&ep=1", {
    method: "POST",
    headers: { "content-type": "text/html" },
    body: FIXTURE_SEARCH
  });
  chk("parse-search HTML crudo → 200", "200", ps2.status);
  chk("sigue encontrando fichas", "3", String(ps2.d.total));

  /* 5. la SEGUNDA búsqueda de frieren ya la responde el servidor solo */
  const f2 = await j("/v1/ultra/find?q=" + encodeURIComponent("sousou no frieren") + "&ep=3");
  chk("2ª búsqueda de frieren → modo index", "index", f2.d.mode);
  chk("URL correcta para ep 3",
    "https://latino.solo-latino.com/es/detail/drama/AaBbCcDdEeFf00112233-Frieren-Sousou-no-Douka/3",
    f2.d.items[0].url);

  /* 6. título desconocido → PUENTE con plan completo */
  const f3 = await j("/v1/ultra/find?q=" + encodeURIComponent("shingeki no kyojin") + "&ep=5");
  chk("desconocido → modo puente", "puente", f3.d.mode);
  chk("plan con 4 pasos", "4", String((f3.d.plan || {}).paso4 ? 4 : 0));
  chk("plan trae endpoint POST", "true", String((f3.d.plan || {}).parseEndpoint || "").includes("parse-search"));
  chk("plan trae snippet JS listo", "true", String((f3.d.plan || {}).snippetJS || "").includes("fetch"));
  chk("searchUrls de las 9 webs", "9", String((f3.d.items || []).length));

  /* 7. la app envía por error la página de bloqueo → error claro */
  const ps3 = await j("/v1/ultra/parse-search", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ q: "x", html: FIXTURE_BLOCKED })
  });
  chk("HTML de bloqueo detectado", "400", String(ps3.status));
  chk("explica que es la página de Cloudflare", "true", String((ps3.d.error || "")).includes("Cloudflare"));

  /* 8. estado del índice */
  const ix = await j("/v1/ultra/index");
  chk("index visible", "200", String(ix.status));
  chk("index creció (>= 5 títulos)", "true", String((ix.d.total || 0) >= 5));

  /* 9. el índice quedó persistido en disco */
  const onDisk = fs.existsSync(path.join(__dirname, "ultra-index.json"));
  chk("ultra-index.json persistido", "true", String(onDisk));

  /* 10. POST a otra ruta sigue prohibido */
  const bad = await j("/v1/health", { method: "POST" });
  chk("POST en otra ruta → 405", "405", String(bad.status));

  srv.kill("SIGKILL"); /* v6.2.3: SIGKILL para no dejar zombis en 8788 */
  await new Promise(r => setTimeout(r, 300));
  console.log("\nPUENTE: " + PASS + " ✓ · " + FAIL + " ✗");
  process.exit(FAIL ? 1 : 0);
})().catch(e => { console.error("test-bridge falló:", e); process.exit(1); });
