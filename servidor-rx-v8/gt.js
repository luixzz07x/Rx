/* ================================================================
   gt.js — PROXY DE GOOGLE TRANSLATE (v7.0) «el traductor que abre»
   ================================================================
   El WAF de Cloudflare de las 9 webs del ecosistema bloquea las IP de
   datacenter (Render): fetch directo y hasta Chromium real devuelven
   403. PERO el proxy de traducción web de Google
   (https://translate.google.com/translate?sl=auto&tl=es&u=<URL>)
   SÍ pasa: la petición a la web la hacen los servidores de Google, que
   el WAF deja pasar. Verificado 19-12-2026:

     · fetch directo  https://latino.solo-latino.com/es/search?q=x  → 403
     · vía traductor  (misma URL)                                    → 200
     · las FICHAS /es/detail/{tipo}/{ID}/{ep} traen su __NEXT_DATA__
       COMPLETO en el HTML: título, póster, temporadas, episodios y
       los m3u8 DIRECTOS firmados (mediaInfoList) → el servidor puede
       entregar el JSON del capítulo aunque esté en Render.
     · los m3u8 del CDN (data-limit-*.…) se sirven SIN WAF: la app
       los reproduce directo.

   Notas honestas: Google puede limitar el ritmo (se reintenta con
   pausa y rotando tl), y las páginas de BÚSQUEDA/home se rellenan por
   JS en el navegador (el traductor no ejecuta ese JS): para buscar
   por título sigue haciendo falta el índice propio o el puente con la
   IP del móvil (v6.2.2). Las fichas, en cambio, vienen completas por
   SSR — y eso es lo que consume este módulo.
   ================================================================ */
"use strict";

const http = require("http");
const crypto = require("crypto");

/* las 9 webs del ecosistema (mismo orden que ultraplugin/find.js) */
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
const FLAGSHIP = ECO_HOSTS[0];

/* perfiles móviles (el WAF trata mejor a los móviles) */
const MOBILE_UAS = [
  "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36",
  "Mozilla/5.0 (Linux; Android 14; SM-A546B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0 Mobile Safari/537.36",
  "Mozilla/5.0 (Linux; Android 12; SM-G991B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36"
];
let uaIdx = 0;
function mobileUA() { uaIdx = (uaIdx + 1) % MOBILE_UAS.length; return MOBILE_UAS[uaIdx]; }

/* ---------- caché con TTL ---------- */
const CACHE = new Map();
function cacheGet(k, ttlMs) {
  const c = CACHE.get(k);
  if (c && Date.now() - c.at < ttlMs) return c.v;
  return null;
}
function cachePut(k, v) {
  CACHE.set(k, { at: Date.now(), v });
  if (CACHE.size > 300) for (const k2 of [...CACHE.keys()].slice(0, 120)) CACHE.delete(k2);
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

/* ---------- LIMITADOR DE RITMO (Google manda a /sorry/ si aprietas) ----------
   Verificado: ráfagas de ~3+ peticiones seguidas → 429 + redirect a
   google.com/sorry (CAPTCHA). Con ≥2,5 s entre peticiones va fino.
   El limidor encola TODAS las peticiones al traductor y las espacia. */
const GT_MIN_INTERVAL = 2600;          // ms entre peticiones al traductor
let gtQueueTail = Promise.resolve();
let gtLastAt = 0;
function gtSchedule(fn) {
  const run = async () => {
    const wait = Math.max(0, GT_MIN_INTERVAL - (Date.now() - gtLastAt));
    if (wait) await sleep(wait);
    gtLastAt = Date.now();
    return fn();
  };
  gtQueueTail = gtQueueTail.then(run, run);
  return gtQueueTail;
}

/* detecta la página del CAPTCHA de Google (429 → /sorry/) */
function isSorryPage(r) {
  if (!r) return false;
  if (r.status === 429) return true;
  const u = String(r.finalUrl || "");
  return /\/sorry\//.test(u) || /^<!DOCTYPE html PUBLIC/.test(String(r.text || "").trim()) && /google\.com\/sorry/.test(String(r.finalUrl || ""));
}

/* ---------- fetch crudo (Node http/https sin dependencias) ----------
   Se usa fetch nativo si existe (Node 18+); si no, http/https manual. */
async function rawFetch(url, ms, headers) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms || 20000);
  try {
    const r = await fetch(url, {
      signal: ctrl.signal, redirect: "follow",
      headers: Object.assign({
        "user-agent": mobileUA(),
        "accept": "text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8",
        "accept-language": "es-ES,es;q=0.9,en;q=0.6"
      }, headers || {})
    });
    return { ok: r.ok, status: r.status, text: await r.text(), finalUrl: r.url, headers: r.headers };
  } finally { clearTimeout(t); }
}

/* ---------- el proxy del traductor ----------
   translate.google.com/translate?sl=auto&tl=<idioma>&u=<url-codificada>
   responde 302 → https://{host-transformado}.translate.goog/… y ahí está
   el contenido real. Rotar tl (es/en/pt) varía la caché de Google y
   ayuda cuando devuelve 429/5xx. TODAS las peticiones pasan por el
   limitador de ritmo (gtSchedule) para no caer en /sorry/. */
