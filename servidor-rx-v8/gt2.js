/* ================================================================
   gt2.js — CANAL DIRECTO .translate.goog + CATÁLOGO v8 «NUMÉRICO»
   ================================================================
   Basado en EL TRUCO DEL USUARIO (verificado en vivo):

     · La web acepta IDs NUMÉRICOS con sufijo arbitrario:
         /es/detail/drama/26766-S          → ficha completa (SSR)
         /es/detail/drama/26766-S/3        → capítulo 3 con m3u8
       («26766-S» = Rent-a-Girlfriend, el ejemplo que probó en su
        teléfono). El router se queda con la parte numérica.

     · El catálogo es ENUMERABLE: cada ID del 1 al ~150.000 resuelve
       a una ficha (anime, doramas, películas…). harvest-v8.js los
       cosecha y aquí queda el índice para buscar por título.

     · El host de Google translate responde DIRECTO:
         https://latino-solo--latino-com.translate.goog/…
       sin pasar por translate.google.com (menos CAPTCHA), y la ruta
       _next/data/{buildId}/…json devuelve el JSON puro de la ficha
       (38 KB en vez de 100 KB de HTML).

     · El JSON admite también websiteParam y episodio:
         /_next/data/BID/es/detail/drama/26766-S/3.json
         /_next/data/BID/es/detail/drama/FHlVhWt6…-Rent-a-Girlfriend.json

   Este módulo NO toca gt.js (el traductor clásico se queda como
   respaldo si el canal directo se satura).
   ================================================================ */
"use strict";

const fs = require("fs");
const path = require("path");
const GT = require("./gt");           /* reutiliza: ECO_HOSTS, verifyHls, cleanName */

const UA = "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36";
const ECO_HOSTS = GT.ECO_HOSTS;
const FLAGSHIP = GT.FLAGSHIP;
const TLS = ["es", "en", "pt", "fr", "de"];
let tlIdx = 0;

const SEED_ID = "26766";              /* Rent-a-Girlfriend: siempre existe */
let BUILD_ID = "";
let buildIdAt = 0;

/* ---------- transformación del host → .translate.goog ---------- */
function googHost(host) {
  return String(host || FLAGSHIP).replace(/-/g, "--").replace(/\./g, "-") + ".translate.goog";
}

/* ---------- caché con TTL ---------- */
const CACHE = new Map();
function cacheGet(k, ttlMs) {
  const c = CACHE.get(k);
  if (c && Date.now() - c.at < ttlMs) return c.v;
  return null;
}
function cachePut(k, v) {
  CACHE.set(k, { at: Date.now(), v });
  if (CACHE.size > 400) for (const k2 of [...CACHE.keys()].slice(0, 150)) CACHE.delete(k2);
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* ---------- limitador suave (1 petición en vuelo + separación) ----------
   El host .goog tolera ~1 req/s sostenido; las ráfagas provocan
   /sorry (CAPTCHA). Con reintento+retirada aguanta bien.          */
const MIN_GAP = 900;                  /* ms entre peticiones */
let chain = Promise.resolve();
let lastAt = 0;
function schedule(fn) {
  const run = async () => {
    const wait = Math.max(0, MIN_GAP - (Date.now() - lastAt));
    if (wait) await sleep(wait);
    lastAt = Date.now();
    return fn();
  };
  chain = chain.then(run, run);
  return chain;
}

/* ---------- fetch crudo al canal directo ---------- */
async function googFetch(urlPath, opts) {
  const o = opts || {};
  const tries = o.tries || 3;
  for (let i = 0; i < tries; i++) {
    const tl = TLS[(tlIdx++) % TLS.length];
    const full = "https://" + googHost(o.host || FLAGSHIP) + urlPath +
      (urlPath.includes("?") ? "&" : "?") + "_x_tr_sl=auto&_x_tr_tl=" + tl + "&_x_tr_hl=es";
    const r = await schedule(async () => {
      try {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), o.ms || 22000);
        try {
          const rr = await fetch(full, {
            redirect: "manual", signal: ctrl.signal,
            headers: { "user-agent": UA, "accept": "application/json,text/html,*/*", "accept-language": "es-ES,es;q=0.9" }
          });
          if (rr.status === 200) return { ok: true, status: 200, text: await rr.text(), finalUrl: full };
          const loc = rr.headers.get("location") || "";
          if ((rr.status >= 301 && rr.status <= 308)) {
            if (/google\.com\/sorry/.test(loc)) return { ok: false, sorry: true, status: rr.status, loc };
            return { ok: false, missing: true, status: rr.status, loc };   /* → /error: no existe */
          }
          if (rr.status === 429) return { ok: false, sorry: true, status: 429 };
          return { ok: false, status: rr.status };
        } finally { clearTimeout(t); }
      } catch (e) { return { ok: false, error: String(e.message || e) }; }
    });
    if (r && r.ok) return r;
    if (r && r.missing) return r;                       /* no existe: no reintentar */
    if (r && r.sorry) { await sleep(3000 + 2500 * (i + 1)); continue; }
    if (r && r.status === 404 && /_next\/data/.test(urlPath)) return { ok: false, status: 404, staleBuild: true };
    await sleep(1200 + 800 * i);
  }
  return { ok: false, giveup: true };
}

