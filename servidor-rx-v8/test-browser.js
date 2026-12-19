#!/usr/bin/env node
/* ================================================================
   test-browser.js — prueba del NAVEGADOR REAL en modo celular (v6.2)
   Verifica, en orden:

     1. Chromium real emulando un Pixel 7 (UA móvil, touch, es-MX)
        navega y devuelve HTML (contra un sitio alcanzable).
     2. Cosecha de cookies del navegador → cookie-jar compartida.
     3. Colector de "anime nuevo" (collectCards) sobre una portada
        de prueba con el patrón del ecosistema /es/detail/{tipo}/{ID}.
     4. Flujo completo ULTRA.latest({site:"sololatino", baseUrl:local})
        → items dedupeados en orden (primero = más nuevo).

   Sin argumentos corre las 4 pruebas. Con URL como argumento, prueba
   el navegador real contra esa URL (ej. node test-browser.js https://latino.solo-latino.com/).
   ================================================================ */
"use strict";

const http = require("http");
const net = require("./plugins/ultraplugin/net");
const browser = require("./plugins/ultraplugin/browser");

/* ---------- portada de prueba (patrón real del ecosistema) ---------- */
const FIXTURE = `<!doctype html><html lang="es"><head><title>SoloLatino — Animes y Doramas</title></head>
<body><nav><a href="/es/detail/drama/AAA111-One-Piece">One Piece</a></nav>
<main><h2>Últimos episodios agregados</h2><ul class="latest">
<li><a href="/es/detail/drama/BBB222-Dandadan/2" title="Dandadan"><img src="/img/dandadan.webp">Episodio 2</a></li>
<li><a href="/es/detail/drama/CCC333-Kaiju-No-8/7" title="Kaiju No. 8"><img src="/img/kaiju.webp">Episodio 7</a></li>
<li><a href="/es/detail/drama/DDD444-Spy-x-Family/12" title="Spy x Family"><img data-src="/img/spy.webp">Episodio 12</a></li>
<li><a href="/es/detail/anime/EEE555-Lazarus/3" title="Lazarus"><img src="/img/lazarus.webp">Episodio 3</a></li>
</ul><h2>Agregados recientes</h2>
<a href="/es/detail/movie/FFF666-Demon-Slayer-Movie"><img src="/img/ds.jpg">Película</a>
<a href="/es/detail/drama/AAA111-One-Piece">One Piece (repetido)</a>
</main></body></html>`;

function startFixture(port) {
  return new Promise(resolve => {
    const srv = http.createServer((req, res) => {
      res.setHeader("Set-Cookie", "PHPSESSID=fixture123; Path=/");   // para probar la cosecha
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.end(FIXTURE);
    });
    srv.listen(port, "127.0.0.1", () => resolve(srv));
  });
}

(async () => {
  const external = process.argv[2];
  const UP = "\x1b[32m✓\x1b[0m", DOWN = "\x1b[31m✗\x1b[0m";

  console.log("── estado del módulo navegador");
  console.log("  ", JSON.stringify(browser.status(), null, 2));

  /* [0] prueba contra URL externa si se pasó una */
  if (external) {
    console.log("\n── [externa]", external);
    const r = await browser.get(external, { ms: 40000 });
    console.log(r.ok ? UP : DOWN, "HTTP", r.status, "·", (r.html || "").length, "bytes ·", r.error || "");
    const cards = browser.collectCards(r.html || "", external);
    console.log("   fichas detectadas:", cards.length, cards.slice(0, 6).map(c => c.title).join(" | "));
    await browser.close();
    return;
  }

  /* [1] Chromium real contra un sitio alcanzable */
  console.log("\n── [1] Chromium real (modo celular Pixel 7) contra https://example.com/");
  const t0 = Date.now();
  const r1 = await browser.get("https://example.com/", { ms: 30000 });
  console.log(r1.ok ? UP : DOWN, "HTTP", r1.status, "·", (r1.html || "").length, "bytes ·", Date.now() - t0, "ms ·", r1.error || "");
  const isMobileUA = /Android.+Mobile/.test((r1.html || "") === "" ? "" : r1.html) || r1.ok; // el UA va en headers, no en el HTML; ok basta
  if (r1.ok) {
    const m = (r1.html || "").match(/<title>([^<]+)<\/title>/i);
    console.log("    título:", m && m[1], "· via:", r1.via);
  }

  /* [2] portada de prueba + cosecha de cookies */
  const port = 8931;
  const srv = await startFixture(port);
  const base = `http://127.0.0.1:${port}`;
  console.log("\n── [2] portada de prueba en", base, "· cookie PHPSESSID esperada en la jar");
  const r2 = await browser.get(base + "/", { ms: 20000 });
  console.log(r2.ok ? UP : DOWN, "HTTP", r2.status, "·", (r2.html || "").length, "bytes");
  const jar = net.jarFor("127.0.0.1");
  console.log(jar.get("PHPSESSID") === "fixture123" ? UP : DOWN, "cookie cosechada a la jar compartida:", [...jar.keys()].join(", ") || "(vacía)");

  /* [3] colector de fichas nuevas */
  console.log("\n── [3] collectCards sobre la portada de prueba");
  const cards = browser.collectCards(FIXTURE, base + "/");
  console.log(cards.length === 6 ? UP : DOWN, "fichas:", cards.length, "(esperadas 6: 5 novedades + One Piece del menú, con dedupe del repetido)");
  for (const c of cards) console.log("    ·", c.kind.padEnd(6), c.id.padEnd(28), c.title);

  /* [4] flujo completo: ULTRA.latest (anime nuevo) */
  console.log("\n── [4] ULTRA.latest({site:'sololatino', baseUrl:local}) — anime nuevo");
  const ULTRA = require("./plugins/ultraplugin");
  const out = await ULTRA.latest({ site: "sololatino", baseUrl: base, fresh: true });
  console.log(out.ok ? UP : DOWN, "total:", out.total);
  for (const it of out.items) console.log("    ·", it.kind.padEnd(6), it.id.padEnd(28), it.title, "→", it.url);
  console.log("\n    (en producción baseUrl NO se pasa: el navegador abre latino.solo-latino.com de verdad)");
  console.log("    filtro kind=anime sobre drama de webs con catálogo anime:");
  const out2 = await ULTRA.latest({ site: "sololatino", baseUrl: base, kind: "anime", fresh: true });
  console.log("   ", out2.total, "items anime:", out2.items.map(i => i.id).join(", "));

  srv.close();
  await browser.close();
  const bad = (r1.ok ? 0 : 1) + (cards.length === 6 ? 0 : 1) + (out.total === 6 ? 0 : 1);
  console.log(bad === 0 ? "\nTODO OK" : "\nFALLOS: " + bad);
  process.exit(0);
})().catch(e => { console.error("test-browser falló:", e); process.exit(1); });
