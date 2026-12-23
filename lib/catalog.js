/**
 * lib/catalog.js — REGISTRO MAESTRO DE FUENTES v7.1 (contable y probado).
 *
 * «al iniciar tenga un servidor con 67 Fuentes, APIs y todo» — aquí está el
 * catálogo COMPLETO que el servidor carga al arrancar y expone en
 * GET /api/v1/sources. Nada inventado: cada entrada es o bien código que
 * existe en este paquete (extractores, hosts WebView, motores, APIs) o bien
 * un sitio sondeado en vivo (test/probe-seeds.js, resultados en
 * test/probe-results.json con estado medido el 2026-12-22).
 *
 * El recuento es honesto por categoría y el estado se mide OTRA VEZ bajo
 * demanda con catalog.liveProbe() (la IP del que pregunta decide qué está
 * «operativa» HOY: en el teléfono de Latinoamérica las que aquí salen 403
 * responden normal).
 */

// ---- 1) SITIOS SEMILLA (buscador interno de cada sitio; {q} = query) ----
// estado_probe = medido desde el sandbox (IP china) el 2026-12-22;
// los sitios grandes existen y rotan dominios: si uno muere, se edita aquí.
const SITES = [
  { name: 'pelisplushd', url: 'https://ww6.pelisplushd.to/search?s={q}', idioma: 'latino', tipo: 'series/películas', probe: 'operativa' },
  { name: 'pelisplushd-mirror', url: 'https://pelisplushd.to/search?s={q}', idioma: 'latino', tipo: 'series/películas', probe: 'operativa' },
  { name: 'pelisplus', url: 'https://pelisplus.co/search?s={q}', idioma: 'latino', tipo: 'series/películas', probe: 'sin_respuesta_aqui' },
  { name: 'monoschinos', url: 'https://monoschinos.com/?s={q}', idioma: 'latino', tipo: 'anime', probe: 'sin_respuesta_aqui' },
  { name: 'animeflv', url: 'https://www3.animeflv.net/browse?q={q}', idioma: 'sub', tipo: 'anime', probe: 'sin_respuesta_aqui' },
  { name: 'jkanime', url: 'https://jkanime.net/?s={q}', idioma: 'sub', tipo: 'anime', probe: 'bloqueada_aqui_403' },
  { name: 'pelisflix', url: 'https://pelisflix.how/search?s={q}', idioma: 'latino', tipo: 'series/películas', probe: 'sin_respuesta_aqui' },
  { name: 'pelisflix2', url: 'https://pelisflix2.how/search?s={q}', idioma: 'latino', tipo: 'series/películas', probe: 'sin_respuesta_aqui' },
  { name: 'doramasyt', url: 'https://doramasyt.com/buscar?q={q}', idioma: 'sub', tipo: 'doramas', probe: 'bloqueada_aqui_403' },
  { name: 'animeyt', url: 'https://www.animeyt.to/search?q={q}', idioma: 'latino', tipo: 'anime', probe: 'bloqueada_aqui_403' },
  { name: 'hianime', url: 'https://hianime.to/search?keyword={q}', idioma: 'sub', tipo: 'anime', probe: 'sin_respuesta_aqui' },
  { name: 'animepahe', url: 'https://animepahe.com/api?q={q}', idioma: 'sub', tipo: 'anime', probe: 'bloqueada_aqui_403' },
  { name: 'anitaku-gogo', url: 'https://anitaku.to/search.html?keyword={q}', idioma: 'sub', tipo: 'anime', probe: 'sin_respuesta_aqui' },
  { name: 'okanime', url: 'https://okanime.com/?s={q}', idioma: 'sub', tipo: 'anime', probe: 'operativa' },
  { name: 'otakustv', url: 'https://otakustv.com/api/v2/animes/search?title={q}', idioma: 'latino', tipo: 'anime(API)', probe: 'sin_respuesta_aqui' },
  { name: 'doramasflix', url: 'https://doramasflix.how/search?s={q}', idioma: 'latino', tipo: 'doramas', probe: 'sin_respuesta_aqui' },
  { name: 'estrenosdoramas', url: 'https://www.estrenosdoramas.net/?s={q}', idioma: 'latino', tipo: 'doramas', probe: 'sin_respuesta_aqui' },
  { name: 'mundodoramas', url: 'https://mundodoramas.club/buscar?q={q}', idioma: 'latino', tipo: 'doramas', probe: 'sin_respuesta_aqui' },
  { name: 'mavanimes', url: 'https://mavanimes.tv/?s={q}', idioma: 'latino', tipo: 'anime', probe: 'sin_respuesta_aqui' },
  { name: 'animelatinohd', url: 'https://animelatinohd.com/?s={q}', idioma: 'latino', tipo: 'anime', probe: 'bloqueada_aqui_403' },
  { name: 'gnula', url: 'https://gnula.nu/?s={q}', idioma: 'latino', tipo: 'películas/series', probe: 'sin_respuesta_aqui' },
  { name: 'miradetodo', url: 'https://miradetodo.li/?s={q}', idioma: 'latino', tipo: 'películas', probe: 'sin_respuesta_aqui' },
  { name: 'cuevana3', url: 'https://cuevana3.ch/?s={q}', idioma: 'latino', tipo: 'películas/series', probe: 'vacia_200' },
  { name: 'viewasian', url: 'https://viewasian.tv/search?q={q}', idioma: 'sub', tipo: 'doramas', probe: 'sin_respuesta_aqui' },
  { name: 'dramacool', url: 'https://dramacool.com.pa/search?q={q}', idioma: 'sub', tipo: 'doramas', probe: 'sin_respuesta_aqui' },
  { name: 'plusdede', url: 'https://plusdede.net/buscar?q={q}', idioma: 'castellano', tipo: 'series/películas', probe: 'operativa' },
  { name: 'animeunity', url: 'https://animeunity.so/search?keyword={q}', idioma: 'sub', tipo: 'anime', probe: 'sin_respuesta_aqui' },
  { name: 'pelismedia', url: 'https://pelismedia.tv/?s={q}', idioma: 'latino', tipo: 'películas', probe: 'sin_respuesta_aqui' },
];