/* ---------- autodescubrimiento del buildId ---------- */
async function ensureBuildId(force) {
  if (BUILD_ID && !force && Date.now() - buildIdAt < 30 * 60000) return BUILD_ID;
  const r = await googFetch("/es/detail/drama/" + SEED_ID + "-S", { tries: 3 });
  if (r && r.ok) {
    const m = String(r.text).match(/"buildId":"([^"]+)"/);
    if (m) { BUILD_ID = m[1]; buildIdAt = Date.now(); return BUILD_ID; }
  }
  return BUILD_ID || null;
}

/* ---------- normalizar el identificador que llega ----------
   Acepta (el truco del usuario y más):
     · 26766           (ID numérico)
     · 26766-S         (ID + sufijo arbitrario)
     · FHlVhWt6O4KFZJnoMQejq-Rent-a-Girlfriend  (websiteParam)
     · https://cualquier-web/es/detail/drama/26766-S/3 (URL completa)
     · https://…/detail/drama/… (sin prefijo de idioma, como indexa DDG) */
function parseIdent(id, kind) {
  let s = String(id || "").trim().replace(/^\/+|\/+$/g, "");
  let host = null, tipo = kind || "", ep = 0, seg = s;
  const mUrl = s.match(/^https?:\/\/([^\/]+)\/(?:[a-z]{2}\/)?detail\/(drama|movie|anime)\/([^\/]+?)(?:\.json)?(?:\/(\d+))?\/?$/i);
  if (mUrl) { host = mUrl[1]; tipo = mUrl[2]; seg = mUrl[3]; ep = parseInt(mUrl[4], 10) || 0; }
  if (/^(serie|series|anime|dorama)$/i.test(tipo)) tipo = "drama";
  tipo = tipo === "movie" ? "movie" : "drama";
  /* el segmento puede traer sufijo: 26766-S → id 26766 (numérico) */
  let num = null;
  const mNum = seg.match(/^(\d{1,8})(?:[-_.][^\/]*)?$/);
  if (mNum) num = mNum[1];
  return { host, tipo, seg, num, ep };
}

/* limpia CUALQUIER prefijo entre corchetes («[Sub Español]», «[Português
   Legendas]», «[Doblaje Español]»…) — gt.js solo quitaba el de doblaje ES */
function cleanName2(n) {
  return String(n || "").replace(/^\s*\[[^\]]*\]\s*/, "").trim();
}

/* ---------- la FICHA completa por canal directo ----------
   Devuelve la MISMA forma que gt.detail (la app v2.0 no cambia). */
function defLabel(code) {
  const c = String(code || "").toUpperCase();
  if (c.includes("SD")) return "720P";
  if (c.includes("HD")) return "1080P";
  if (c.includes("LD")) return "540P";
  if (c.includes("FD")) return "360P";
  return c || "AUTO";
}
function defOrder(l) { const m = parseInt(String(l), 10); return isFinite(m) ? m : 0; }

function detailUrl(host, kind, id, ep) {
  const k = kind === "movie" ? "movie" : "drama";
  let u = "https://" + (host || FLAGSHIP) + "/es/detail/" + k + "/" + id;
  if (k !== "movie" && ep) u += "/" + parseInt(ep, 10);
  return u;
}
function allUrls(id, kind, ep) {
  const urls = {};
  for (const h of ECO_HOSTS) urls[h] = detailUrl(h, kind, id, ep);
  return urls;
}

