/**
 * lib/parse.js — parseo de HTML con cheerio (v3.0: dependencias reales,
 * reemplaza los regex sueltos de v2.0 — más robusto ante HTML cambiante).
 *
 *  - selectores CSS reales (findText, findLinks, findIframes, findPlayers)
 *  - decodifica entidades HTML y \u002F\/ dentro de scripts
 *  - detección de medios incrustados (m3u8/mpd/mp4, jwplayer/plyr/videojs,
 *    JSON dentro de scripts, atob/base64)
 *  - JSON-LD y OpenGraph estructurados con cheerio (no regex)
 */
const cheerio = require('cheerio');

const ENTITIES = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&nbsp;': ' ', '&iacute;': 'í', '&aacute;': 'á', '&eacute;': 'é', '&oacute;': 'ó', '&uacute;': 'ú', '&ntilde;': 'ñ' };

function decodeEntities(s) {
  return String(s || '').replace(/&(amp|lt|gt|quot|#39|nbsp|iacute|aacute|eacute|oacute|uacute|ntilde);/g, (m) => ENTITIES[m] || m);
}

/** unescape de JS embebido (\u002F, \/, \x2F) */
function unescapeJS(s) {
  return String(s || '')
    .replace(/\\u002F/gi, '/')
    .replace(/\\u0026/gi, '&')
    .replace(/\\\//g, '/')
    .replace(/\\x2F/gi, '/');
}

function load(html) {
  return cheerio.load(String(html || ''));
}

/** texto de un selector (trim, entidades) */
function findText($, selector) {
  const el = $(selector).first();
  return el.length ? decodeEntities(el.text()).trim() : '';
}

/** enlaces internos que parecen fichas de serie/película/anime */
function findContentLinks($, base) {
  const out = [];
  const seen = new Set();
  $('a[href]').each((_, el) => {
    const href = $(el).attr('href') || '';
    if (!href || href.startsWith('#') || /^(mailto|javascript|tel):/i.test(href)) return;
    let abs;
    try { abs = new URL(href, base + '/').href; } catch (_) { return; }
    // rutas de ficha típicas del ecosistema latino (v9: + hentai y /media/,
    // el patrón de los sitios hentai tipo hentaila.com)
    // v9.1: + video[\d-]* — las páginas de resultados de los tubos de vídeo
    // +18 enlazan /video12345/ (xvideos) o /video-12345/ (xnxx): son fichas de
    // VÍDEO, el juez anti-confusión decide si son del título buscado.
    // v9.3: + latino (patrón de AnimeLatinoHD y familia: /latino/<slug>) y
    // directorio (buscadores tipo TioAnime: /directorio/<slug>)
    if (!/\/(serie|series|anime|dorama|drama|pelicula|peliculas|peli|movie|movies|ver|tv|subspa[ñn]ol|novela|hentai|media|video[\d-]*|latino|directorio)\//i.test(abs)) return;
    if (seen.has(abs)) return;
    seen.add(abs);
    out.push({ url: abs, text: decodeEntities($(el).text()).trim().slice(0, 120), title: $(el).attr('title') || '' });
  });
  return out;
}

/** iframes con absolutización + etiqueta (v9: el title del iframe viaja para
 *  que el filtro anti-anuncios vea «Ads 300x250» y lo descarte) */
function findIframes($, base) {
  const out = [];
  const seen = new Set();
  $('iframe[src]').each((_, el) => {
    const src = $(el).attr('src') || '';
    let abs;
    try { abs = new URL(src, base).href; } catch (_) { return; }
    if (seen.has(abs)) return;
    seen.add(abs);
    out.push({ url: abs, label: decodeEntities($(el).attr('title') || '') });
  });
  return out.slice(0, 10);
}

/** players de pelisplus-likes: <span lid="N" url="..."> o botones con data-url */
function findPlayers($, base) {
  const out = [];
  $('span[lid][url], a[lid][url], button[url], [data-video-url], [data-litesrc]').each((_, el) => {
    const u = $(el).attr('url') || $(el).attr('data-video-url') || $(el).attr('data-litesrc') || '';
    if (!u) return;
    const label = decodeEntities($(el).text()).trim() || $(el).attr('title') || '';
    const langs = decodeEntities($(el).attr('langs') || '') + ' ' + label.toLowerCase();
    let abs;
    try { abs = new URL(u, base).href; } catch (_) { return; }
    out.push({ url: abs, label, langs: langs.trim() });
  });
  return out;
}

/** iframes + players juntos (orden: players primero) */
function findAllCandidates($, base) {
  return [...findPlayers($, base).map((p) => ({ ...p, kind: 'player' })),
    ...findIframes($, base).map((i) => ({ url: i.url, label: i.label, langs: '', kind: 'iframe' }))];
}

/** v9.3 (patrón ANIMAX): arrays JS de players estilo TioAnime —
 *  var videos = [["Mega","https://..."],["Mp4upload","https://..."]];
 *  El botón del player no es <a> ni <iframe>: vive en una variable JS que
 *  el sitio recorre al hacer click. Se extraen como candidatos player. */
function findJsVideoArrays(html) {
  const out = [];
  for (const m of String(html || '').matchAll(/(?:var|const|let)\s+videos?\s*=\s*(\[\s*\[[\s\S]*?\]\s*\])\s*;/g)) {
    try {
      const arr = JSON.parse(m[1].replace(/'/g, '"').replace(/,\s*\]/g, ']'));
      for (const it of arr) {
        if (Array.isArray(it) && typeof it[1] === 'string' && /^https?:\/\//.test(it[1])) {
          out.push({ url: it[1], label: String(it[0] || ''), langs: String(it[0] || '').toLowerCase(), kind: 'player' });
        }
      }
    } catch (_) { /* silencioso: era otro array */ }
  }
  return out;
}

/** medios incrustados en el HTML completo (scripts incluidos) */
function findEmbeddedMedia(html) {
  const found = new Map(); // url → formato
  const text = unescapeJS(html);

  const add = (u, fmt) => {
    const s = String(u);
    if (!/^https?:\/\//i.test(s)) return;
    if (!found.has(s)) found.set(s, fmt);
  };

  // a) URLs directas con extensión de manifiesto/medio
  for (const m of text.matchAll(/https?:\/\/[^\s"'<>\\)]+?\.(m3u8|mpd|mp4|mkv|webm|m4v)(?:\?[^\s"'<>\\)]*)?/gi)) {
    const ext = m[1].toLowerCase();
    add(m[0], ext === 'm3u8' ? 'hls' : ext === 'mpd' ? 'dash' : 'mp4');
  }
  // b) jwplayer / plyr / videojs: sources [{file:...}] o file:"..."
  for (const m of text.matchAll(/(?:file|src|source|url)\s*:\s*["']([^"']+\.(?:m3u8|mpd|mp4)[^"']*)["']/gi)) {
    const low = m[1].toLowerCase();
    add(m[1], low.includes('.m3u8') ? 'hls' : low.includes('.mpd') ? 'dash' : 'mp4');
  }
  // c) base64 ofuscado dentro de atob(...)
  for (const m of text.matchAll(/(?:atob|fromCharCode|base64Decode)\(\s*["']([A-Za-z0-9+/=]{40,})["']/g)) {
    try {
      const dec = Buffer.from(m[1], 'base64').toString('utf8');
      for (const mm of dec.matchAll(/https?:\/\/[^\s"'<>]+?\.(?:m3u8|mpd|mp4)[^\s"'<>]*/gi)) {
        const low = mm[0].toLowerCase();
        add(mm[0], low.includes('.m3u8') ? 'hls' : low.includes('.mpd') ? 'dash' : 'mp4');
      }
    } catch (_) { /* base64 inválido */ }
  }
  // d) packer eval(p,a,c,k,e,d) — el cuerpo se decodifica por aparte (connectors)
  return [...found.entries()].slice(0, 20).map(([url, formato]) => ({ url, formato }));
}

/** JSON-LD como objetos (cheerio sobre <script type="application/ld+json">) */
function jsonld($) {
  const out = [];
  $('script[type="application/ld+json"]').each((_, el) => {
    const raw = $(el).contents().text();
    try {
      const j = JSON.parse(raw);
      out.push(...(Array.isArray(j) ? j : [j]));
    } catch (_) { /* JSON-LD roto: ignorar */ }
  });
  return out;
}

/** OpenGraph como mapa */
function opengraph($) {
  const out = {};
  $('meta[property^="og:"], meta[name^="og:"]').each((_, el) => {
    const k = $(el).attr('property') || $(el).attr('name');
    const v = $(el).attr('content');
    if (k && v && !out[k]) out[k] = decodeEntities(v);
  });
  return out;
}

/** idioma de la página con evidencia y confianza */
function detectIdioma({ $, html, url, jsonldItems }) {
  const evid = [];
  let idioma = null, confianza = 'sin_confirmar';
  const h = String(html || '');
  const u = String(url || '');

  const titleText = findText($, 'title').toLowerCase();
  const urlLow = u.toLowerCase();
  const bodySnippet = h.slice(0, 80000).toLowerCase();

  const has = (re, where) => {
    if (re.test(where)) { evid.push(where === urlLow ? 'url' : 'pagina'); return true; }
    return false;
  };

  if (has(/latino|doblado|dublado/, titleText + ' ' + bodySnippet + ' ' + urlLow) || has(/latino|dublado/, urlLow)) {
    idioma = /latino|dublado/.test(titleText + urlLow) ? 'latino' : 'dublado';
    if (/latino|dublado/.test(urlLow)) { confianza = 'confirmado'; evid.push('url:latino'); }
    else { confianza = 'probable'; evid.push('titulo'); }
  } else if (/castellano|espanol|español/.test(titleText + ' ' + bodySnippet)) {
    idioma = 'castellano'; confianza = 'probable'; evid.push('pagina:castellano');
  } else if (/subtitulo|subtitulado|\bsub\b/.test(titleText)) {
    idioma = 'sub'; confianza = 'probable'; evid.push('titulo:sub');
  }

  const lang = $('html').attr('lang') || '';
  if (!idioma && lang) { idioma = lang.startsWith('es') ? 'es' : lang; confianza = 'probable'; evid.push('html-lang:' + lang); }

  for (const j of jsonldItems || []) {
    const blob = JSON.stringify(j);
    if (/latino/i.test(blob)) { idioma = 'latino'; confianza = 'confirmado'; evid.push('jsonld:latino'); break; }
  }
  return { idioma, confianza_idioma: confianza, evidencia: evid };
}

module.exports = { load, findText, findContentLinks, findIframes, findPlayers, findAllCandidates, findJsVideoArrays, findEmbeddedMedia, jsonld, opengraph, detectIdioma, unescapeJS, decodeEntities };
