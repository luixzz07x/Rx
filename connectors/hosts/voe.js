/**
 * connectors/hosts/voe.js — embeds voe/nwolv (dos capas de ofuscación).
 * Patrón del host: <script> que monta un atob dentro de otro, con la URL
 * del manifiesto fragmentada. Se prueban decodificaciones en cadena; si el
 * host rotó el alfabeto (pasa cada pocas semanas), requiere_webview.
 */
const { fetchUrl } = require('../../lib/fetcher');
const { validateMedia } = require('../../lib/validate');
const { unescapeJS } = require('../../lib/parse');

const name = 'voe';
const match = (host) => /voe|nwolv|voe-un|azoro/i.test(host);

function atobAll(str, maxDepth = 3) {
  let cur = String(str);
  for (let i = 0; i < maxDepth; i++) {
    const m = cur.match(/atob\(\s*["']([A-Za-z0-9+/=]{40,})["']/) || cur.match(/^\s*([A-Za-z0-9+/=]{40,})\s*$/);
    if (!m) return cur;
    try {
      const dec = Buffer.from(m[1], 'base64').toString('utf8');
      if (dec === cur) return cur;
      cur = dec;
    } catch (_) { return cur; }
  }
  return cur;
}

async function resolve(embedUrl) {
  const t0 = Date.now();
  const page = await fetchUrl(embedUrl, { timeoutMs: 12000 });
  if (!page.ok || !page.body) return { ok: false, error: 'embed_no_accesible', ms: Date.now() - t0 };
  const raw = page.body.toString('utf8');
  const html = unescapeJS(raw);

  // 1) m3u8/mp4 visible tras decodificar cadenas base64 en cadena
  const decoded = atobAll(html);
  const direct = decoded.match(/https?:\/\/[^\s"'<>]+?\.(?:m3u8|mp4)[^\s"'<>]*/i) || html.match(/https?:\/\/[^\s"'<>]+?\.(?:m3u8|mp4)[^\s"'<>]*/i);
  if (direct) {
    const v = await validateMedia(direct[0], 'voe', { Referer: String(embedUrl) });
    if (v.estado === 'disponible') return { ok: true, master: direct[0], validacion: v, headers: { Referer: String(embedUrl) }, ms: Date.now() - t0 };
  }

  // 2) hls con token partido en variables (patrón "mc" + "url")
  const parts = [...html.matchAll(/["']([a-zA-Z0-9=+\/]{20,})["']\s*\+\s*["']([a-zA-Z0-9=+\/]+)["']/g)];
  for (const p of parts.slice(0, 5)) {
    const joined = (() => { try { return Buffer.from(p[1] + p[2], 'base64').toString('utf8'); } catch (_) { return null; } })();
    if (joined && /^https?:\/\/[^\s"'<>]+\.(m3u8|mp4)/i.test(joined)) {
      const v = await validateMedia(joined, 'voe', { Referer: String(embedUrl) });
      if (v.estado === 'disponible') return { ok: true, master: joined, validacion: v, headers: { Referer: String(embedUrl) }, ms: Date.now() - t0 };
    }
  }
  return { ok: false, error: 'requiere_webview', ms: Date.now() - t0 };
}

module.exports = { name, match, resolve };
