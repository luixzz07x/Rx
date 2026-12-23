/**
 * connectors/hosts/vidfast.js — vidfast/supernova (usado por pelisplus v3).
 * La página del embed trae un script con el manifiesto en una variable
 * (a veces rot13/base64). Referer del embed exigido por el CDN.
 */
const { fetchUrl } = require('../../lib/fetcher');
const { validateMedia } = require('../../lib/validate');
const { unescapeJS } = require('../../lib/parse');
const { unpackDean, jwSources } = require('../../lib/packer');

const name = 'vidfast';
const match = (host) => /vidfast|supernova|vertex-link|magnetfd/i.test(host);

async function resolve(embedUrl) {
  const t0 = Date.now();
  const host = new URL(embedUrl).hostname;
  const page = await fetchUrl(embedUrl, { timeoutMs: 12000 });
  if (!page.ok || !page.body) return { ok: false, error: 'embed_no_accesible', ms: Date.now() - t0 };
  const raw = page.body.toString('utf8');
  const html = unescapeJS(raw);

  const urls = [];
  // a) manifiesto directo en variables del player
  for (const m of html.matchAll(/["'](https?:\/\/[^"'\s<>]+\.m3u8[^"'\s<>]*)["']/gi)) urls.push(m[1]);
  // b) packer
  const unpacked = unpackDean(html);
  if (unpacked) urls.push(...jwSources(unpacked));
  // c) base64 grande con el manifiesto dentro
  if (!urls.length) {
    for (const m of raw.matchAll(/["']([A-Za-z0-9+/=]{120,})["']/g)) {
      try {
        const dec = Buffer.from(m[1], 'base64').toString('utf8');
        const mm = dec.match(/https?:\/\/[^\s"'<>]+\.m3u8[^\s"'<>]*/i);
        if (mm) urls.push(mm[0]);
      } catch (_) { }
    }
  }
  for (const u of [...new Set(urls)].slice(0, 4)) {
    const v = await validateMedia(u, 'vidfast', { Referer: `https://${host}/` });
    if (v.estado === 'disponible') return { ok: true, master: u, validacion: v, headers: { Referer: `https://${host}/` }, ms: Date.now() - t0 };
  }
  return { ok: false, error: 'requiere_webview', ms: Date.now() - t0 };
}

module.exports = { name, match, resolve };
