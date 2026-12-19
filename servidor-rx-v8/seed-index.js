#!/usr/bin/env node
/* ================================================================
   seed-index.js (v7) — pre-siembra ultra-index.json SIN tu teléfono
   ================================================================
   Usa el PROXY TRADUCTOR de Google (gt.js): las fichas del ecosistema
   se abren desde CUALQUIER IP (Render, VPS, sandbox…). Desde cada ficha
   conocida cosecha:
     · refList      → las demás TEMPORADAS de la misma serie
     · dubbingList  → los otros DOBLAJES (ja sub / es latino / pt)
   y las graba todas en ultra-index.json: el servidor las responde solo
   (modo index, 0 ms) sin tocar ninguna web.

   Uso:
     node seed-index.js                      # siembra desde las semillas
     node seed-index.js --seeds "ID,OTRA-ID" # añade semillas propias
     node seed-index.js --server URL         # además las POSTea a un servidor vivo
   ================================================================ */
"use strict";

const fs = require("fs");
const path = require("path");
const GT = require("./gt");

const OUT = path.join(__dirname, "ultra-index.json");
const argv = process.argv.slice(2);
function argOf(n, d) { const i = argv.indexOf("--" + n); return i >= 0 && argv[i + 1] ? argv[i + 1] : d; }
const SERVER = argOf("server", "");
const MAX = Math.min(200, parseInt(argOf("max", "80"), 10) || 80);

/* semillas conocidas del ecosistema (websiteParam con o sin slug) */
let SEEDS = [
  "FHlVhWt6O4KFZJnoMQejq-Rent-a-Girlfriend",   // [Doblaje Español]
  "EHI49Rq3ru33Okm0DCdYY-Rent-a-Girlfriend",   // sub japonés
  "MdpUkP2oMneAfFppRBkY4-One-Piece"
];
const extra = argOf("seeds", "");
if (extra) SEEDS = SEEDS.concat(extra.split(",").map(s => s.trim()).filter(Boolean));

/* ---------- índice (mismo formato que bridge.js) ---------- */
function norm(s) {
  return String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ").trim();
}
function loadIdx() {
  try { return JSON.parse(fs.readFileSync(OUT, "utf-8")); } catch (e) { return { saved: "", total: 0, entries: [] }; }
}
function saveIdx(idx) {
  idx.total = idx.entries.length;
  idx.saved = new Date().toISOString();
  fs.writeFileSync(OUT, JSON.stringify(idx, null, 1));
}
function record(idx, e) {
  const key = norm(e.title);
  if (!key || !e.id) return false;
  const prev = idx.entries.find(x => x.key === key);
  if (prev && prev.id === e.id) { prev.at = Date.now(); prev.poster = prev.poster || e.poster; return false; }
  if (prev) { prev.id = e.id; prev.kind = e.kind; prev.poster = prev.poster || e.poster; prev.at = Date.now(); return true; }
  idx.entries.push(Object.assign({ key }, e, { at: Date.now() }));
  return true;
}

async function postServer(ids) {
  if (!SERVER) return;
  for (const id of ids) {
    try {
      /* cada ficha abierta en el servidor se graba en su índice sola */
      const r = await fetch(SERVER.replace(/\/+$/, "") + "/v1/anime/detail?id=" + encodeURIComponent(id) + "&ep=1&verify=0", { method: "GET" });
      const d = await r.json();
      if (d.ok) console.log("[servidor] ✓ grabado:", d.title);
    } catch (e) { console.warn("[servidor] ", e.message); }
    await new Promise(r => setTimeout(r, 600));
  }
}

(async () => {
  const idx = loadIdx();
  const queue = [...SEEDS];
  /* seenIds = solo lo visitado EN ESTA pasada: las semillas se vuelven a
     abrir aunque ya estén en el índice, para expandir el grafo
     (temporadas/doblajes) que la primera pasada no llegó a cosechar */
  const seenIds = new Set();
  let added = 0, checked = 0;

  while (queue.length && checked < MAX) {
    const id = queue.shift();
    const bare = id.split("-")[0];
    if (seenIds.has(id) || seenIds.has(bare)) continue;
    seenIds.add(id); seenIds.add(bare);
    checked++;
    process.stdout.write("[" + checked + "] " + id.slice(0, 50) + " … ");
    const d = await GT.detail(id, "drama", 1, { verify: false, fresh: true });
    if (!d.ok) { console.log("✗ (" + String(d.error || "").slice(0, 40) + ")"); continue; }
    const e = { title: d.title, id: d.id, kind: d.kind, poster: d.poster, host: d.host || GT.FLAGSHIP };
    if (record(idx, e)) { added++; console.log("✓ " + d.title + " (" + d.dub + ", " + d.totalEps + " eps)"); }
    else console.log("· ya estaba: " + d.title);
    /* crece: temporadas y doblajes */
    for (const s of (d.seasons || [])) if (s.websiteParam && !seenIds.has(s.websiteParam)) queue.push(s.websiteParam);
    for (const s of (d.refList || [])) if (s.websiteParam && !seenIds.has(s.websiteParam)) queue.push(s.websiteParam);
    for (const s of (d.dubbingList || [])) if (s.websiteParam && !seenIds.has(s.websiteParam)) queue.push(s.websiteParam);
    await new Promise(r => setTimeout(r, 700));
  }

  saveIdx(idx);
  console.log("\nÍNDICE: " + idx.total + " títulos (" + added + " nuevos) → " + OUT);
  if (SERVER && added) await postServer(idx.entries.slice(-added).map(e => e.id));
})();