async function detail(id, kind, ep, opts) {
  const o = opts || {};
  const pid = parseIdent(id, kind);
  ep = parseInt(ep, 10) || pid.ep || 1;
  if (!pid.seg) return { ok: false, error: "falta ?id= (numérico 26766, 26766-S, websiteParam o URL)" };

  const ck = "gt2:detail:" + pid.tipo + ":" + pid.seg + ":" + ep + ":" + (o.verify === false ? "nv" : "v");
  const hit = o.fresh ? null : cacheGet(ck, 15 * 60 * 1000);
  if (hit) return Object.assign({ cache: true, via: "canal directo .goog (caché)" }, hit);

  await ensureBuildId();
  const t0 = Date.now();
  const kindSeg = pid.tipo;                       /* drama | movie */
  const host = ECO_HOSTS.includes(pid.host) ? pid.host : FLAGSHIP;

  /* 1) ruta JSON _next/data (38 KB, pura) — con episodio si hace falta */
  let pp = null, usedJson = false;
  if (BUILD_ID) {
    const epSuffix = (kindSeg !== "movie" && ep) ? "/" + ep : "";
    const jp = "/_next/data/" + BUILD_ID + "/" + host2langPath(host) + "/detail/" + kindSeg + "/" + pid.seg + epSuffix + ".json";
    let r = await googFetch(jp, { tries: 3, host });
    if (r && r.staleBuild) {
      await ensureBuildId(true);
      r = await googFetch(jp, { tries: 2, host });
    }
    if (r && r.ok && String(r.text || "").startsWith("{")) {
      try { const d = JSON.parse(r.text); pp = d.pageProps || null; usedJson = true; } catch (e) { pp = null; }
    } else if (r && r.missing) {
      const err = { ok: false, error: "esa ficha no existe en la web (ID sin contenido)", url: detailUrl(host, kindSeg, pid.seg, ep), id: pid.seg, kind: kindSeg, ep };
      cachePut(ck, err);
      return err;
    }
  }
  /* 2) respaldo: la página HTML (100 KB, __NEXT_DATA__) */
  if (!pp) {
    const hp = "/" + host2langPath(host) + "/detail/" + kindSeg + "/" + pid.seg + (kindSeg !== "movie" && ep ? "/" + ep : "");
    const r = await googFetch(hp, { tries: 3, host });
    if (r && r.ok) {
      const m = String(r.text).match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/);
      if (m) { try { pp = (JSON.parse(m[1]).props || {}).pageProps || null; } catch (e) { pp = null; } }
    } else if (r && r.missing) {
      const err = { ok: false, error: "esa ficha no existe en la web (ID sin contenido)", url: detailUrl(host, kindSeg, pid.seg, ep), id: pid.seg, kind: kindSeg, ep };
      cachePut(ck, err);
      return err;
    }
  }
  if (!pp || (!pp.name && !pp.websiteParam && !(pp.episodeVo || []).length && !(pp.mediaInfoList || []).length)) {
    return { ok: false, error: "no pude leer la ficha (canal directo saturado o ID incorrecto)", url: detailUrl(host, kindSeg, pid.seg, ep), id: pid.seg, kind: kindSeg, ep };
  }

  /* ---- normalizar (misma forma que v7 → la app no cambia) ---- */
  const buildId = (pp.websiteParam || pid.seg);
  const numeric = String(pid.num || pp.id || "");
  const out = {
    ok: true, id: buildId, numericId: numeric || null, kind: kindSeg, ep, host,
    title: cleanName2(pp.name),
    titleOriginal: pp.name || null,
    poster: pp.coverVerticalUrl || "",
    backdrop: pp.coverHorizontalUrl || "",
    year: pp.year || null,
    score: pp.score || null,
    genres: (pp.tagNameList || []).slice(0, 6),
    intro: typeof pp.introduction === "string" ? pp.introduction.slice(0, 500) : "",
    totalEps: (pp.episodeVo || []).length,
    currentEpisodeNumber: parseInt(pp.currentEpisodeNumber, 10) || ep,
    audio: pp.audioLanguageCode || null,
    dub: pp.dubMode === "1" || /es/i.test(pp.audioLanguageCode || "") ? "latino" : "sub",
    url: detailUrl(host, kindSeg, buildId, ep),
    urlNumerica: /^\d{1,8}$/.test(numeric) ? detailUrl(host, kindSeg, numeric + "-S", ep) : null,
    urls: allUrls(buildId, kindSeg, ep),
    via: usedJson ? "canal directo .goog → JSON _next/data (" + host + ")" : "canal directo .goog → HTML (" + host + ")",
    ms: Date.now() - t0
  };
  out.episodes = (pp.episodeVo || []).map(e => ({
    n: e.seriesNo, id: e.id,
    defs: (e.definitionList || []).map(d => d.description || d.code)
  }));
  out.seasons = (pp.seasons || []).map(s => ({
    n: s.seriesNo, name: s.name, websiteParam: s.websiteParam, id: s.id,
    url: detailUrl(host, kindSeg, s.websiteParam, 1), eps: (s.episodes || []).length
  }));
  out.refList = (pp.refList || []).map(s => ({ n: s.seriesNo, id: s.id, websiteParam: s.websiteParam }));
  out.dubbingList = (pp.dubbingList || []).map(d => ({
    name: cleanName2(d.name), id: d.id, websiteParam: d.websiteParam,
    audio: d.audioLanguageCode, dub: d.dubMode === "1" ? "latino" : "sub", year: d.year || null
  }));
  out.media = (pp.mediaInfoList || []).map(mm => ({
    label: defLabel(mm.currentDefinition),
    url: mm.mediaUrl,
    kind: "hls"
  }));
  if (o.verify !== false && out.media.length) {
    for (const mm of out.media) {
      mm.verified = !!(await GT.verifyHls(mm.url).catch(() => false));
    }
    out.media.sort((a, b) => (b.verified - a.verified) || (defOrder(b.label) - defOrder(a.label)));
  }
  cachePut(ck, out);
  return out;
}

