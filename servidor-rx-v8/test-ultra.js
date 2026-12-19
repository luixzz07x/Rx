#!/usr/bin/env node
/* ================================================================
   test-ultra.js — prueba en vivo del UltraPlugin (node test-ultra.js)
   Pasa un ID (o URL) del ecosistema /es/detail/{tipo}/{ID} y verifica
   ficha + episodios + resolve en las 9 webs. Uso:

     node test-ultra.js                                   (los IDs de ejemplo)
     node test-ultra.js MdpUkP2oMneAfFppRBkY4-One-Piece drama 1
     node test-ultra.js https://flixlat.com/es/detail/movie/imvOKkSoCXjzxsN3SrYc8-Welcome-to-Paradise
   ================================================================ */
"use strict";

/* el test arranca SOLO el plugin (sin el servidor) para medirlo aislado */
const ULTRA = require("./plugins/ultraplugin");
const { rawGet, extractorFor, verifyVideo, hostOf } = require("./server");

ULTRA.initServerCtx({ httpGet: async (u, ms, e) => { const r = await rawGet(u, ms, e); return { status: r.status, body: r.text ? await r.text() : "" }; }, extractorFor, verifyVideo, hostOf });

const argv = process.argv.slice(2);
let id = argv[0] || "MdpUkP2oMneAfFppRBkY4-One-Piece";
let kind = argv[1] || "";
let ep = parseInt(argv[2] || "1", 10) || 1;

(async () => {
  console.log("UltraPlugin v" + ULTRA.VERSION + " · " + ULTRA.sites.length + " webs:");
  for (const s of ULTRA.sites) console.log("  ·", s.name.padEnd(13), s.host, (s.mirrors.length > 1 ? "(+" + (s.mirrors.length - 1) + " espejos)" : ""));

  console.log("\n── ficha por ID:", id, kind ? "(" + kind + ")" : "(auto drama|movie)", "ep", ep);
  const t0 = Date.now();
  const d = await ULTRA.detail(id, kind, ep);
  console.log("   → ms:", Date.now() - t0);
  if (d.ok) {
    console.log("   título:", d.title, d.year ? "(" + d.year + ")" : "");
    console.log("   póster:", (d.poster || "—").slice(0, 90));
    console.log("   episodios:", d.totalEps, "· fuente:", d.source && d.source.host, "· también en:", (d.alsoOn || []).join(", ") || "—");
    console.log("   reproductores en página:", d.embeds.length, d.embeds.slice(0, 3).map(e => e.host).join(", "));
  } else {
    console.log("   SIN FICHA:", d.error);
    for (const t of (d.tried || []).slice(0, 12)) console.log("     ·", t.host.padEnd(26), "HTTP", String(t.status));
    if (d.allBlocked) console.log("   (Cloudflare bloquea esta IP; desde móvil/Render pasa)");
  }

  console.log("\n── resolve del episodio", ep);
  const r = await ULTRA.resolve(id, kind, ep, {});
  if (r.ok) {
    console.log("   OK · fuentes:", r.sources.length, "· verificadas:", r.verified);
    for (const s of r.sources.slice(0, 6)) console.log("     ·", s.mode, s.extractor || "embed", s.host, s.verified ? "✓ verificado" : "✗ " + (s.note || ""));
  } else console.log("   SIN VÍDEO:", r.error || (r.sources ? "solo embeds sin verificar" : ""));

  console.log("\n── búsqueda 'one piece'");
  const s2 = await ULTRA.search("one piece", { limit: 8 });
  console.log("   resultados:", s2.total, (s2.items || []).slice(0, 5).map(i => i.title).join(" | "));
  process.exit(0);
})().catch(e => { console.error("test-ultra falló:", e); process.exit(1); });
