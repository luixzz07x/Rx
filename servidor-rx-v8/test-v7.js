#!/usr/bin/env node
/* test-v7.js — batería del servidor v7 (proxy traductor + anime + puente)
   Uso: node test-v7.js [baseUrl]   (default http://localhost:8787) */
"use strict";
const B = (process.argv[2] || "http://localhost:8787").replace(/\/+$/, "");
let pass = 0, fail = 0;
const ok = (name, cond, extra) => {
  if (cond) { pass++; console.log("  ✓ " + name + (extra ? " — " + extra : "")); }
  else { fail++; console.log("  ✗ " + name + (extra ? " — " + extra : "")); }
};
const get = async (p, ms) => {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), ms || 30000);
  try {
    const r = await fetch(B + p, { signal: c.signal });
    const txt = await r.text();
    try { return { status: r.status, json: JSON.parse(txt) }; }
    catch (e) { return { status: r.status, json: null, text: txt.slice(0, 200) }; }
  } catch (e) { return { status: 0, json: null, text: String(e.message) }; }
  finally { clearTimeout(t); }
};

(async () => {
  console.log("Batería v7 contra " + B + "\n");

  console.log("1) salud y versión");
  let r = await get("/v1/health", 15000);
  ok("GET /v1/health responde 200", r.status === 200);
  ok("versión 7.x", /^7\./.test(String(r.json && r.json.v)), "v=" + (r.json && r.json.v));
  ok("anime-db cargado (miles de títulos)", (r.json && r.json.animeDb || 0) > 4000, r.json && r.json.animeDb + " títulos");
  ok("traductor declarado", r.json && r.json.traductor && r.json.traductor.activo === true);

  console.log("\n2) raíz = JSON puro (nada visual)");
  r = await get("/", 10000);
  ok("GET / responde JSON", r.status === 200 && r.json && r.json.api === "json");
  ok("rol declarado: la app lleva el catálogo", /SOLO resolve/.test(String(r.json && r.json.rol)));
  ok("endpoints v7 documentados", r.json && r.json.endpoints && !!r.json.endpoints.animeDetail);

  console.log("\n3) catálogo de anime (cualquier título)");
  r = await get("/v1/anime/search?q=frieren&limit=5", 30000);
  ok("frieren → tarjetas", r.status === 200 && r.json.items.length > 0, r.json.items.length + " tarjetas");
  ok("tarjeta con póster y año", r.json.items[0].p && r.json.items[0].y);
  r = await get("/v1/anime/search?q=" + encodeURIComponent("rent a girlfriend") + "&limit=5", 30000);
  ok("rent a girlfriend → tarjetas", r.status === 200 && r.json.items.length > 0, r.json.items[0].t);
  r = await get("/v1/anime/search?q=" + encodeURIComponent("dragon ball"), 30000);
  ok("dragon ball → tarjetas", r.status === 200 && r.json.items.length > 0, r.json.items[0].t);

  console.log("\n4) find: título → URLs exactas");
  r = await get("/v1/anime/find?q=" + encodeURIComponent("rent a girlfriend") + "&ep=1", 40000);
  ok("find responde ok", r.status === 200 && r.json.ok);
  ok("modo index (el servidor ya lo conoce)", r.json.mode === "index", "mode=" + r.json.mode);
  const it0 = r.json.items && r.json.items[0];
  ok("items[0].url EXACTA con episodio", it0 && /\/es\/detail\/drama\/.+\/1$/.test(it0.url), it0 && it0.url.slice(-50));
  ok("items[0].urls en las 9 webs", it0 && it0.urls && Object.keys(it0.urls).length === 9);
  r = await get("/v1/anime/find?q=frieren&ep=1", 40000);
  ok("título nuevo → cards del catálogo + plan puente", r.status === 200 && (r.json.cards || []).length > 0 && r.json.plan, (r.json.cards || [{}])[0].t + " · mode=" + r.json.mode);

  console.log("\n5) detail vía PROXY TRADUCTOR (fichas aunque el WAF bloquee al servidor)");
  r = await get("/v1/anime/detail?id=FHlVhWt6O4KFZJnoMQejq-Rent-a-Girlfriend&kind=drama&ep=1", 90000);
  ok("ficha completa", r.status === 200 && r.json.ok, r.json.title);
  ok("12 episodios listados", (r.json.episodes || []).length === 12);
  ok("5 temporadas", (r.json.seasons || []).length === 5);
  const media = r.json.media || [];
  ok("m3u8 directos (mediaInfoList)", media.length >= 2, media.map(m => m.label).join(","));
  ok("m3u8 VERIFICADOS (#EXTM3U)", media.some(m => m.verified), media.filter(m => m.verified).length + "/" + media.length + " vivos");
  ok("doblaje detectado (audio es)", r.json.audio === "es" && r.json.dub === "latino");
  ok("vía traductor de Google", /traductor/i.test(String(r.json.via)));

  console.log("\n6) compatibilidad v6 (el puente de la app sigue funcionando)");
  r = await get("/v1/ultra/find?q=" + encodeURIComponent("rent a girlfriend") + "&ep=1", 30000);
  ok("/v1/ultra/find sigue respondiendo", r.status === 200 && r.json.ok && r.json.mode === "index");
  r = await get("/v1/ultra/index", 15000);
  ok("índice ultra con las fichas sembradas", r.status === 200 && (r.json.total || 0) >= 15, r.json.total + " títulos");
  r = await get("/v1/dub?q=naruto", 10000);
  ok("/v1/dub (doblaje curado)", r.status === 200 && r.json.dub === "latino");

  console.log("\n7) guards");
  r = await get("/v1/anime/search", 5000);
  ok("search sin ?q= → 400", r.status === 400);
  r = await get("/v1/anime/detail?id=no-existe-xyz&kind=drama&ep=1", 90000);
  ok("detail con ID falso → error claro (404)", r.status === 404 && r.json && !!r.json.error);

  console.log("\n═══ RESULTADO: " + pass + " ✓ · " + fail + " ✗ ═══");
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error("batería rota:", e); process.exit(2); });