/* idioma del path: las 9 webs usan /es salvo cuevana4br (es) y
   playspelis (es)… todas /es — la bandera es solo el host. */
function host2langPath() { return "es"; }

/* ══════════════════════════════════════════════════════════════
   EL CATÁLOGO cosechado (catalog.jsonl) — índice en memoria
   ══════════════════════════════════════════════════════════════ */
const CATALOG_FILE = path.join(__dirname, "catalog.jsonl");
let CAT = null;                     /* {rows:[], byNorm:Map, at} */

function normKey(s) {
  return String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ").trim();
}

function loadCatalog(force) {
  if (CAT && !force) return CAT;
  const rows = [];
  const seenRow = new Set();          /* dedupe por websiteParam/ID */
  try {
    const txt = fs.readFileSync(CATALOG_FILE, "utf-8");
    for (const line of txt.split("\n")) {
      const l = line.trim();
      if (!l) continue;
      try {
        const r = JSON.parse(l);
        const kk = String(r.w || ("i" + r.i));
        if (seenRow.has(kk)) continue;
        seenRow.add(kk);
        rows.push(r);
      } catch (e) { }
    }
  } catch (e) { /* sin catálogo aún */ }
  const byNorm = new Map();          /* normKey → [índices] */
  rows.forEach((r, i) => {
    const keys = new Set();
    keys.add(normKey(cleanName2(r.n)));     /* sin «[Sub Español]…» y similares */
    /* alias del registro: la consulta que la encontró, el título en
       inglés/romaji y EL TÍTULO EN ESPAÑOL (de AniList) → búsqueda
       instantánea en cualquier idioma */
    for (const a of (r.al || [])) keys.add(normKey(a));
    /* el websiteParam de las temporadas trae el slug legible */
    for (const [fid, fwp] of (r.se || [])) keys.add(normKey(fwp && String(fwp).replace(/^[^-]*-/, "")));
    for (const k of keys) {
      if (!k) continue;
      if (!byNorm.has(k)) byNorm.set(k, []);
      byNorm.get(k).push(i);
    }
  });
  CAT = { rows, byNorm, at: Date.now() };
  return CAT;
}

/* búsqueda en el catálogo: exacta → prefijo → inclusiva */
function searchCatalog(q, limit) {
  const cat = loadCatalog();
  const out = [];
  if (!cat.rows.length) return out;
  const qn = normKey(q);
  if (!qn) return out;
  const seen = new Set();
  const score = (r) => (r.s || 0) + (r.e ? Math.min(r.e, 200) / 20 : 0) + (r.dub === "latino" ? 5 : 0);
  const push = (i, sc) => {
    const r = cat.rows[i];
    const k = r.w || r.i;
    if (seen.has(k)) return;
    seen.add(k);
    out.push({ r, sc });
  };
  /* 1) exacta */
  for (const i of (cat.byNorm.get(qn) || [])) push(i, 1000);
  /* 2) empieza por */
  if (out.length < (limit || 12)) {
    for (const [k, idxs] of cat.byNorm) {
      if (k.startsWith(qn) && k !== qn) for (const i of idxs) push(i, 700);
    }
  }
  /* 3) contiene (todas las palabras) */
  if (out.length < (limit || 12)) {
    const words = qn.split(" ").filter(Boolean);
    for (const [k, idxs] of cat.byNorm) {
      if (k === qn || k.startsWith(qn)) continue;
      if (words.length && words.every(w => k.includes(w))) for (const i of idxs) push(i, 400);
    }
  }
  out.sort((a, b) => (b.sc - a.sc) || (score(b.r) - score(a.r)));
  return out.slice(0, limit || 12);
}

