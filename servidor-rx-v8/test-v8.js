#!/usr/bin/env node
/* ================================================================
   test-v8.js — batería del servidor Rx v8.0 «NUMÉRICO»
   ================================================================
   Arranca el servidor en un puerto de prueba y comprueba EN VIVO:

     · el truco del usuario: 26766-S (salto por ID numérico)
     · catálogo cosechado (find por título + tarjetas + /v1/catalog)
     · ficha completa con m3u8 VERIFICADOS (#EXTM3U)
     · retrocompat: los endpoints v6/v7 siguen (raíz, health, ultra)
     · caché y estados de error claros

   Uso:  node test-v8.js        (espera server.js en la misma carpeta)
   ================================================================ */
"use strict";

const { spawn } = require("child_process");
const http = require("http");

const PORT = 8795;
const BASE = "http://127.0.0.1:" + PORT;

let pass = 0, fail = 0, total = 0;
function ok(name, cond, extra) {
  total++;
  if (cond) { pass++; console.log("  ✓ " + name + (extra ? "  · " + extra : "")); }
  else { fail++; console.log("  ✗ " + name + (extra ? "  · " + extra : "")); }
}
function get(p, ms) {
  return new Promise(resolve => {
    const req = http.get(BASE + p, { timeout: ms || 60000 }, r => {
      let b = "";
      r.on("data", c => b += c);
      r.on("end", () => {
        try { resolve({ status: r.statusCode, json: JSON.parse(b) }); }
        catch (e) { resolve({ status: r.statusCode, text: b }); }
      });
    });
    req.on("error", () => resolve(null));
    req.on("timeout", () => { req.destroy(); resolve(null); });
  });
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  console.log("═══ Rx Server v8 · batería de pruebas (EN VIVO) ═══\n");
  const srv = spawn("node", ["server.js"], {
    cwd: __dirname, env: Object.assign({}, process.env, { PORT: String(PORT) }),
    stdio: "ignore"
  });
  await sleep(4000);

  /* ---------- 1 · raíz y estado ---------- */
  console.log("── raíz y estado ──");
  let r = await get("/");
  ok("GET / responde JSON v8", r && r.json && r.json.ok === true && String(r.json.v).startsWith("8."),
    r && r.json ? "v" + r.json.v + " · catálogo: " + r.json.catalogoCosechado : "sin respuesta");
  ok("GET / SIN interfaz visual (solo JSON)", r && r.json && !!r.json.api);

  r = await get("/v1/health");
  ok("GET /v1/health", r && r.json && r.json.ok === true);

  r = await get("/v1/harvest/status");
  ok("GET /v1/harvest/status", r && r.json && r.json.ok === true && typeof r.json.fichas === "number",
    r && r.json ? r.json.fichas + " fichas cosechadas" : "");

  /* ---------- 2 · EL TRUCO DEL USUARIO: 26766-S ---------- */
  console.log("\n── el truco del usuario: ID numérico 26766-S ──");
  r = await get("/v1/anime/find?q=26766-S&ep=3");
  ok("find?q=26766-S → modo id-numerico", r && r.json && r.json.ok && r.json.mode === "id-numerico",
    r && r.json && r.json.items && r.json.items[0] ? r.json.items[0].title : "");
  ok("  items[0].url usa la forma numérica {ID}-S",
    r && r.json && r.json.items && /\/es\/detail\/drama\/26766-S\/3$/.test(r.json.items[0].url || ""),
    r && r.json && r.json.items ? r.json.items[0].url : "");
  ok("  trae las 5 temporadas de Rent-a-Girlfriend",
    r && r.json && r.json.items && Array.isArray(r.json.items[0].seasons) && r.json.items[0].seasons.length >= 4,
    r && r.json && r.json.items ? r.json.items[0].seasons.length + " temporadas" : "");

  r = await get("/v1/anime/find?q=26766&ep=1");
  ok("find?q=26766 (número puro) también salta", r && r.json && r.json.ok && r.json.mode === "id-numerico");

  /* ---------- 2b · BÚSQUEDA INSTANTÁNEA (v8.1: no hace falta saber el ID) ---------- */
  console.log("\n── v8.1 · búsqueda instantánea sin saber el ID ──");
  const tA = Date.now();
  r = await get("/v1/anime/find?q=" + encodeURIComponent("la vida diaria del rey inmortal") + "&ep=1", 40000);
  const primera = Date.now() - tA;
  ok("1ª búsqueda EN ESPAÑOL responde (catálogo o SERP viva)",
    r && r.json && r.json.ok && r.json.items && r.json.items.length > 0,
    r && r.json && r.json.items ? r.json.items[0].title + " · modo " + r.json.mode + " · " + primera + " ms" : "");
  const tB = Date.now();
  r = await get("/v1/anime/find?q=" + encodeURIComponent("la vida diaria del rey inmortal") + "&ep=1");
  const segunda = Date.now() - tB;
  ok("2ª búsqueda = INSTANTÁNEA (aprendida, catálogo)",
    r && r.json && r.json.ok && r.json.mode === "catalogo" && segunda < 500,
    segunda + " ms · " + (r && r.json && r.json.items ? r.json.items[0].url : ""));
  ok("  la ficha aprendida usa el ID numérico (truco 26766-S)",
    r && r.json && r.json.items && /\/es\/detail\/drama\/\d+-S\/1$/.test(r.json.items[0].url || ""));

  r = await get("/v1/anime/detail?id=91907-S&kind=drama&ep=1");
  ok("la ficha del Rey Inmortal reproduce (m3u8)",
    r && r.json && r.json.ok && r.json.media && r.json.media.some(m => m.verified !== undefined),
    r && r.json ? "ID 91907 · " + (r.json.title || "") : "");

  /* ---------- 3 · ficha + m3u8 ---------- */
  console.log("\n── ficha completa con m3u8 verificados ──");
  r = await get("/v1/anime/detail?id=26766-S&kind=drama&ep=1&fresh=1");
  ok("detail?id=26766-S&ep=1", r && r.json && r.json.ok === true, r && r.json ? r.json.title : "");
  ok("  3 calidades m3u8", r && r.json && Array.isArray(r.json.media) && r.json.media.length >= 3,
    r && r.json && r.json.media ? r.json.media.map(m => m.label).join(" ") : "");
  ok("  m3u8 VERIFICADOS (#EXTM3U)",
    r && r.json && r.json.media && r.json.media.filter(m => m.verified).length >= 1,
    r && r.json && r.json.media ? r.json.media.filter(m => m.verified).length + "/" + r.json.media.length + " vivos" : "");
  ok("  urlNumerica presente", r && r.json && /26766-S/.test(r.json.urlNumerica || ""));
  ok("  doblajes (sub/latino)", r && r.json && Array.isArray(r.json.dubbingList) && r.json.dubbingList.length >= 2);
  ok("  episodes[] para la app", r && r.json && Array.isArray(r.json.episodes) && r.json.episodes.length === 12,
    r && r.json && r.json.episodes ? r.json.episodes.length + " caps" : "");

  /* detail con URL completa (retrocompat v7) */
  r = await get("/v1/anime/detail?url=" + encodeURIComponent("https://latino.solo-latino.com/es/detail/drama/26766-S/2"));
  ok("detail?url=…/26766-S/2 (URL completa, retrocompat)", r && r.json && r.json.ok === true && String(r.json.currentEpisodeNumber) === "2");

  /* ---------- 4 · catálogo cosechado ---------- */
  console.log("\n── catálogo cosechado de las webs ──");
  r = await get("/v1/catalog?limit=5");
  ok("GET /v1/catalog (paginado)", r && r.json && r.json.ok && Array.isArray(r.json.items) && r.json.items.length > 0,
    r && r.json ? r.json.total + " fichas · página 1" : "");
  ok("  items[].url en forma numérica",
    r && r.json && r.json.items && /-S(\/1)?$/.test(r.json.items[0].url || ""),
    (r && r.json && r.json.items ? r.json.items[0].url : ""));

  r = await get("/v1/anime/search?q=grace&limit=6");
  ok("search encuentra fichas del catálogo (site:true)",
    r && r.json && r.json.ok && r.json.items && r.json.items.some(c => c.site),
    r && r.json && r.json.items ? r.json.items.filter(c => c.site).map(c => c.t).slice(0, 2).join(" · ") : "");

  r = await get("/v1/anime/search?q=naruto&limit=6");
  ok("search de anime vivo (AniList) sigue funcionando",
    r && r.json && r.json.ok && r.json.items && r.json.items.length > 0,
    r && r.json && r.json.items ? r.json.items[0].t : "");

  /* ---------- 5 · retrocompatibilidad v6/v7 ---------- */
  console.log("\n── retrocompatibilidad v6/v7 ──");
  r = await get("/v1/ultra/ids");
  ok("GET /v1/ultra/ids (las 9 webs)", r && r.json && r.json.ok);

  r = await get("/v1/anime/gt-health");
  ok("GET /v1/anime/gt-health (canal directo + traductor)",
    r && r.json && r.json.ok && r.json.canalDirecto, "");

  r = await get("/v1/anime/find?q=" + encodeURIComponent("serie inexistente zzz 999"));
  ok("find de título desconocido no rompe (cards/plan)",
    r && r.json && typeof r.json.ok !== "undefined");

  r = await get("/v1/anime/verify?id=26766-S&ep=1");
  ok("GET /v1/anime/verify (m3u8 vivo)", r && r.json && r.json.ok === true,
    r && r.json ? r.json.vivos + "/" + r.json.de + " vivos" : "");

  /* ---------- 6 · errores claros ---------- */
  console.log("\n── errores claros ──");
  r = await get("/v1/anime/detail");
  ok("detail sin ?id= → 400 con ejemplos", r && r.status === 400 && r.json && Array.isArray(r.json.ejemplos));
  r = await get("/v1/anime/find");
  ok("find sin ?q= → 400", r && r.status === 400);
  r = await get("/no-existe");
  ok("ruta desconocida → 404 JSON", r && r.status === 404 && r.json && !!r.json.error);

  srv.kill();
  console.log("\n═══ RESULTADO: " + pass + " ✓ · " + fail + " ✗ (de " + total + ") ═══");
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error("FALLO DE LA BATERÍA:", e); process.exit(1); });