async function gtFetch(url, opts) {
  const o = opts || {};
  const ms = o.ms || 20000;
  const tls = ["es", "en", "pt", "fr"];
  let last = null;
  for (let i = 0; i < (o.tries || 2); i++) {
    const tl = tls[(i + (o.tlSeed || 0)) % tls.length];
    const prox = "https://translate.google.com/translate?sl=auto&tl=" + tl + "&u=" + encodeURIComponent(url);
    const r = await gtSchedule(() => rawFetch(prox, ms));
    if (r && r.ok && r.text && r.text.length > 500) {
      if (r.finalUrl && /\.translate\.goog\//.test(r.finalUrl)) return r;
      last = r;
    } else if (r && (isSorryPage(r) || r.status === 429 || r.status === 403)) {
      /* CAPTCHA de Google: esperar y probar con otro idioma (cambia la
         caché del traductor); si insiste, se rinde — mejor degradarse
         que insistir y bloquear la IP para todos */
      last = r;
      await sleep(4000 + 3000 * (i + 1));
    } else {
      last = r;
      if (i === 0 && r && !r.ok && r.status && r.status < 500 && r.status !== 404) break;  // error de la web, no de Google: no reintentar
    }
  }
  return last || { ok: false, status: 0, text: "", finalUrl: "" };
}

/* ---------- extraer __NEXT_DATA__ del HTML traducido ---------- */
function extractNextData(html) {
  try {
    const m = String(html || "").match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/);
    if (!m) return null;
    return JSON.parse(m[1]);
  } catch (e) { return null; }
}

/* ---------- construcción de URLs del ecosistema ---------- */
function detailUrl(host, kind, id, ep) {
  const k = kind === "movie" ? "movie" : (kind === "anime" ? "drama" : (kind || "drama"));
  let u = "https://" + host + "/es/detail/" + k + "/" + id;
  if (k !== "movie" && ep) u += "/" + parseInt(ep, 10);
  return u;
}
function allUrls(id, kind, ep) {
  const urls = {};
  for (const h of ECO_HOSTS) urls[h] = detailUrl(h, kind, id, ep);
  return urls;
}

/* ---------- la FICHA completa de un capítulo vía traductor ----------
   Devuelve { ok, … } con TODO lo que la app necesita para reproducir:
   episodios, temporadas y los m3u8 directos (verificados). */
