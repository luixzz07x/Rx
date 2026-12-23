/**
 * connectors/hosts/vidmoly.js — vidmoly/molystream (frente HLS de pelisplus).
 * Packer con sources {file:"...m3u8"}; referer del embed.
 */
const { fetchUrl } = require('../../lib/fetcher');
const { validateMedia } = require('../../lib/validate');
const { unpackDean, jwSources } = require('../../lib/packer');

const name = 'vidmoly';
const match = (host) => /vidmoly|molystream/i.test(host);

async function resolve(embedUrl) {
  const t0 = Date.now();
  const host = new URL(embedUrl).hostname;
  const page = await fetchUrl(embedUrl, { timeoutMs: 12000 });
  if (!page.ok || !page.body) return { ok: false, error: 'embed_no_accesible', ms: Date.now() - t0 };
  const html = page.body.toString('utf8');

  let urls = [];
  const unpacked = unpackDean(html);
  if (unpacked) urls = jwSources(unpacked);
  if (!urls.length) {
    for (const m of html.matchAll(/["'](https?:\/\/[^"']+\.m3u8[^"']*)["']/gi)) urls.push(m[1]);
  }
  for (const u of [...new Set(urls)].slice(0, 3)) {
    const v = await validateMedia(u, 'vidmoly', { Referer: `https://${host}/` });
    if (v.estado === 'disponible') return { ok: true, master: u, validacion: v, headers: { Referer: `https://${host}/` }, ms: Date.now() - t0 };
  }
  return { ok: false, error: 'requiere_webview', ms: Date.now() - t0 };
}

module.exports = { name, match, resolve };
