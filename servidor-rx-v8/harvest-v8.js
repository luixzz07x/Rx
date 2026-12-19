#!/usr/bin/env node
/* ================================================================
   harvest-v8.js — COSECHADOR DEL CATÁLOGO COMPLETO «26766-S»
   ================================================================
   Gracias al truco del usuario (ID numérico + sufijo arbitrario,
   p.ej. 26766-S) el catálogo de las 9 webs del ecosistema es
   ENUMERABLE: cada ID numérico resuelve a una ficha real con
   episodios, temporadas y doblajes.

   DOS MODOS:
     · goog    (Render / datacenter): vía el proxy directo de Google
               translate (.translate.goog) — el WAF pasa, pero Google
               limita el ritmo (~1 petición/s sostenida). AUTO-REINTENTO
               con retirada cuando aparece /sorry.
     · direct  (Termux / casa): peticiones DIRECTAS a la web — tu IP
               de móvil/personal pasa el WAF sin problema (lo probaste
               tú mismo con 26766-S). Velocidad total con concurrencia.

   Uso (Termux, para llevarse TODO el catálogo):
     node harvest-v8.js --mode direct --from 1 --to 200000 --concurrency 12
   Uso (Render / sandbox, lento pero seguro):
     node harvest-v8.js --mode goog --from 1 --to 5000 --max-minutes 45

   Salida:
     catalog.jsonl  una línea por ficha: {i,n,y,c,w,e,s,p,se,du}
     harvest-state.json  progreso (reanudable con --resume)
   ================================================================ */
"use strict";

const fs = require("fs");
const path = require("path");

/* ---------------- configuración por argumentos ---------------- */
const argv = process.argv.slice(2);
function arg(name, def) {
  const i = argv.indexOf("--" + name);
  if (i < 0) return def;
  const v = argv[i + 1];
  return (v === undefined || String(v).startsWith("--")) ? true : v;
}
const CFG = {
  mode: arg("mode", "goog"),            // goog | direct
  from: parseInt(arg("from", "1"), 10),
  to: parseInt(arg("to", "150000"), 10),
  step: parseInt(arg("step", "1"), 10),             // muestreo: step 60 → 1 de cada 60 IDs
  types: String(arg("types", "drama")).split(","),   // drama | movie | drama,movie
  concurrency: parseInt(arg("concurrency", "1"), 10),// direct: 10-16 ; goog: 1
  rate: parseFloat(arg("rate", "1.05")),              // goog: req/s
  maxMinutes: parseFloat(arg("max-minutes", "0")) || 0, // 0 = sin límite
  out: arg("out", "catalog.jsonl"),
  state: arg("state", "harvest-state.json"),
  host: arg("host", "latino.solo-latino.com"),        // web bandera
  resume: !!arg("resume", false),
  seed: arg("seed", "")                                // IDs extra separados por coma
};

/* ---------------- constantes del ecosistema ---------------- */
const UA = "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36";
/* las 9 webs son ESPEJOS del mismo catálogo (verificado: 26766-S =
   Rent-a-Girlfriend en flixlat, playspelis y peliculaplay también).
   El cosechador reparte las peticiones entre todas para esquivar el
   ritmo de Google con más margen. */
const ECO_HOSTS = [
  "latino.solo-latino.com",
  "video.playspelis.com",
  "flixlat.com",
  "es.cuevana4br.com",
  "www3.dramasfree.com",
  "ww1.123flmsfree.com",
  "ww20.321moviesfree.com",
  "ver.123pelicula.com",
  "peliculaplay.com"
];
function googOf(h) { return h.replace(/-/g, "--").replace(/\./g, "-") + ".translate.goog"; }
let hostIdx = 0;
function nextHost() { return ECO_HOSTS[(hostIdx++) % ECO_HOSTS.length]; }
const TLS = ["es", "en", "pt", "fr", "de"];        // rotar tl varía la caché de Google
let tlIdx = 0;
let BUILD_ID = "";                                  // se autodescubre
const SEED_ID = "26766";                            // Rent-a-Girlfriend (siempre existe)

/* ---------------- estado ---------------- */
let done = 0, hits = 0, sorry = 0, other = 0, families = 0;
let seenWp = new Set();                             // websiteParams ya vistos (dedupe)
let pendingIds = [];                                // cola de IDs por sondear
let t0 = Date.now();

