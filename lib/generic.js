/**
 * lib/generic.js — Capa 2: extractor genérico (v3.0 sobre cheerio).
 * Para páginas sin receta o con receta rota:
 *  - JSON-LD y OpenGraph estructurados (cheerio, no regex)
 *  - medios .m3u8/.mpd/.mp4 en HTML y scripts (base64 y JSON incrustados)
 *  - iframes hasta su reproductor (capa 4 por host, profundidad limitada)
 *  - idioma con evidencia y confianza; pistas del manifiesto HLS
 * No inventa: si no encuentra nada, devuelve listas vacías con motivos.
 */
const { fetchUrl } = require('./fetcher');
const { validateMedia } = require('./validate');
const parse = require('./parse');

/** pistas de audio reales de un manifiesto HLS (NAME/LANGUAGE de EXT-X-MEDIA) */
function idiomaDeManifiesto(manifiestoText) {
  const t = String(manifiestoText || '');
  const out = [];
  for (const m of t.matchAll(/#EXT-X-MEDIA:[^\n]*TYPE=(?:AUDIO|SUBTITLES)[^\n]*/gi)) {
    const ln = m[0];
    const name = (ln.match(/NAME="([^"]+)"/) || [])[1] || '';
    const lang = (ln.match(/LANGUAGE="([^"]+)"/) || [])[1] || '';
    const isLatino = /latino|latin/i.test(name) || /^es(?:-419|-MX|-AR|-CO|-CL)?$/i.test(lang);
    if (isLatino) out.push({ idioma: 'latino', pista: name || lang, confianza: 'confirmado' });
    else if (lang) out.push({ idioma: lang, pista: name || lang, confianza: 'probable' });
  }
  return out;
}

/** extracción local (la página ya está descargada) — usada por analyze y engine */
function extractFromHtml(html, baseUrl) {
  const $ = parse.load(html);
  const jl = parse.jsonld($);
  return {
    $,
    media: parse.findEmbeddedMedia(html),
    iframes: parse.findIframes($, baseUrl),
    players: parse.findPlayers($, baseUrl),
    links: parse.findContentLinks($, baseUrl),
    og: parse.opengraph($),
    jsonld: jl,
    idioma: parse.detectIdioma({ $, html, url: baseUrl, jsonldItems: jl }),
  };
}

/**
 * Analiza una URL completa con la capa genérica: descarga, extrae candidatos,
 * valida medios y resuelve iframes vía el dispatcher (capa 4).
 */
async function analyzePage(url, { dispatcher, maxDepth = 2, timeoutMs = 12000, idiomaPedido } = {}) {
  const r = await fetchUrl(url, { timeoutMs });
  if (!r.ok || !r.body) {
    return { ok: false, estado: 'no_accesible', status: r.status, ms: r.ms, media: [], embeds: [], idioma: { idioma: null, confianza_idioma: 'sin_confirmar', evidencia: [] }, pasos: [{ paso: 'descarga', ok: false, status: r.status }] };
  }
  const html = r.body.toString('utf8');
  const base = r.finalUrl || url;
  const ex = extractFromHtml(html, base);
  const out = { ok: true, estado: 'analizada', url: base, ms: r.ms, media: [], embeds: [], idioma: ex.idioma, og: ex.og, jsonld: ex.jsonld, pasos: [] };

  // 1) medios directos incrustados → validar (máx 6)
  for (const cand of ex.media.slice(0, 6)) {
    const v = await validateMedia(cand.url);
    if (v.estado === 'disponible') {
      let idioma = ex.idioma.idioma, confianza = ex.idioma.confianza_idioma;
      if (v.formato === 'hls' && v.bodyText) {
        const pistas = idiomaDeManifiesto(v.bodyText);
        if (pistas.length && pistas[0].confianza === 'confirmado') { idioma = pistas[0].idioma; confianza = 'confirmado'; }
      }
      out.media.push({
        kind: v.formato === 'mp4' ? 'media_directo' : 'manifiesto', url: cand.url, formato: v.formato,
        estado: 'disponible', evidencia: v.evidencia, idioma, confianza_idioma: confianza,
      });
    } else {
      out.pasos.push({ paso: 'validar_media', url: cand.url, ok: false, estado: v.estado });
    }
  }

  // 2) iframes → dispatcher por host (profundidad limitada)
  //    v9: sin iframes de redes publicitarias (title «Ads 300x250», adtng…)
  for (const fr of ex.iframes) {
    if (maxDepth <= 0) break;
    const frUrl = typeof fr === 'string' ? fr : fr.url;
    const frLabel = typeof fr === 'string' ? '' : (fr.label || '');
    if (require('./discovery').esAnuncio(frUrl, frLabel)) continue;
    let host = '';
    try { host = new URL(frUrl).hostname; } catch (_) { continue; }
    if (dispatcher) {
      const res = await dispatcher.resolve(host, frUrl);
      if (res && res.ok) {
        out.embeds.push({
          kind: res.formato === 'mp4' ? 'media_directo' : 'manifiesto', url: res.url, host,
          formato: res.formato, estado: 'disponible', headers: res.headers || {},
          idioma: idiomaPedido || null, confianza_idioma: idiomaPedido ? 'sin_confirmar' : 'sin_confirmar',
          evidencia: res.validacion, via: res.via,
        });
      } else {
        out.pasos.push({ paso: 'iframe', host, url: frUrl, ok: false, motivo: res ? res.motivo : 'sin_extractor' });
      }
    } else {
      out.embeds.push({ kind: 'embed', url: frUrl, host, estado: 'solo_web', idioma: idiomaPedido || null, confianza_idioma: 'sin_confirmar' });
    }
  }
  return out;
}

module.exports = { extractFromHtml, analyzePage, idiomaDeManifiesto };