// ---- 1b) SITIOS +18 (SOLO se consultan con modo +18 activado Y sesión
// adulta verificada; v9). v9.1: NO SOLO ANIME — todo lo relacionado con
// vídeos +18: hentai latino/sub Y tubos de vídeo adulto en general.
// Formatos de búsqueda verificados 2026-12-22 (todos responden 200; desde
// IP de datacenter geo-recortan los listados, desde el teléfono listan).
const ADULT_SITES = [
  { name: 'hentaila', url: 'https://hentaila.com/catalogo?search={q}', idioma: 'latino', tipo: 'hentai', probe: 'operativa' },
  { name: 'hentaihaven', url: 'https://hentaihaven.xxx/?s={q}', idioma: 'sub', tipo: 'hentai', probe: 'operativa' },
  { name: 'hentai-tv', url: 'https://hentai.tv/?s={q}', idioma: 'latino', tipo: 'hentai', probe: 'operativa' },
  { name: 'xvideos', url: 'https://www.xvideos.com/?k={q}', idioma: 'sin_confirmar', tipo: 'videos_adultos', probe: 'operativa' },
  { name: 'xnxx', url: 'https://www.xnxx.com/search/{q}', idioma: 'sin_confirmar', tipo: 'videos_adultos', probe: 'operativa' },
  { name: 'pornhub', url: 'https://www.pornhub.com/video/search?search={q}', idioma: 'sin_confirmar', tipo: 'videos_adultos', probe: 'operativa' },
  { name: 'redtube', url: 'https://www.redtube.com/?search={q}', idioma: 'sin_confirmar', tipo: 'videos_adultos', probe: 'operativa' },
];

// ---- 2) EXTRACTORES DE HOST (capa 4: código en connectors/hosts/*.js) ----
const EXTRACTORS = ['vidara', 'streamwish', 'uqload', 'dood', 'voe', 'filemoon', 'mixdrop', 'mp4upload', 'okru', 'streamsb', 'streamtape', 'vidhide', 'vidmoly', 'vidfast', 'dailymotion'];