function loadState() {
  try {
    const st = JSON.parse(fs.readFileSync(CFG.state, "utf8"));
    if (st.seenWp) st.seenWp.forEach(w => seenWp.add(w));
    return st;
  } catch (e) { return null; }
}
function saveState(nextId) {
  const st = {
    nextId, mode: CFG.mode, saved: new Date().toISOString(),
    done, hits, sorry, other, families,
    seenWp: [...seenWp].slice(0, 200000)
  };
  fs.writeFileSync(CFG.state, JSON.stringify(st));
}

/* ---------------- fetch con reintento /sorry ---------------- */
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function fetchGoog(url, tries) {
  for (let i = 0; i < (tries || 4); i++) {
    const tl = TLS[(tlIdx++ + i) % TLS.length];
    const host = nextHost();                       /* reparto entre las 9 webs */
    const full = "https://" + googOf(host) + url +
      (url.includes("?") ? "&" : "?") + "_x_tr_sl=auto&_x_tr_tl=" + tl + "&_x_tr_hl=es";
    try {
      const r = await fetch(full, {
        redirect: "manual",   // NO seguir el 302 a /sorry: detectarlo aquí
        headers: { "user-agent": UA, "accept": "application/json,text/html,*/*" }
      });
      if (r.status === 200) return { ok: true, status: 200, text: await r.text() };
      const loc = r.headers.get("location") || "";
      if (r.status === 302 || r.status === 301 || r.status === 307 || r.status === 308) {
        if (/google\.com\/sorry/.test(loc)) {
          /* CAPTCHA de Google: retirada larga (la IP se enfria y vuelve) */
          sorry++;
          await sleep(9000 + 7000 * i);
          continue;
        }
        /* 302 → /error: cada espejo tiene catálogo PARCIAL (dramasfree sin
           anime, etc.): NO es concluyente → probar otro espejo */
        continue;
      }
      if (r.status === 429) { sorry++; await sleep(12000 + 8000 * i); continue; }
      if (r.status === 404) return { ok: false, status: 404, staleBuild: url.includes("_next/data") };
      other++;
      await sleep(2500);
    } catch (e) { other++; await sleep(3000); }
  }
  return { ok: false, giveup: true };
}

async function fetchDirect(url) {
  const full = "https://" + CFG.host + url;
  try {
    const r = await fetch(full, {
      redirect: "manual",
      headers: { "user-agent": UA, "accept": "text/html,application/json,*/*", "accept-language": "es-ES,es;q=0.9" }
    });
    if (r.status === 200) return { ok: true, status: 200, text: await r.text() };
    if (r.status >= 300 && r.status < 400) return { ok: false, missing: true, status: r.status };
    return { ok: false, status: r.status };
  } catch (e) { return { ok: false, error: String(e.message || e) }; }
}

/* ---------------- autodescubrimiento (no necesario en HTML, se mantiene para info) ---------------- */
async function discoverBuildId() {
  const url = "/es/detail/drama/" + SEED_ID + "-S";
  const r = CFG.mode === "goog" ? await fetchGoog(url, 3) : await fetchDirect(url);
  if (!r || !r.ok) { console.log("!! no pude leer la ficha semilla (" + (r && r.status) + ")"); return null; }
  const m = String(r.text || "").match(/"buildId":"([^"]+)"/);
  if (m) BUILD_ID = m[1];
  console.log("ficha semilla OK · buildId " + (BUILD_ID || "(n/d)"));
  return BUILD_ID;
}

/* ---------------- extracción de la ficha ---------------- */
function cleanName(n) {
  return String(n || "").replace(/^\s*\[[^\]]*\]\s*/, "").trim();   // quita "[Sub Español]" etc.
}

function extractRecord(id, kind, ndText) {
  let d;
  try { d = JSON.parse(ndText); } catch (e) { return null; }
  /* dos formas: JSON _next/data → {pageProps} · HTML __NEXT_DATA__ → {props:{pageProps}} */
  const pp = d && (d.pageProps || (d.props && d.props.pageProps));
  if (!pp || (!pp.name && !pp.websiteParam)) return null;   // ficha vacía = no existe
  const rec = {
    i: String(pp.id != null ? pp.id : id),
    n: cleanName(pp.name),
    y: pp.year || null,
    c: kind === "movie" ? 0 : 1,
    k: pp.category != null ? pp.category : (kind === "movie" ? 0 : 1),
    w: pp.websiteParam || null,
    e: (pp.episodeVo || []).length,
    s: pp.score || null,
    p: pp.coverVerticalUrl || null,
    up: pp.updateStatus || null,
    dub: pp.dubMode === "1" || /es/i.test(pp.audioLanguageCode || "") ? "latino" : "sub",
    lang: pp.audioLanguageCode || null,
    se: (pp.refList || []).map(s => [s.id, s.websiteParam, s.seriesNo]),
    du: (pp.dubbingList || []).map(x => [x.id, cleanName(x.name), x.audioLanguageCode, x.dubMode === "1" ? "latino" : "sub", x.year || null]),
    ts: Date.now()
  };
  if (!rec.n || !rec.i) return null;
  return rec;
}

