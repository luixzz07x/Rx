/**
 * connectors/hosts/mp4upload.js — embeds mp4upload (anime latino clásico).
 * Página del embed con player_config / eval jwpacker; el vídeo MP4 llega en
 * sources con "file":"https://www\d.mp4upload.com:443/d/...". Referer exigido.
 */
const { fetchUrl } = require('../../lib/fetcher');
const { validateMedia } = require('../../lib/validate');
const { unpackDean, jwSources } = require('../../lib/packer');

const name = 'mp4upload';
const match = (host) => /mp4upload/i.test(host);

async function resolve(embedUrl) {
  const t0 = Date.now();
  const page = await fetchUrl(embedUrl, { headers: { Referer: 'https://mp4upload.com/' }, timeoutMs: 12000 });
  if (!page.ok || !page.body) return { ok: false, error: 'embed_no_accesible', ms: Date.now() - t0 };
  const html = page.body.toString('utf8');

  // a) player_config directo en el HTML
  let urls = [];
  for (const m of html.matchAll(/["'](https?:\/\/[^"']*mp4upload[^"']*\.(?:mp4|m3u8)[^"']*)["']/gi)) urls.push(m[1]);
  // b) packer Dean-Edwards
  if (!urls.length) {
    const unpacked = unpackDean(html);
    if (unpacked) urls = jwSources(unpacked);
  }
  // c) fluv | eval(jwpacker) en base64
  if (!urls.length) {
    const b64 = html.match(/\|(\d+)\|/); // plantilla packer estilo "a|b|c|..."
    const flv = html.match(/["'](\/?flv[^"']*\.mp4[^"']*)["']/i);
    if (flv) {
      try { urls.push(new URL(flv[1], new URL(embedUrl).origin + '/').href); } catch (_) { }
    }
  }
  for (const u of [...new Set(urls)].slice(0, 3)) {
    const v = await validateMedia(u, 'mp4upload', { Referer: 'https://mp4upload.com/' });
    if (v.estado === 'disponible') return { ok: true, mp4: u, validacion: v, headers: { Referer: 'https://mp4upload.com/' }, ms: Date.now() - t0 };
  }
  return { ok: false, error: 'requiere_webview', ms: Date.now() - t0 };
}

module.exports = { name, match, resolve };
