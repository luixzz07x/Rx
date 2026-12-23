/**
 * connectors/hosts/dailymotion.js — videos de dailymotion (películas dominio público).
 * API pública sin clave: https://www.dailymotion.com/player/metadata/{id}
 * devuelve qualities con URLs m3u8/mp4 reales. Sin API key (uso público).
 */
const { fetchUrl } = require('../../lib/fetcher');
const { validateMedia } = require('../../lib/validate');

const name = 'dailymotion';
const match = (host) => /dailymotion|dai\.ly/i.test(host);

async function resolve(embedUrl) {
  const t0 = Date.now();
  let id = null;
  const m = String(embedUrl).match(/dailymotion\.com\/(?:video|embed\/video)\/([a-z0-9]+)/i)
    || String(embedUrl).match(/dai\.ly\/([a-z0-9]+)/i);
  if (m) id = m[1];
  if (!id) return { ok: false, error: 'sin_video_id', ms: Date.now() - t0 };

  const meta = await fetchUrl(`https://www.dailymotion.com/player/metadata/video/${id}`, { headers: { Referer: `https://www.dailymotion.com/video/${id}` }, timeoutMs: 10000 });
  if (!meta.ok) return { ok: false, error: 'metadata_no_accesible', ms: Date.now() - t0 };
  try {
    const j = JSON.parse(meta.text);
    const qualities = (j.qualities || {});
    // 'auto' es el manifiesto master; luego 1080/720/480 descendente
    const keys = ['auto', ...Object.keys(qualities).filter((k) => k !== 'auto' && Number(k)).sort((a, b) => Number(b) - Number(a))];
    for (const q of keys) {
      const srcs = qualities[q] || [];
      for (const s of srcs) {
        if (s.type === 'application/x-mpegURL' || /\.m3u8/.test(s.url || '')) {
          const v = await validateMedia(s.url, 'dailymotion', { Referer: 'https://www.dailymotion.com/' });
          if (v.estado === 'disponible') return { ok: true, master: s.url, validacion: v, headers: { Referer: 'https://www.dailymotion.com/' }, ms: Date.now() - t0 };
        }
      }
    }
    return { ok: false, error: 'sin_qualities', ms: Date.now() - t0 };
  } catch (e) {
    return { ok: false, error: 'json_invalido', ms: Date.now() - t0 };
  }
}

module.exports = { name, match, resolve };