/* registro del catálogo → item de /v1/anime/find (forma v7-compatible) */
function catToItem(entry, ep) {
  const r = entry.r;
  const numeric = /^\d{1,8}$/.test(String(r.i || ""));
  const seg = numeric ? String(r.i) + "-S" : (r.w || String(r.i));   /* numérico (truco 26766-S) o websiteParam */
  const url = detailUrl(FLAGSHIP, r.c === 0 ? "movie" : "drama", seg, ep || 1);
  return {
    title: cleanName2(r.n), id: seg, numericId: numeric ? String(r.i) : null, kind: r.c === 0 ? "movie" : "drama",
    url, match: true, poster: r.p || "", year: r.y || null, eps: r.e || null,
    score: r.s || null, dub: r.dub || "sub",
    websiteParam: r.w || null,
    seasons: (r.se || []).map(s => ({ id: String(s[0]), websiteParam: s[1], url: detailUrl(FLAGSHIP, r.c === 0 ? "movie" : "drama", String(s[0]) + "-S", 1) })),
    dubs: (r.du || []).map(d => ({ id: String(d[0]), name: d[1], audio: d[2], dub: d[3], url: detailUrl(FLAGSHIP, r.c === 0 ? "movie" : "drama", /^\d{1,8}$/.test(String(d[0])) ? String(d[0]) + "-S" : String(d[0]), ep || 1) })),
    source: "catalogo"
  };
}
/* registro → tarjeta de /v1/anime/search */
function catToCard(entry) {
  const r = entry.r;
  const numeric = /^\d{1,8}$/.test(String(r.i || ""));
  return {
    t: cleanName2(r.n), q: cleanName2(r.n), p: r.p || "", y: r.y ? String(r.y) : "", e: r.e || null,
    f: r.c === 0 ? "movie" : "anime", g: [], d: "",
    score: entry.sc + (r.s ? Math.round(r.s * 4) : 0),
    site: true, id: numeric ? String(r.i) + "-S" : (r.w || String(r.i)), kind: r.c === 0 ? "movie" : "drama", dub: r.dub || "sub"
  };
}

/* ---------- alias de AniList: el título en español/inglés/romaji ----------
   anime-db.json (5.005 títulos) trae alt[] con sinónimos, incluidos los
   ESPAÑOLES («La vida diaria del rey inmortal», «Ataque a los Titanes»…).
   Con ellos, una ficha cuyo nombre en la web está en inglés se encuentra
   al instante buscándola en español. */
const ANIME_DB_FILE = path.join(__dirname, "anime-db.json");
let ALIAS_DB = null;
function aliasDb() {
  if (ALIAS_DB !== null) return ALIAS_DB;
  ALIAS_DB = [];
  try {
    const d = JSON.parse(fs.readFileSync(ANIME_DB_FILE, "utf-8"));
    ALIAS_DB = (d.items || []).map(it => ({
      t: it.t, nk: normKey(it.t), pop: it.pop || 0,
      alt: (it.alt || []).filter(a => typeof a === "string" && a.length > 2 && a.length < 60)
    }));
  } catch (e) { }
  return ALIAS_DB;
}
function dbAliases(title) {
  const tn = normKey(title);
  if (!tn) return [];
  const out = [];
  for (const e of aliasDb()) {
    if (e.nk === tn) { out.push(...e.alt); break; }
  }
  for (const e of aliasDb()) {
    if (e.alt.some(a => normKey(a) === tn)) { out.push(e.t); break; }
  }
  return [...new Set(out)].slice(0, 8);
}

/* EXPANSIÓN DE CONSULTA: si el usuario escribió el título EN ESPAÑOL (p.ej.
   «la vida diaria del rey inmortal»), AniList sabe cuál es el canónico en
   inglés («The Daily Life of the Immortal King») → la SERP busca con el
   inglés (mejor recall, la web titula en inglés) y se aprende con AMBOS. */
