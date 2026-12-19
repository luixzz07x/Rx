#!/usr/bin/env node
/* ================================================================
   mock-eco.js — MOCK de una web del ecosistema /es/detail/
   ================================================================
   Imita el motor común (p. ej. latino.solo-latino.com) para probar el
   PUENTE SIN internet: sirve /es/search?q=… con fichas reales de un
   catálogo fijo y el patrón de enlaces /es/detail/{drama|movie}/{ID}.

   Uso:  node mock-eco.js [puerto]      (default 8951)
   ================================================================ */
"use strict";
const http = require("http");

const CATALOGO = [
  { title: "One Piece", kind: "drama", id: "vdXAbbyiZgaslQlAZ9Z6H-One-Piece", img: "one-piece" },
  { title: "Rent a Girlfriend", kind: "drama", id: "FHlVhWt6O4KFZJnoMQejq-Rent-a-Girlfriend", img: "rent-a-girlfriend" },
  { title: "Naruto Shippuden", kind: "drama", id: "NarutoShip11111111111-Naruto-Shippuden", img: "naruto" },
  { title: "Dandadan", kind: "drama", id: "DanDanDan222222222222-Dandadan", img: "dandadan" },
  { title: "Sousou no Frieren", kind: "drama", id: "Frieren333333333333-Sousou-no-Frieren", img: "frieren" },
  { title: "Kaiju No. 8", kind: "drama", id: "KaijuNo84444444444-Kaiju-No-8", img: "kaiju-no-8" },
  { title: "Spy x Family", kind: "drama", id: "SpyFamily55555555-Spy-x-Family", img: "spy-x-family" },
  { title: "Demon Slayer: Kimetsu no Yaiba", kind: "drama", id: "DemonSlayer6666666-Kimetsu-no-Yaiba", img: "demon-slayer" },
  /* título SOLO del mock: los buscadores no lo conocen, así el test del
     flujo PUENTE es determinista (nunca choca con el modo serp) */
  { title: "Xyzwq Prueba Puente", kind: "drama", id: "PuenteTst7777777777-Prueba-Puente", img: "prueba-puente" }
];

function norm(s) {
  return String(s || "").toLowerCase().normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
}

const PORT = parseInt(process.argv[2] || "8951", 10);
const server = http.createServer((req, res) => {
  const u = new URL(req.url, "http://x");
  if (u.pathname === "/es/search") {
    const q = norm(u.searchParams.get("q") || "");
    const hits = !q ? CATALOGO : CATALOGO.filter(c =>
      norm(c.title).includes(q) || q.includes(norm(c.title).split(" ")[0]));
    const items = hits.map(c =>
      `<a class="card" href="/es/detail/${c.kind}/${c.id}/1"><img src="/img/${c.img}.jpg">${c.title}</a>`).join("\n");
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(`<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Buscar</title></head>
<body><h1>Resultados de la búsqueda</h1><div class="grid">${items || "<p>Sin resultados</p>"}</div></body></html>`);
    return;
  }
  if (/^\/es\/detail\//.test(u.pathname)) {
    const id = u.pathname.split("/")[4];
    const c = CATALOGO.find(x => x.id === id) || { title: "Ficha", kind: "drama", id: id || "?" };
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(`<!doctype html><html><body><h1>${c.title}</h1>
<a href="/es/detail/${c.kind}/${c.id}/1">1</a> <a href="/es/detail/${c.kind}/${c.id}/2">2</a>
<iframe src="https://swhoi.com/e/test123"></iframe></body></html>`);
    return;
  }
  res.writeHead(404, { "content-type": "text/plain" });
  res.end("404 mock");
});
server.listen(PORT, () => console.log("mock-eco en http://127.0.0.1:" + PORT + " · catálogo: " + CATALOGO.length + " fichas"));
