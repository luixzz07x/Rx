/**
 * connectors/hosts/uqload.js — embeds uqload (→ espejo uqload.vc, 301 verificado).
 * Packer Dean-Edwards con sources:[{file: master.m3u8}] en jwplayer; manifiesto
 * HLS firmado. v3.0: lib/packer + fetcher undici.
 */
const { fetchUrl } = require('../../lib/fetcher');
const { validateMedia } = require('../../lib/validate');
const { unpackDean, jwSources } = require('../../lib/packer');

const name = 'uqload';
const match = (host) => /uqload/i.test(host);

async function resolve(embedUrl) {
  const t0 = Date.now();
  let u = String(embedUrl);
  if (u.includes('uqload.com')) u = u.replace('uqload.com', 'uqload.vc');
  const page = await fetchUrl(u, { timeoutMs: 10000 });
  if (!page.ok || !page.body) return { ok: false, error: 'ficha_no_accesible', ms: Date.now() - t0 };
  const html = page.body.toString('utf8');

  let master = null;
  // a) master.m3u8 directo en el HTML
  const m1 = html.match(/["'](https?:\/\/[^"']*master\.m3u8[^"']*)["']/i);
  if (m1) master = m1[1];
  // b) packer Dean-Edwards → jwplayer sources
  if (!master) {
    const unpacked = unpackDean(html);
    if (unpacked) {
      const srcs = jwSources(unpacked);
      if (srcs.length) master = srcs[0];
    }
  }
  if (!master) return { ok: false, error: 'sin_master', ms: Date.now() - t0 };
  const v = await validateMedia(master, 'uqload');
  if (v.estado === 'disponible') {
    return { ok: true, master, validacion: v, headers: { Referer: 'https://uqload.vc/' }, ms: Date.now() - t0 };
  }
  return { ok: false, error: 'manifiesto_no_valido', ms: Date.now() - t0 };
}

module.exports = { name, match, resolve };
