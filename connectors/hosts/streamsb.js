/**
 * connectors/hosts/streamsb.js — streamsb/sbplay (VidJoy family).
 * Patrón: download_video() con hash d5ad ****; HLS clásico del host:
 *   /v2/.../playlist?n=1&hash=...&sec=... → el iframe carga sources HLS.
 */
const { fetchUrl } = require('../../lib/fetcher');
const { validateMedia } = require('../../lib/validate');
const { unpackDean, jwSources } = require('../../lib/packer');

const name = 'streamsb';
const match = (host) => /streamsb|sbplay|vidjoy|strtape/i.test(host) && !/streamtape/i.test(host);

async function resolve(embedUrl) {
  const t0 = Date.now();
  const page = await fetchUrl(embedUrl, { timeoutMs: 12000 });
  if (!page.ok || !page.body) return { ok: false, error: 'embed_no_accesible', ms: Date.now() - t0 };
  const html = page.body.toString('utf8');
  const host = new URL(embedUrl).hostname;

  // a) sources HLS del packer
  const unpacked = unpackDean(html);
  const urls = unpacked ? jwSources(unpacked) : [];
  // b) getsh / playlists
  if (!urls.length) {
    for (const m of html.matchAll(/(https?:\/\/[^\s"'<>]+\/(?:getsh|playlist)[^\s"'<>]*)/gi)) urls.push(m[1]);
  }
  // c) .m3u8 con hash directo
  if (!urls.length) {
    for (const m of html.matchAll(/["']([^"']*\.(?:m3u8)[^"']*)["']/gi)) {
      try { urls.push(new URL(m[1], embedUrl).href); } catch (_) { }
    }
  }
  for (const u of [...new Set(urls)].slice(0, 3)) {
    const v = await validateMedia(u, 'streamsb', { Referer: `https://${host}/` });
    if (v.estado === 'disponible') return { ok: true, master: u, validacion: v, headers: { Referer: `https://${host}/` }, ms: Date.now() - t0 };
  }
  return { ok: false, error: 'requiere_webview', ms: Date.now() - t0 };
}

module.exports = { name, match, resolve };
