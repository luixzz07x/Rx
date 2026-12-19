/* seekee.js — CANAL SEEKEE (v8.4): búsqueda INSTANTÁNEA + VÍDEO DIRECTO
 * ────────────────────────────────────────────────────────────────────────
 * El usuario usaba la app «Seekee» (MovieBox de Aoneroom, paquete
 * com.community.oneroom): resultados al instante… pero con anuncios.
 * Analizando su APK (apk.aoneroom.com) se descubrió su catálogo:
 *
 *   1) API:   POST https://h5-api.aoneroom.com/wefeed-h5api-bff/subject/search
 *             {"keyword":"…","pageNum":1,"pageSize":24}  (~300 ms, sin token)
 *   2) web:   GET  https://movieboxhd.net/web/searchResult?keyword=…
 *             (la propia web renderiza los resultados EN EL SERVIDOR →
 *              funciona siempre, aunque la API acelere la IP por ráfagas)
 *
 * v8.4 · VÍDEO DIRECTO EN ESPAÑOL (el gran salto): su flujo interno es
 *   1) GET  https://h5-api.aoneroom.com/wefeed-h5api-bff/detail?detailPath=…
 *      → data.subject.dubs[]  (¡cada IDIOMA es un subject propio!)
 *        · "esla dub"  = español LATINO doblado  ← prioridad
 *        · "Spanish dub" = castellano · "Spanish sub" = subtitulado
 *      → data.resource.seasons[] = { se, maxEp, resolutions[] }
 *   2) GET  https://movieboxhd.net/wefeed-h5api-bff/subject/play
 *          ?subjectId=<idDelDub>&se=<temporada>&ep=<episodio>&detailPath=<path>&streamSignType=1
 *      → data.streams[] = MP4 firmados (360/480/720), vipLocked:false
 *      → la URL firmada caduca en ~1-2 h; se puede volver a pedir siempre.
 *   Probado con curl desde el servidor: Cars esla (mp4 360/480) y One Piece
 *   esla S1E1 (mp4 360/720). El CDN (hakunaymatata.com) pide Referer y
 *   limita ráfagas: con Referer normal va fino.
 *   NOTA: video.playspelis.com (la web del reproductor español) está tras
 *   Cloudflare y bloquea IPs de datacenter → NO se usa: la API pública da
 *   el mismo vídeo sin pasar por allí.
 */

"use strict";
const { execFile } = require("child_process");

const API_SEARCH = "https://h5-api.aoneroom.com/wefeed-h5api-bff/subject/search";
const API_DETAIL = "https://h5-api.aoneroom.com/wefeed-h5api-bff/detail";
const API_PLAY   = "https://movieboxhd.net/wefeed-h5api-bff/subject/play";
const WEB_SEARCH = "https://movieboxhd.net/web/searchResult";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
const TTL = 30 * 60 * 1000;             /* 30 min de caché (búsqueda) */
const TTL_DETAIL = 12 * 60 * 60 * 1000; /* 12 h (doblajes/temporadas) */
const TTL_PLAY = 15 * 60 * 1000;        /* 15 min (URL firmada ~1-2 h) */
const cache = new Map();                /* q → {t, items} */
const cacheDetail = new Map();          /* path → {t, data} */
const cachePlay = new Map();            /* id|se|ep → {t, data} */
let apiAcelerada = 0;                   /* la API devuelve «invalid token» por ráfaga */

/* normaliza un item de la API a la forma de tarjeta de la app */
function normApiItem(x) {
  if (!x || !x.title) return null;
  return {
    title: String(x.title).trim(),
    kind: x.subjectType === 2 ? "drama" : "movie",
    year: parseInt(String(x.releaseDate || "").slice(0, 4), 10) || null,
    poster: x.cover || "",
    description: String(x.description || "").slice(0, 240),
    genre: Array.isArray(x.genre) ? x.genre.filter(Boolean).slice(0, 5) : [],
    subtitles: typeof x.subtitles === "string" ? x.subtitles.split(",").filter(s => s && s.length < 24).slice(0, 12) : [],
    subjectId: String(x.subjectId || ""),
    detailPath: x.detailPath || null,
    hasResource: !!x.hasResource,
    imdb: x.imdbRatingValue ? String(x.imdbRatingValue) : null,
    match: false, url: null, id: null,
    source: "seekee"
  };
}

/* raspa las tarjetas de la página SSR de movieboxhd.net (vía 2) */
function normWebItem(art) {
  const mh = art.match(/<h2[^>]*><a href="\/play\/([a-zA-Z0-9-]+)\?id=(\d+)[^"]*"[^>]*>([^<]+)<\/a>/);
  if (!mh) return null;
  const mp = art.match(/data-src="(https?:\/\/[^"]+\.(?:jpg|png|webp)[^"]*)"/);
  const my = art.match(/result-meta[\s\S]{0,400}?<span[^>]*>(\d{4})<\/span>/);
  const mr = art.match(/<strong[^>]*>([\d.]+)<\/strong>/);
  return {
    title: String(mh[3]).trim(),
    kind: /\/tv|series|season/i.test(art) ? "drama" : "movie",
    year: my ? parseInt(my[1], 10) : null,
    poster: mp ? mp[1] : "",
    description: "",
    genre: [], subtitles: [],
    subjectId: mh[2], detailPath: mh[1],
    hasResource: true,
    imdb: mr ? mr[1] : null,
    match: false, url: null, id: null,
    source: "seekee-web"
  };
}

