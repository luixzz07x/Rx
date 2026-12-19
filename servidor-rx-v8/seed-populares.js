#!/usr/bin/env node
/* ================================================================
   seed-populares.js — SIEMBRA DE LOS ANIME MÁS POPULARES
   ================================================================
   Para que la BÚSQUEDA SEA INSTANTÁNEA desde el primer día: recorre
   anime-db.json (5.005 títulos, ordenados por popularidad AniList),
   busca la ficha de cada uno en la web (SERP DDG vía el proxy de
   Google → canal directo) y la GRABA en catalog.jsonl con TODOS sus
   alias: título inglés, romaji y EL ESPAÑOL («La vida diaria del rey
   inmortal», «Ataque a los Titanes»…).

   El que lo busca en español al día siguiente → 0 ms.

   Uso (desde el servidor, Render o Termux):
     node seed-populares.js --minutes 30           (30 min y para)
     node seed-populares.js --from-rank 400        (sigue en el 400)
     node seed-populares.js --minutes 60 --top 3000

   Es REANUDABLE (seed-state.json guarda por dónde va).
   ================================================================ */
"use strict";

const fs = require("fs");
const path = require("path");
const gt2 = require("./gt2");

const argv = process.argv.slice(2);
function arg(name, def) {
  const i = argv.indexOf("--" + name);
  if (i < 0) return def;
  const v = argv[i + 1];
  return (v === undefined || String(v).startsWith("--")) ? true : v;
}
const CFG = {
  minutes: parseFloat(arg("minutes", "0")) || 0,
  top: parseInt(arg("top", "5005"), 10),
  fromRank: parseInt(arg("from-rank", "0"), 10),
  state: path.join(__dirname, "seed-state.json")
};

const t0 = Date.now();
let seeded = 0, probed = 0, noSerp = 0, yaEstaban = 0;

function loadDb() {
  const d = JSON.parse(fs.readFileSync(path.join(__dirname, "anime-db.json"), "utf-8"));
  return (d.items || []).slice().sort((a, b) => (b.pop || 0) - (a.pop || 0));
}

function knownKeys() {
  const cat = gt2.loadCatalog(true);
  const keys = new Set();
  const nk = gt2.normKey;
  for (const r of cat.rows) {
    keys.add(nk(r.n));
    for (const a of (r.al || [])) keys.add(nk(a));
  }
  return keys;
}

(async () => {
  console.log("═══ SEMBRADOR DE POPULARES ═══");
  const db = loadDb();
  const known = knownKeys();
  console.log("   " + db.length + " títulos AniList · catálogo ya conoce " + known.size + " claves");
  let start = CFG.fromRank;
  try {
    const st = JSON.parse(fs.readFileSync(CFG.state, "utf-8"));
    if (st && st.rank) { start = st.rank; console.log("   reanudando en el nº " + start); }
  } catch (e) { }
  const end = Math.min(db.length, CFG.top);
  const tEnd = CFG.minutes ? t0 + CFG.minutes * 60000 : Infinity;

  for (let rank = start; rank < end; rank++) {
    if (Date.now() > tEnd) break;
    const it = db[rank];
    if (!it || !it.t) continue;
    const exp = gt2.expandQuery(it.t);
    /* ¿ya está en el catálogo (por cualquiera de sus nombres)? */
    if (exp.aliases.map(gt2.normKey).some(k => known.has(k))) { yaEstaban++; continue; }
    probed++;
    try {
      let cands = [];
      for (const qq of exp.queries.slice(0, 1)) {          /* título canónico inglés */
        cands = await gt2.serpSearch(qq, { ms: 15000 });
        if (cands.length) break;
      }
      if (!cands.length) { noSerp++; continue; }
      let hit = null;
      for (const c of cands.slice(0, 4)) {
        const d = await gt2.detail(c.seg, c.kind, 1, { verify: false, ms: 15000 });
        if (!d || !d.ok) continue;
        /* SOLO coincidencias reales: la mitad de las palabras significativas
           del título buscado deben estar en el nombre de la ficha (así no
           se siembran fichas equivocadas) */
        const nw = gt2.normKey(d.title);
        const qw = gt2.normKey(it.t).split(" ").filter(w => w.length > 3);
        const need = qw.length || 1;   /* TODAS las palabras significativas */
        const common = qw.filter(w => nw.includes(w)).length;
        if (common >= need) { hit = d; break; }
      }
      if (hit) {
        if (gt2.recordLearned(hit, exp.aliases)) seeded++;
        for (const a of exp.aliases) known.add(gt2.normKey(a));
        console.log("  · [" + rank + "] " + it.t + " → " + hit.title.slice(0, 46) + " (id " + (hit.numericId || "?") + ") · sembrados " + seeded);
      }
    } catch (e) { /* siguiente */ }
    if (probed % 25 === 0 && probed > 0) {
      fs.writeFileSync(CFG.state, JSON.stringify({ rank, seeded, probed, saved: new Date().toISOString() }));
    }
  }
  fs.writeFileSync(CFG.state, JSON.stringify({ rank: Math.min(end, 1e9), seeded, probed, fin: new Date().toISOString() }));
  const mins = ((Date.now() - t0) / 60000).toFixed(1);
  console.log("═══ FIN ═══ " + seeded + " sembrados · " + probed + " probados · " + noSerp + " sin SERP · " + yaEstaban + " ya estaban · " + mins + " min");
})();