function expandQuery(q) {
  const qn = normKey(q);
  const out = { queries: [q], canonical: null, aliases: [q] };
  if (!qn) return out;
  let best = null;
  for (const e of aliasDb()) {
    if (e.nk === qn) { best = e; break; }
    if (e.alt.some(a => normKey(a) === qn) && (!best || e.pop > best.pop)) best = e;
  }
  if (best) {
    out.canonical = best.t;
    out.aliases = [q, best.t].concat(best.alt.filter(a => normKey(a) !== qn).slice(0, 6));
    if (normKey(best.t) !== qn) out.queries.unshift(best.t);
  }
  return out;
}

/* la ficha aprendida en /v1/anime/detail se graba en el catálogo:
   crece solo con el uso (solo fichas nuevas, dedupe por websiteParam).
   alias: las consultas que la encontraron + los sinónimos de AniList
   (título en español incluido) → la próxima búsqueda sale al instante */
/* reescritura ATÓMICA: tmp + rename → ningún lector ve el archivo a medias
   (el sembrador/cosechador puede escribir mientras el servidor busca) */
function safeWriteCatalog(rows) {
  const tmp = CATALOG_FILE + ".tmp";
  fs.writeFileSync(tmp, rows.map(r => JSON.stringify(r)).join("\n") + "\n");
  fs.renameSync(tmp, CATALOG_FILE);
}

function recordLearned(out, aliases) {
  if (!out || !out.ok || !out.title) return false;
  const cat = loadCatalog();
  for (const r of cat.rows) if (r.w && r.w === out.id) {
    /* ya estaba: añadir alias nuevos si los hay */
    if (aliases && aliases.length) {
      const extra = aliases.map(a => String(a).trim()).filter(a => a && !(r.al || []).includes(a));
      if (extra.length) {
        r.al = (r.al || []).concat(extra);
        try { safeWriteCatalog(cat.rows); CAT = null; } catch (e) { }
      }
    }
    return false;
  }
  const al = [];
  for (const a of (aliases || [])) { const s = String(a || "").trim(); if (s && s.length > 2 && s.length < 80) al.push(s); }
  for (const a of dbAliases(out.title)) if (!al.includes(a)) al.push(a);
  const rec = {
    i: String(out.numericId || out.id), n: out.title, y: out.year || null,
    c: out.kind === "movie" ? 0 : 1, k: out.kind === "movie" ? 0 : 1,
    w: out.id, e: out.totalEps || 0, s: out.score || null, p: out.poster || "",
    up: null, dub: out.dub || "sub", lang: out.audio || null,
    al: al.length ? al : undefined,
    se: (out.refList || []).map(s => [s.id, s.websiteParam, s.n]),
    du: (out.dubbingList || []).map(d => [d.id, d.name, d.audio, d.dub, d.year || null]),
    ts: Date.now(), learned: true
  };
  try {
    fs.appendFileSync(CATALOG_FILE, JSON.stringify(rec) + "\n");
    CAT = null;                       /* recargar en la próxima búsqueda */
    return true;
  } catch (e) { return false; }
}

/* ══════════════════════════════════════════════════════════════
   BÚSQUEDA VIVA (SERP) — «no necesitas saber el ID»
   ══════════════════════════════════════════════════════════════
   El buscador DuckDuckGo INDEXA las fichas de la web (con su URL
   /detail/drama/…) y se puede consultar A TRAVÉS del propio proxy de
   Google (lite-duckduckgo-com.translate.goog) → pasa el WAF igual que
   las fichas. Flujo:
     1) el usuario escribe un título (en español, inglés, romaji…)
     2) catálogo local → si está, INSTANTÁNEO (0 ms)
     3) si no está → SERP viva: DDG busca «site:… <título>» → URLs de
        fichas → se resuelven por el canal directo → se APRENDEN en el
        catálogo (con sus alias en español de AniList) → se responden
     4) la PRÓXIMA búsqueda del mismo título sale del catálogo: INSTANTÁNEA
   ──────────────────────────────────────────────────────────────── */
const DDG_HOST = "lite.duckduckgo.com";

/* v8.2 · RED COMPLETA: las fichas nuevas (pelis 2026 dobladas, animes) viven
   en los ESPEJOS de la familia — peliculapplay, dramasfree, playspelis… — y
   solo el dominio principal estaba indexado en la búsqueda. Se consulta
   site:<dominio> en cada web de la familia hasta dar con la ficha. */