async function detail(id, kind, ep, opts) {
  const o = opts || {};
  ep = parseInt(ep, 10) || 1;
  id = String(id || "").trim().replace(/^\/+|\/+$/g, "");
  if (!id) return { ok: false, error: "falta ?id= (websiteParam, p.ej. FHlVhWt6O4KFZJnoMQejq-Rent-a-Girlfriend)" };
  /* acepta URL completa: https://host/es/detail/drama/ID/3 */
  const mUrl = id.match(/^https?:\/\/([^\/]+)\/es\/detail\/(drama|movie|anime)\/([^\/]+)(?:\/(\d+))?/i);
  if (mUrl) {
    if (!kind) kind = mUrl[2];
    id = mUrl[3];
    if (!o.host) o.host = mUrl[1];
    if (mUrl[4]) ep = parseInt(mUrl[4], 10);
  }
  /* acepta kind=drama|serie|anime (sinónimos) */
  if (/^(serie|series|anime|dorama)$/i.test(kind || "")) kind = "drama";
  kind = kind === "movie" ? "movie" : "drama";

  const ck = "gt:detail:" + kind + ":" + id + ":" + ep;
  const hit = o.fresh ? null : cacheGet(ck, 20 * 60 * 1000);
  if (hit) return Object.assign({ cache: true }, hit);

  const host = ECO_HOSTS.includes(o.host) ? o.host : FLAGSHIP;
  const url = detailUrl(host, kind, id, ep);
  const t0 = Date.now();
  const r = await gtFetch(url, { ms: 25000, tries: 3 });
  if (!r || !r.ok) {
    const porQue = (r && isSorryPage(r))
      ? "Google Translate está pidiendo CAPTCHA (demasiadas peticiones): espera un momento y reintenta — los m3u8 ya cacheados siguen servidos"
      : "la web no respondió a través del traductor (HTTP " + (r && r.status) + ")";
    return { ok: false, error: porQue, url, id, kind, ep };
  }
  const data = extractNextData(r.text);
  if (!data || !data.props || !data.props.pageProps) {
    return { ok: false, error: "la ficha no existe o el traductor devolvió su página de error (¿ID correcto?)", url, id, kind, ep };
  }
  const pp = data.props.pageProps;
  /* la web sirve una ficha VACÍA para IDs que no existen (pageProps sin
     name/websiteParam/episodios): no confundirla con un acierto */
  if (!pp.name && !pp.websiteParam && !(pp.episodeVo || []).length && !(pp.mediaInfoList || []).length) {
    const err = { ok: false, error: "esa ficha no existe en la web (ID sin contenido)", url, id, kind, ep };
    cachePut(ck, err);   // caché negativa: no volver a pedirlo a Google
    return err;
  }

  /* ---- normalizar TODO lo que la app necesita ---- */
  const buildId = (pp.websiteParam || id);
  const out = {
    ok: true, id: buildId, kind, ep, host,
    title: cleanName(pp.name),
    titleOriginal: pp.name || null,
    poster: pp.coverVerticalUrl || "",
    backdrop: pp.coverHorizontalUrl || "",
    year: pp.year || null,
    score: pp.score || null,
    genres: (pp.tagNameList || []).slice(0, 6),
    intro: typeof pp.introduction === "string" ? pp.introduction.slice(0, 500) : "",
    totalEps: (pp.episodeVo || []).length,
    currentEpisodeNumber: parseInt(pp.currentEpisodeNumber, 10) || ep,
    audio: pp.audioLanguageCode || null,           // es = doblaje, ja = sub
    dub: pp.dubMode === "1" || /es/i.test(pp.audioLanguageCode || "") ? "latino" : "sub",
    url, urls: allUrls(buildId, kind, ep),
    via: "proxy traductor Google → " + host + " (IP de datacenter pasa el WAF)",
    ms: Date.now() - t0
  };

  /* episodios: [{n, defs}] */
  out.episodes = (pp.episodeVo || []).map(e => ({
    n: e.seriesNo, id: e.id,
    defs: (e.definitionList || []).map(d => d.description || d.code)
  }));

  /* temporadas (websiteParam de cada una) */
  out.seasons = (pp.seasons || []).map(s => ({
    n: s.seriesNo, name: s.name, websiteParam: s.websiteParam,
    url: detailUrl(host, kind, s.websiteParam, 1), eps: (s.episodes || []).length
  }));
  out.refList = (pp.refList || []).map(s => ({ n: s.seriesNo, websiteParam: s.websiteParam }));
  out.dubbingList = (pp.dubbingList || []).map(d => ({
    name: cleanName(d.name), websiteParam: d.websiteParam,
    audio: d.audioLanguageCode, dub: d.dubMode === "1" ? "latino" : "sub"
  }));

  /* m3u8 directos del capítulo pedido (con verificación opcional) */
  out.media = (pp.mediaInfoList || []).map(mm => ({
    label: defLabel(mm.currentDefinition),
    url: mm.mediaUrl,
    kind: "hls"
  }));
  if (o.verify !== false && out.media.length) {
    for (const mm of out.media) {
      mm.verified = !!(await verifyHls(mm.url).catch(() => false));
    }
    /* re-ordenar: verificados primero, mejor calidad primero */
    out.media.sort((a, b) => (b.verified - a.verified) || (defOrder(b.label) - defOrder(a.label)));
  }
  cachePut(ck, out);
  return out;
}

function cleanName(n) {
  return String(n || "").replace(/^\s*\[Doblaje Espa[nñ]ol\]\s*/i, "").trim();
}
function defLabel(code) {
  const c = String(code || "").toUpperCase();
  if (c.includes("SD") || c.includes("1080") || c.includes("720")) return c.includes("SD") ? "720P" : c;
  if (c.includes("LD")) return "540P";
  if (c.includes("FD")) return "360P";
  return c || "AUTO";
}
function defOrder(l) { const m = parseInt(String(l), 10); return isFinite(m) ? m : 0; }

/* ---------- verificación de un m3u8 (retorna true/false) ---------- */
async function verifyHls(url) {
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 12000);
    const r = await fetch(url, {
      signal: ctrl.signal, redirect: "follow",
      headers: { "user-agent": mobileUA(), "accept": "*/*", "range": "bytes=0-1023" }
    });
    clearTimeout(t);
    if (!r.ok && r.status !== 206) return false;
    const txt = (await r.text()).slice(0, 512);
    return txt.indexOf("#EXTM3U") >= 0;
  } catch (e) { return false; }
}

/* ---------- salud del traductor (prueba rápida) ---------- */
let healthState = { ok: null, at: 0, ms: null };
async function health() {
  if (Date.now() - healthState.at < 60000) return Object.assign({}, healthState, { cached: true });
  const t0 = Date.now();
  try {
    const r = await gtFetch(detailUrl(FLAGSHIP, "drama", "FHlVhWt6O4KFZJnoMQejq-Rent-a-Girlfriend", 1), { ms: 15000, tries: 1 });
    const ok = !!(r && r.ok && extractNextData(r.text));
    healthState = { ok, at: Date.now(), ms: Date.now() - t0, probado: FLAGSHIP };
  } catch (e) {
    healthState = { ok: false, at: Date.now(), ms: Date.now() - t0, error: String(e.message || e).slice(0, 80) };
  }
  return healthState;
}

module.exports = {
  ECO_HOSTS, FLAGSHIP, gtFetch, extractNextData, detail, verifyHls,
  detailUrl, allUrls, health, cleanName
};