/* petición HTTP con curl como subproceso: su WAF distingue el fingerprint
   TLS de Node (rechaza «invalid token») del de curl — por eso no fetch() */
function curlJson(url, body, ms) {
  return new Promise(resolve => {
    const args = ["-s", "--max-time", String(Math.ceil((ms || 8000) / 1000)), "-X", "POST",
      "-H", "Content-Type: application/json", "-A", UA,
      "-H", "Origin: https://movieboxhd.net", "-H", "Referer: https://movieboxhd.net/web/searchResult",
      "--data-binary", JSON.stringify(body), url];
    execFile("curl", args, { timeout: ms || 8000, maxBuffer: 3e6 }, (err, so) => {
      if (err || !so) return resolve(null);
      try { resolve(JSON.parse(so)); } catch (e) { resolve(null); }
    });
  });
}
function curlPage(url, ms) {
  return new Promise(resolve => {
    execFile("curl", ["-s", "-L", "--max-time", String(Math.ceil((ms || 12000) / 1000)), "-A", UA, url],
      { timeout: ms || 12000, maxBuffer: 12e6 }, (err, so) => resolve(err || !so ? "" : String(so)));
  });
}

async function searchSeekee(q, limit) {
  const qq = String(q || "").trim().slice(0, 120);
  if (!qq) return [];
  const k = qq.toLowerCase() + "|" + (limit || 12);
  const hit = cache.get(k);
  if (hit && Date.now() - hit.t < TTL) return hit.items;

  let items = [];
  /* 1) API directa (rápida) si no está acelerada */
  if (Date.now() - apiAcelerada > 10 * 60 * 1000) {
    const j = await curlJson(API_SEARCH, { keyword: qq, pageNum: 1, pageSize: Math.min(24, Math.max(6, limit || 12)) }, 8000);
    if (j && j.code === 0 && j.data && Array.isArray(j.data.items)) {
      items = j.data.items.map(normApiItem).filter(Boolean);
    } else if (j && (j.code === 400 || j.code === 441)) {
      apiAcelerada = Date.now();      /* acelerada: usa la web un buen rato */
    }
  }
  /* 2) vía web SSR: la página renderiza los resultados su lado servidor */
  if (!items.length) {
    const html = await curlPage(WEB_SEARCH + "?keyword=" + encodeURIComponent(qq), 12000);
    const arts = html.split('<article class="search-result-card"');
    if (arts.length > 1) {
      items = arts.slice(1).map(a => normWebItem(a.slice(0, 3000))).filter(Boolean);
    }
  }
  items = items.slice(0, limit || 12);
  if (items.length) cache.set(k, { t: Date.now(), items });
  return items;
}

/* ═════════════ v8.4 · VÍDEO DIRECTO EN ESPAÑOL ════════════════════════ */

/* GET con Referer de la propia web. Las dos cabeceras mágicas
   (X-No-High-Risk-Restrict: 0 + x-request-lang) son las que su propia web
   manda en cada fetch: SIN ellas la API devuelve «streams: []» a partir del
   episodio 2 (marca el tráfico como «high risk»); CON ellas abre TODO:
   películas, todos los episodios y todos los doblajes. Sin cookie. */
function curlGetJson(url, referer, ms) {
  return new Promise(resolve => {
    const args = ["-s", "--max-time", String(Math.ceil((ms || 9000) / 1000)),
      "-A", UA, "-H", "Accept: application/json",
      "-H", "X-No-High-Risk-Restrict: 0", "-H", "x-request-lang: en",
      "-H", "Origin: https://movieboxhd.net"];
    if (referer) args.push("-H", "Referer: " + referer);
    args.push(url);
    execFile("curl", args, { timeout: ms || 9000, maxBuffer: 6e6 }, (err, so) => {
      if (err || !so) return resolve(null);
      try { const j = JSON.parse(so); resolve(j && j.code === 0 ? j : null); }
      catch (e) { resolve(null); }
    });
  });
}

