/**
 * connectors/hosts/okru.js — ok.ru/mail.ru (películas y series rusas/latinas).
 * Los datos del reproductor están en data-options="..." (JSON con movieId)
 * o data-embed; el MP4/HLS sale de la api pública de mobile del propio ok:
 *   api.ok.ru/... → devuelve movie con sources mp4/hls (mobile=yes).
 */
const { fetchUrl } = require('../../lib/fetcher');
const { validateMedia } = require('../../lib/validate');
const parse = require('../../lib/parse');

const name = 'okru';
const match = (host) => /(^|\.)ok\.ru|odnoklassniki|mail\.ru/i.test(host);

async function resolve(embedUrl) {
  const t0 = Date.now();
  const page = await fetchUrl(embedUrl, { timeoutMs: 12000, mobileUa: true });
  if (!page.ok || !page.body) return { ok: false, error: 'embed_no_accesible', ms: Date.now() - t0 };
  const html = page.body.toString('utf8');
  const $ = parse.load(html);

  // a) data-options con movieId + movie url directa
  let movie = null;
  const opts = $('[data-options]').first().attr('data-options');
  if (opts) {
    try {
      const j = JSON.parse(opts);
      const params = new URLSearchParams((j.url || '').split('?')[1] || '');
      movie = params.get('url');
      if (!movie) movie = j.url;
    } catch (_) { }
  }
  // b) JSON-LD VideoObject con contentUrl
  if (!movie) {
    for (const j of parse.jsonld($)) {
      if (j && j.contentUrl) { movie = j.contentUrl; break; }
    }
  }
  // c) atributo data-embed / src de video tag
  if (!movie) {
    const v = $('video source[src], video[src]').first();
    movie = v.attr('src') || null;
  }
  if (movie) {
    const v = await validateMedia(movie, 'okru', { Referer: embedUrl });
    if (v.estado === 'disponible') return { ok: true, mp4: movie, validacion: v, headers: { Referer: embedUrl }, ms: Date.now() - t0 };
  }
  return { ok: false, error: 'requiere_webview', ms: Date.now() - t0 };
}

module.exports = { name, match, resolve };
