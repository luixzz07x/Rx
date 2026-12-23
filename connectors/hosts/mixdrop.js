/**
 * connectors/hosts/mixdrop.js — mixdrop/mixdroop (MP4 con MDCore).
 * El embed carga un script con "MDCore.wurl" o el packer clásico; el MP4
 * final responde con Referer del embed. Dos rutas: wurl directo y packer.
 */
const { fetchUrl } = require('../../lib/fetcher');
const { validateMedia } = require('../../lib/validate');
const { unpackDean, jwSources } = require('../../lib/packer');

const name = 'mixdrop';
const match = (host) => /mixdrop|mixdroop|d0000d|drganon/i.test(host);

async function resolve(embedUrl) {
  const t0 = Date.now();
  const host = new URL(embedUrl).hostname;
  const page = await fetchUrl(embedUrl, { timeoutMs: 12000 });
  if (!page.ok || !page.body) return { ok: false, error: 'embed_no_accesible', ms: Date.now() - t0 };
  const html = page.body.toString('utf8');

  const urls = [];
  // a) MDCore.wurl = "..." o {wurl:"..."} (objeto del iframe de deliver)
  for (const m of html.matchAll(/wurl\s*[:=]\s*["']([^"']+)["']/g)) {
    let u = m[1];
    if (!/^https?:/.test(u)) { try { u = new URL(u, `https://${host}/`).href; } catch (_) { continue; } }
    urls.push(u);
  }
  // b) packer → sources mp4
  const unpacked = unpackDean(html);
  if (unpacked) urls.push(...jwSources(unpacked));
  // c) /delivery/...mp4
  if (!urls.length) {
    for (const m of html.matchAll(/["'](https?:\/\/[^"']*delivery[^"']*\.mp4[^"']*)["']/gi)) urls.push(m[1]);
  }
  for (const u of [...new Set(urls)].slice(0, 4)) {
    const v = await validateMedia(u, 'mixdrop', { Referer: `https://${host}/` });
    if (v.estado === 'disponible') return { ok: true, mp4: u, validacion: v, headers: { Referer: `https://${host}/` }, ms: Date.now() - t0 };
  }
  return { ok: false, error: 'requiere_webview', ms: Date.now() - t0 };
}

module.exports = { name, match, resolve };