/* 1) detail?detailPath=… → { subject, dubs[], seasons[], title, kind } */
async function getDetail(detailPath) {
  const path = String(detailPath || "").trim().replace(/^\/+/, "");
  if (!path || !/^[a-z0-9-]{3,80}$/i.test(path)) return null;
  const hit = cacheDetail.get(path);
  if (hit && Date.now() - hit.t < TTL_DETAIL) return hit.data;

  const j = await curlGetJson(API_DETAIL + "?detailPath=" + encodeURIComponent(path),
    "https://movieboxhd.net/play/" + path, 9000);
  if (!j || !j.data || !j.data.subject) return null;
  const s = j.data.subject;
  const r = j.data.resource || {};
  const data = {
    subjectId: String(s.subjectId || ""),
    title: String(s.title || ""),
    kind: s.subjectType === 2 ? "drama" : "movie",
    year: parseInt(String(s.releaseDate || "").slice(0, 4), 10) || null,
    poster: s.cover || "",
    description: String(s.description || "").slice(0, 300),
    dubs: (Array.isArray(s.dubs) ? s.dubs : []).map(d => ({
      subjectId: String(d.subjectId || ""),
      lanName: d.lanName || "",
      lanCode: d.lanCode || "",
      type: d.type,                    /* 0 = doblado, 1 = subtitulado */
      detailPath: d.detailPath || ""
    })),
    seasons: (Array.isArray(r.seasons) ? r.seasons : []).map(x => ({
      se: x.se || 1, maxEp: x.maxEp || 0, allEp: x.allEp || ""
    })),
    source: r.source || ""
  };
  cacheDetail.set(path, { t: Date.now(), data });
  return data;
}

/* 2) subject/play → streams MP4 firmados (cada idioma es un subject) */
async function getPlay(subjectId, detailPath, se, ep) {
  const sid = String(subjectId || "").trim();
  const path = String(detailPath || "").trim();
  if (!/^\d{5,25}$/.test(sid) || !path) return null;
  const seN = Math.max(0, parseInt(se, 10) || 0);
  const epN = Math.max(0, parseInt(ep, 10) || 0);
  const k = sid + "|" + seN + "|" + epN;
  const hit = cachePlay.get(k);
  if (hit && Date.now() - hit.t < TTL_PLAY) return hit.data;

  const url = API_PLAY + "?subjectId=" + sid + "&se=" + seN + "&ep=" + epN +
    "&detailPath=" + encodeURIComponent(path) + "&streamSignType=1";
  const j = await curlGetJson(url, "https://movieboxhd.net/play/" + path + "?id=" + sid, 9000);
  if (!j || !j.data) return null;
  const d = j.data;
  const streams = []
    .concat(Array.isArray(d.streams) ? d.streams : [])
    .concat(Array.isArray(d.hls) ? d.hls : [])
    .filter(s => s && s.url && !s.vipLocked)
    .map(s => ({
      format: s.format || "MP4",
      url: String(s.url),
      res: parseInt(s.resolutions, 10) || 0,
      duration: s.duration || null
    }))
    .sort((a, b) => b.res - a.res);            /* mejor calidad primero */
  if (!streams.length) return null;
  const data = { streams, freeNum: d.freeNum, limited: !!d.limited };
  cachePlay.set(k, { t: Date.now(), data });
  return data;
}

/* 3) PIPELINE COMPLETO: detailPath (+se/ep) → MP4 en español.
   Prueba los idiomas en orden de preferencia: si el primero no tiene
   streams subidos (p. ej. Naruto esla existe pero sin recurso), pasa
   al siguiente: latino → castellano → subtitulado → original. */
async function resolveSpanish(detailPath, se, ep) {
  const det = await getDetail(detailPath);
  if (!det) return null;
  const seN = det.kind === "movie" ? 0 : Math.max(1, parseInt(se, 10) || 1);
  const epN = det.kind === "movie" ? 0 : Math.max(1, parseInt(ep, 10) || 1);
  const orden = [];
  const esla = det.dubs.find(d => /esla/i.test(d.lanCode || "") || /esla/i.test(d.lanName || ""));
  const esDub = det.dubs.find(d => (d.lanCode === "es" || /spanish dub/i.test(d.lanName)) && d.type === 0);
  const esSub = det.dubs.find(d => (d.lanCode === "es" || /spanish sub/i.test(d.lanName)) && d.type === 1);
  const orig = det.dubs.find(d => d.original !== false) || det.dubs[0];
  for (const d of [esla, esDub, esSub, orig]) {
    if (d && d.subjectId && d.detailPath && !orden.some(x => x.subjectId === d.subjectId)) orden.push(d);
  }
  let ultimo = null;
  for (const d of orden) {
    const play = await getPlay(d.subjectId, d.detailPath, seN, epN);
    if (!play) continue;
    const modo = d === esla ? "español latino"
      : d === esDub ? "español castellano"
      : d === esSub ? "español subtitulado" : "original";
    const r = {
      ok: true,
      title: det.title,
      kind: det.kind,
      year: det.year,
      poster: det.poster,
      description: det.description,
      audio: modo,
      dub: d.lanName,
      subjectId: d.subjectId,
      detailPath: d.detailPath,
      se: seN, ep: epN,
      seasons: det.seasons,
      totalEps: det.seasons.length ? det.seasons[0].maxEp : null,
      source: det.source,
      streams: play.streams,
      url: play.streams[0].url
    };
    if (/español/i.test(modo)) return r;       /* español encontrado: fuera */
    ultimo = ultimo || r;                       /* recuerda el original por si acaso */
  }
  return ultimo;                                /* solo original… o null */
}

module.exports = { searchSeekee, getDetail, getPlay, resolveSpanish };
