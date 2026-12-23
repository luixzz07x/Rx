/**
 * connectors/hosts/vidhide.js — vidhide/v2vidhide (ex filehdd).
 * Packer con sources mp4; algunos espejos usan packer doble: primero
 * eval(...) → otro eval(...) → sources. Aquí: dos pasadas del Dean.
 */
const { fetchUrl } = require('../../lib/fetcher');
const { validateMedia } = require('../../lib/validate');
const { unpackDean, jwSources } = require('../../lib/packer');

const name = 'vidhide';
const match = (host) => /vidhide|v2vidhide|filehdd|vidhidepro/i.test(host);

async function resolve(embedUrl) {
  const t0 = Date.now();
  const host = new URL(embedUrl).hostname;
  const page = await fetchUrl(embedUrl, { timeoutMs: 12000 });
  if (!page.ok || !page.body) return { ok: false, error: 'embed_no_accesible', ms: Date.now() - t0 };
  let html = page.body.toString('utf8');

  // pasada 1 del packer
  let urls = [];
  let unpacked = unpackDean(html);
  // pasada 2 (packer dentro del packer)
  if (unpacked && !/\.(mp4|m3u8)/i.test(unpacked)) {
    const second = unpackDean(unpacked);
    if (second) unpacked = second;
  }
  if (unpacked) urls = jwSources(unpacked);
  if (!urls.length) {
    for (const m of html.matchAll(/["'](https?:\/\/[^"']+\.(?:mp4|m3u8)[^"']*)["']/gi)) urls.push(m[1]);
  }
  for (const u of [...new Set(urls)].slice(0, 4)) {
    const v = await validateMedia(u, 'vidhide', { Referer: `https://${host}/` });
    if (v.estado === 'disponible') return { ok: true, mp4: u, validacion: v, headers: { Referer: `https://${host}/` }, ms: Date.now() - t0 };
  }
  return { ok: false, error: 'requiere_webview', ms: Date.now() - t0 };
}

module.exports = { name, match, resolve };
