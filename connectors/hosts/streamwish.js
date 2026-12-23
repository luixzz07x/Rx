/**
 * connectors/hosts/streamwish.js — embeds streamwish (+ espejos del CDN).
 * Verificado 2026-12-21: el packer Dean-Edwards con links={hls2,hls3,hls4}
 * vive en los espejos; hls3/hls2 responden 200 con referer del espejo.
 * v3.0: usa lib/packer (código compartido) y el fetcher undici con cookies.
 */
const { fetchUrl } = require('../../lib/fetcher');
const { validateMedia } = require('../../lib/validate');
const { unpackDean, hlsLinks } = require('../../lib/packer');

const name = 'streamwish';
const match = (host) => /streamwish|swhoi|wishfast|hgplaycdn|s3t\.icu|holatrust|streamwishplay/i.test(host);
const MIRRORS = ['streamwish.to', 'hgplaycdn.com', 'hglamioz.com', 'niramirus.com', 'hgcloud.to', 'vibuxer.com', 'swhoi.com'];

async function resolve(embedUrl) {
  const t0 = Date.now();
  const code = (String(embedUrl).match(/\/e\/([a-z0-9]+)/i) || [])[1];
  if (!code) return { ok: false, error: 'sin_codigo', ms: Date.now() - t0 };

  for (const host of MIRRORS) {
    const r = await fetchUrl(`https://${host}/e/${code}`, { headers: { Referer: 'https://streamwish.to/' }, timeoutMs: 9000 });
    if (!r.ok || !r.body) continue;
    const unpacked = unpackDean(r.body.toString('utf8'));
    if (!unpacked) continue;
    const links = hlsLinks(unpacked, host);
    if (!links.length) continue;
    for (const u of links) {
      const v = await validateMedia(u, 'streamwish');
      if (v.estado === 'disponible') {
        return { ok: true, master: u, validacion: v, headers: { Referer: `https://${host}/` }, ms: Date.now() - t0 };
      }
    }
  }
  return { ok: false, error: 'packer_sin_links', ms: Date.now() - t0 };
}

module.exports = { name, match, resolve };