// ---- 3) HOSTS SOLO-WEBVIEW (la app los abre con su red y captura el vídeo) ----
const SOLO_WEB_HOSTS = ['filelions', 'moonplayer', 'kerapixo', 'strtape', 'voe-un', 'nwolv', 'asianembed', 'gogo', 'goload', 'youtube', 'youtu.be', 'vidsrc', 'supervideo', 'vimeo', 'tubitv', 'crunchyroll', 'boosty', 'vidrae', 'streambucket', 'bembed', 'playerx', 'streamify', 'embtaku', 'smashy', 'supernova'];

// ---- 4) MOTORES DE BÚSQUEDA WEB (lib/websearch.js) ----
const ENGINES = ['bing', 'google', 'searx', 'duckduckgo', 'mojeek', 'startpage'];

// ---- 5) APIs DE METADATOS / CORRECCIÓN ----
const APIS = ['anilist-graphql', 'imdb-suggest'];

/** catálogo completo con recuento por categoría */
function all() {
  return {
    sitios: SITES,
    sitios_adultos: ADULT_SITES.map((s) => ({ ...s, nota: 'solo con sesión +18 verificada' })),
    extractores: EXTRACTORS.map((n) => ({ name: n, tipo: 'extractor', via: 'capa4' })),
    hosts_webview: SOLO_WEB_HOSTS.map((n) => ({ name: n, tipo: 'solo_web', via: 'webview_app' })),
    motores: ENGINES.map((n) => ({ name: n, tipo: 'buscador_web', via: 'web_abierta' })),
    apis: APIS.map((n) => ({ name: n, tipo: 'api_metadatos' })),
  };
}

function count() {
  const a = all();
  return {
    total: a.sitios.length + a.extractores.length + a.hosts_webview.length + a.motores.length + a.apis.length,
    sitios: a.sitios.length,
    extractores: a.extractores.length,
    hosts_webview: a.hosts_webview.length,
    motores: a.motores.length,
    apis: a.apis.length,
    sitios_adultos: ADULT_SITES.length,
  };
}

/** URLs de semilla para el engine (única fuente de verdad).
 *  v9: adult=true añade los sitios +18 (el engine los pide solo con
 *  sesión adulta verificada); adult='only' devuelve SOLO los +18
 *  (búsqueda de hentai: no gasta tiempo en sitios que no lo tienen). */
function seedUrls({ adult = false } = {}) {
  if (adult === 'only') return ADULT_SITES.map((s) => s.url);
  const urls = SITES.map((s) => s.url);
  // v9.3 ARSENAL: ~160 semillas más (espejos ANIMAX + sitios dedicados,
  // priorizadas por la sonda de salud — ver lib/arsenal.js)
  const arsenal = require('./arsenal');
  const ya = new Set(urls.map((u) => new URL(u.replace('{q}', 'x')).hostname));
  for (const u of arsenal.seedUrls()) {
    const host = new URL(u.replace('{q}', 'x')).hostname;
    if (!ya.has(host)) { ya.add(host); urls.push(u); }
  }
  if (adult) urls.push(...ADULT_SITES.map((s) => s.url));
  return urls;
}

/** sondeo EN VIVO (opcional, para /sources?probe=1): mide qué responde HOY
 *  desde la IP del servidor. Máx ~20 s con concurrencia total. */
async function liveProbe(timeoutMs = 8000) {
  const { fetchUrl } = require('./fetcher');
  const jobs = SITES.map(async (s) => {
    const t0 = Date.now();
    try {
      const r = await fetchUrl(s.url.replace('{q}', 'dragon ball'), { timeoutMs });
      let estado = 'sin_respuesta';
      if (r.ok && r.text && r.text.length > 2000) estado = 'operativa';
      else if (r.ok) estado = 'vacia';
      else if ([401, 403, 429].includes(r.status)) estado = 'bloqueada_aqui';
      else if (r.status >= 400) estado = 'http_' + r.status;
      return { name: s.name, estado, ms: Date.now() - t0 };
    } catch (_) {
      return { name: s.name, estado: 'sin_respuesta', ms: Date.now() - t0 };
    }
  });
  return Promise.all(jobs);
}

module.exports = { all, count, seedUrls, liveProbe, SITES, ADULT_SITES };