/* URL del JSON: _next/data/{buildId}/es/detail/{tipo}/{id}-S.json */
function jsonUrl(kind, id) {
  return "/_next/data/" + BUILD_ID + "/es/detail/" + kind + "/" + id + "-S.json";
}
function htmlUrl(kind, id) {
  return "/es/detail/" + kind + "/" + id + "-S";
}

/* ---------------- persistencia ---------------- */
let outStream = null;
function openOut() {
  if (!outStream) outStream = fs.createWriteStream(CFG.out, { flags: "a" });
}
function writeRec(rec) {
  openOut();
  outStream.write(JSON.stringify(rec) + "\n");
  hits++;
  if (rec.w) seenWp.add(rec.w);
  /* las familias (temporadas/doblajes) descubren websiteParams nuevos */
  for (const [fid, fwp] of (rec.se || []).concat(rec.du || [])) {
    if (fwp && !seenWp.has(fwp)) { families++; seenWp.add(fwp); }
  }
}

/* ---------------- bucle principal ---------------- */
async function probeId(id, kind) {
  /* ruta HTML: funciona en los 9 espejos sin depender del buildId */
  const url = htmlUrl(kind, id);
  const r = CFG.mode === "goog" ? await fetchGoog(url, 3) : await fetchDirect(url);
  if (!r || !r.ok) return false;
  const txt = String(r.text || "");
  const m = txt.match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/);
  if (!m) return false;
  const rec = extractRecord(id, kind, m[1]);
  if (rec) { writeRec(rec); return true; }
  return false;
}

async function main() {
  console.log("═══ COSECHADOR v8 · modo " + CFG.mode + " ═══");
  console.log("   IDs " + CFG.from + "…" + CFG.to + " (paso " + CFG.step + ") · tipos: " + CFG.types.join("+") +
    (CFG.mode === "goog" ? " · repartido entre las " + ECO_HOSTS.length + " webs espejo" : " · concurrencia " + CFG.concurrency));
  if (CFG.mode === "goog") console.log("   (las 9 webs comparten catálogo: 26766-S = Rent-a-Girlfriend en todas)");

  const st = CFG.resume ? loadState() : null;
  let nextId = st && st.nextId ? st.nextId : CFG.from;
  if (st) { done = st.done || 0; hits = st.hits || 0; console.log("   reanudando en ID " + nextId + " (" + hits + " fichas ya cosechadas)"); }

  await discoverBuildId();

  const extraSeeds = String(CFG.seed || "").split(",").map(x => parseInt(x, 10)).filter(Boolean);
  const tEnd = CFG.maxMinutes ? t0 + CFG.maxMinutes * 60000 : Infinity;

  /* semillas extra primero (IDs conocidos del usuario) */
  for (const s of extraSeeds) {
    if (Date.now() > tEnd) break;
    for (const kind of CFG.types) await probeId(s, kind);
  }

  const ids = [];
  for (let i = nextId; i < CFG.to; i += CFG.step) ids.push(i);
  let idx = 0;

  async function worker() {
    while (idx < ids.length && Date.now() < tEnd) {
      const id = ids[idx++];
      for (const kind of CFG.types) {
        await probeId(id, kind);
        done++;
      }
      if (CFG.mode === "goog") await sleep(1600);   /* suave pero firme: 2 workers ≈ 1,2 req/s */
      if (done % 50 === 0) {
        const mins = ((Date.now() - t0) / 60000).toFixed(1);
        console.log("  · ID " + id + " → " + hits + " fichas · " + done + " sondeos · sorry:" + sorry + " · " + mins + " min");
        saveState(id + CFG.step);
      }
    }
  }

  const n = CFG.mode === "goog" ? 2 : Math.max(1, CFG.concurrency);
  await Promise.all(Array.from({ length: n }, worker));

  saveState(ids.length ? Math.min(idx + CFG.from, CFG.to) : CFG.to);
  if (outStream) outStream.end();
  const mins = ((Date.now() - t0) / 60000).toFixed(1);
  console.log("═══ FIN ═══ " + hits + " fichas en " + mins + " min · " + families + " familiares descubiertos");
  console.log("    catálogo: " + path.resolve(CFG.out));
}

main().catch(e => { console.error("ERROR FATAL:", e); process.exit(1); });