const SERP_DOMAINS = [
  "peliculaplay.com", "www3.dramasfree.com", "video.playspelis.com",
  "latino.solo-latino.com", "flixlat.com", "es.cuevana4br.com",
  "ww1.123flmsfree.com", "ww20.321moviesfree.com", "ver.123pelicula.com"
];

async function serpSearch(q, opts) {
  const o = opts || {};
  const k = "gt2:serp:" + normKey(q);
  const hit = cacheGet(k, 30 * 60 * 1000);
  if (hit) return hit;

  /* intento de SERP para UN dominio: 1) DDG directo (rápido en casa/Termux;
     en datacenter responde 202 y cae al 2), 2) DDG vía el proxy de Google */
  async function tryDomain(dom) {
    const pathq = "/lite/?q=" + encodeURIComponent("site:" + dom + " " + q);
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), o.directMs || 4000);
      try {
        const rr = await fetch("https://" + DDG_HOST + pathq, {
          signal: ctrl.signal, headers: { "user-agent": UA }
        });
        if (rr.status === 200) {
          const tx = await rr.text();
          if (/detail\/(drama|movie)/.test(tx)) return tx + "  [canal: DDG directo/" + dom + "]";
        }
      } finally { clearTimeout(t); }
    } catch (e) { }
    const r = await googFetch(pathq, { tries: 2, host: DDG_HOST, ms: o.ms || 15000 });
    if (r && r.ok && /detail\/(drama|movie)/.test(String(r.text || "")))
      return String(r.text) + "  [canal: DDG goog/" + dom + "]";
    return "";
  }

  let html = "";
  const maxDom = o.maxDomains || 4;
  for (const dom of SERP_DOMAINS.slice(0, maxDom)) {
    html = await tryDomain(dom);
    if (html) break;
  }
  /* 3) respaldo final: BING vía el proxy de Google, con consulta OR sobre
     los tres dominios más poblados (otro motor, otro anti-bot) */
  if (!html) {
    const bingQ = "(site:" + SERP_DOMAINS[0] + " OR site:" + SERP_DOMAINS[1] + " OR site:" + SERP_DOMAINS[2] + ") " + q;
    const bingPath = "/search?q=" + encodeURIComponent(bingQ);
    const r = await googFetch(bingPath, { tries: 2, host: "www.bing.com", ms: o.ms || 15000 });
    if (r && r.ok && /detail\/(drama|movie)/.test(String(r.text || ""))) html = String(r.text) + "  [canal: Bing goog/red]";
  }
  if (!html) {
    cachePut(k, []);          /* negativo 30 min: no martillar el SERP caído */
    return [];
  }
  /* URLs de fichas en CUALQUIER web de la familia (y sus formas .goog):
     /es|en|fr/detail/{tipo}/{seg}/{ep?} */
  const domRe = "(?:solo-latino\\.com|solo--latino-com\\.translate\\.goog|playspelis\\.com|playspelis-com\\.translate\\.goog|flixlat\\.com|flixlat-com\\.translate\\.goog|cuevana4br\\.com|cuevana4br-com\\.translate\\.goog|dramasfree\\.com|dramasfree-com\\.translate\\.goog|123flmsfree\\.com|123flmsfree-com\\.translate\\.goog|321moviesfree\\.com|321moviesfree-com\\.translate\\.goog|123pelicula\\.com|123pelicula-com\\.translate\\.goog|peliculaplay\\.com|peliculaplay-com\\.translate\\.goog)";
  const re = new RegExp("https?://[a-zA-Z0-9.-]*" + domRe + "(?:/[a-z]{2})?/detail/(drama|movie|anime)/([a-zA-Z0-9_-]+(?:-[a-zA-Z0-9_-]+)*)(?:/\\d+)?", "g");
  const seen = new Set();
  const out = [];
  let m;
  while ((m = re.exec(html)) !== null) {
    const kind = m[1] === "movie" ? "movie" : "drama";
    const seg = m[2];
    if (seen.has(seg)) continue;
    seen.add(seg);
    out.push({ kind, seg });
  }
  if (!out.length) { cachePut(k, []); return []; }
  cachePut(k, out);
  return out.slice(0, 8);
}

/* ¿la ficha se parece a lo buscado? (mismas claves, palabras en común,
   o coincidencia con el canónico/alias de AniList de la consulta) */
