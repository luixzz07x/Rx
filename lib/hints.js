/**
 * lib/hints.js — TABLA DE HINTS Referer/UA POR HOST (v5.0).
 *
 * La app transmite el vídeo ELLA MISMA con su LocalProxy interno, pero muchos
 * CDNs exigen Referer/Origin/User-Agent correctos o responden 403. El
 * servidor conoce esos requisitos (los extractores los usan cada día) y se
 * los entrega a la app en cada fuente: la app solo copia/pega, sin adivinar.
 *
 * Estructura de cada hint: { referer, origin, userAgent, cookies? }
 * El LocalProxy de la app inyecta estos headers en TODAS las peticiones al
 * host del vídeo (manifiesto, segmentos, ranges de MP4).
 */
const UA_MOBILE = 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.6261.64 Mobile Safari/537.36';
const UA_DESKTOP = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36';

/**
 * Patrones por CDN (host del VÍDEO, no del embed). Mismo conocimiento que
 * usan los extractores de connectors/hosts/*. Matching por substring: los
 * CDNs rotan subdominios (hlsstreamwish.site, s1.hgplaycdn.com, ...).
 */
const TABLE = [
  { match: /streamwish/i,        referer: 'https://streamwish.to/' },
  { match: /hgplaycdn/i,         referer: 'https://streamwish.to/' },
  { match: /awish/i,             referer: 'https://streamwish.to/' },
  { match: /filemoon/i,          referer: 'https://filemoon.sx/' },
  { match: /moonplayer/i,        referer: 'https://filemoon.sx/' },
  { match: /kerapixo/i,          referer: 'https://filemoon.sx/' },
  { match: /mp4upload/i,         referer: 'https://mp4upload.com/' },
  { match: /vidmoly/i,           referer: 'https://vidmoly.to/' },
  { match: /vidhide/i,           referer: 'https://vidhide.to/' },
  { match: /dood|d000d|dsplay/i, referer: 'https://dood.to/' },
  { match: /mixdrop|mxcatalog/i, referer: 'https://mixdrop.to/' },
  { match: /streamtape|strtape/i, referer: 'https://streamtape.com/' },
  { match: /streamsb|sbplay|sbspeed|vide0s/i, referer: 'https://streamsb.com/' },
  { match: /uqload/i,            referer: 'https://uqload.vc/' },
  { match: /ok\.ru|odnoklassniki/i, referer: 'https://ok.ru/' },
  { match: /dailymotion|geoip/i, referer: 'https://www.dailymotion.com/' },
  { match: /vidfast|woof/i,     referer: 'https://vidfast.pro/' },
  { match: /voe|nwolv|voe-un/i,  referer: '', userAgent: UA_DESKTOP },   // voe: sin referer, UA desktop
  { match: /goload/i,           referer: 'https://goload.io/' },
  { match: /embtaku/i,           referer: 'https://embtaku.pro/' },
];

/** hint para una URL de vídeo; siempre devuelve objeto completo */
function forUrl(url, extraHeaders = {}) {
  let host = '';
  try { host = new URL(String(url)).hostname; } catch (_) { return baseHint(extraHeaders); }
  const t = TABLE.find((e) => e.match.test(host));
  const hint = {
    referer: t && t.referer !== undefined ? t.referer : '',
    origin: t && t.referer ? originOf(t.referer) : '',
    userAgent: t && t.userAgent ? t.userAgent : UA_MOBILE,
    cookies: '',
  };
  // merge con headers extra que trae la fuente del extractor (Cookie etc.)
  for (const [k, v] of Object.entries(extraHeaders || {})) {
    const lk = String(k).toLowerCase();
    if (lk === 'referer') hint.referer = String(v);
    else if (lk === 'origin') hint.origin = String(v);
    else if (lk === 'user-agent') hint.userAgent = String(v);
    else if (lk === 'cookie') hint.cookies = String(v);
  }
  return hint;
}

function baseHint(extraHeaders = {}) {
  const h = { referer: '', origin: '', userAgent: UA_MOBILE, cookies: '' };
  for (const [k, v] of Object.entries(extraHeaders || {})) {
    const lk = String(k).toLowerCase();
    if (lk === 'referer') h.referer = String(v);
    else if (lk === 'origin') h.origin = String(v);
    else if (lk === 'user-agent') h.userAgent = String(v);
    else if (lk === 'cookie') h.cookies = String(v);
  }
  return h;
}

const originOf = (u) => { try { return new URL(u).origin; } catch (_) { return ''; } };

/** tabla completa para diagnóstico (/api/v1/sources/hints) */
function all() {
  return TABLE.map((e) => {
    const host = e.match.source.replace(/[^a-z0-9.\\]|\\(\.)/gi, '');
    return { patron: e.match.source, referer: e.referer, userAgent: e.userAgent || UA_MOBILE };
  });
}

module.exports = { forUrl, all, UA_MOBILE, UA_DESKTOP };