function titleMatches(q, title, canonical) {
  const qn = normKey(q), tn = normKey(title), cn = normKey(canonical || "");
  if (!qn || !tn) return false;
  if (qn === tn || (cn && tn.startsWith(cn)) || (cn && cn.startsWith(tn))) return true;
  for (const base of [qn, cn].filter(Boolean)) {
    const bw = base.split(" ").filter(w => w.length > 2);
    const tw = tn.split(" ").filter(w => w.length > 2);
    if (!bw.length) continue;
    const common = bw.filter(w => tw.includes(w)).length;
    if (common >= Math.max(1, Math.ceil(bw.length * 0.5))) return true;
  }
  return false;
}

/* búsqueda viva completa: SERP → resolver fichas → aprender → items */
async function findLive(q, ep, opts) {
  const o = opts || {};
  const t0 = Date.now();
  try {
    const exp = expandQuery(q);
    let cands = [];
    for (const qq of exp.queries.slice(0, 2)) {          /* 1) inglés canónico 2) tal cual */
      cands = await serpSearch(qq, { ms: o.serpMs || 15000 });
      if (cands.length) break;
    }
    if (!cands.length) return { ok: false, mode: "serp", items: [], via: "SERP DDG vía .goog (sin resultados)" };
    const items = [];
    const probar = Math.min(o.maxFichas || 3, cands.length);
    for (let i = 0; i < probar; i++) {
      const c = cands[i];
      const d = await detail(c.seg, c.kind, ep || 1, { verify: false, ms: 20000 });
      if (d && d.ok && (titleMatches(q, d.title, exp.canonical) || o.trustSerp)) {
        recordLearned(d, exp.aliases);   /* aprende con TODOS los alias (español incluido) */
        items.push({
          title: d.title, id: String(d.numericId || d.id) + (/^\d/.test(String(d.numericId || d.id)) ? "-S" : ""),
          kind: d.kind, url: d.urlNumerica || d.url, match: true,
          poster: d.poster, year: d.year, eps: d.totalEps, dub: d.dub,
          seasons: d.seasons, dubs: d.dubbingList, source: "serp-viva"
        });
        if (items.length >= (o.maxItems || 3)) break;
      }
    }
    return {
      ok: items.length > 0, mode: "serp-viva", items,
      candidatos: cands.length, ms: Date.now() - t0,
      via: "SERP DDG vía proxy de Google → fichas resueltas por canal directo (y APRENDIDAS en el catálogo)"
    };
  } catch (e) {
    return { ok: false, mode: "serp", items: [], error: String(e.message || e), ms: Date.now() - t0 };
  }
}

/* estado de la cosecha (para /v1/harvest/status) */
function harvestStatus() {
  const cat = loadCatalog();
  let st = {};
  try { st = JSON.parse(fs.readFileSync(path.join(__dirname, "harvest-state.json"), "utf-8")); } catch (e) { }
  let lastTs = 0;
  for (const r of cat.rows) if (r.ts > lastTs) lastTs = r.ts;
  return {
    fichas: cat.rows.length,
    clavesBusqueda: cat.byNorm.size,
    estado: st.done != null ? st : null,
    ultimaFicha: lastTs ? new Date(lastTs).toISOString() : null,
    rangoTotal: "IDs 1…~150.000 · tipos drama+movie",
    comoCompletarlo: "en Termux (tu IP pasa el WAF): node harvest-v8.js --mode direct --from 1 --to 150000 --concurrency 12"
  };
}

/* salud: una ficha conocida por el canal directo */
async function health() {
  const t0 = Date.now();
  try {
    const r = await googFetch("/es/detail/drama/" + SEED_ID + "-S", { tries: 1, ms: 12000 });
    return { ok: !!(r && r.ok), ms: Date.now() - t0, canal: ".translate.goog directo", host: googHost(FLAGSHIP), buildId: BUILD_ID || null };
  } catch (e) {
    return { ok: false, ms: Date.now() - t0, error: String(e.message || e).slice(0, 80) };
  }
}

module.exports = {
  googHost, googFetch, ensureBuildId, parseIdent, detail,
  detailUrl, allUrls, loadCatalog, searchCatalog, catToItem, catToCard,
  recordLearned, harvestStatus, health, normKey,
  serpSearch, findLive, dbAliases, expandQuery, cleanName2, titleMatches,
  ECO_HOSTS, FLAGSHIP, UA, getBuildId: () => BUILD_ID
};
