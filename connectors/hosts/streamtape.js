/**
 * connectors/hosts/streamtape.js — embeds streamtape/strtape (linkpool).
 * Flujo conocido del host: el HTML trae "linkoverlay" con un enlace
 * document.getElementById('linkprx-...') y una URL con un token de suma;
 * el vídeo MP4 real responde con Referer del embed.
 * Si el host cambió y el token no sale, requiere_webview (capa 3).
 */
const { fetchUrl } = require('../../lib/fetcher');
const { validateMedia } = require('../../lib/validate');

const name = 'streamtape';
const match = (host) => /streamtape|strtape|stape/i.test(host);

async function resolve(embedUrl) {
  const t0 = Date.now();
  const page = await fetchUrl(embedUrl, { timeoutMs: 12000 });
  if (!page.ok || !page.body) return { ok: false, error: 'embed_no_accesible', ms: Date.now() - t0 };
  const html = page.body.toString('utf8');

  // patrón clásico: <script>document.getElementById('linkprx-XXXX').href = "https://.../get_video?...token=NNN";
  const m = html.match(/get_video\?[^"'\s]+/);
  if (!m) return { ok: false, error: 'sin_get_video', ms: Date.now() - t0 };
  let base = m[0];
  // streamtape añade al token una suma de dos números que aparecen en el HTML:
  // if (typeof startO == ...) { token = document.getElementById('viewer').innerHTML... }
  // en el HTML plano ya viene completo la mayoría de veces; si trae una
  // plantilla con comilla simple rota, se reporta y la WebView lo resuelve.
  if (!/^https?:/.test(base)) {
    const hm = html.match(/(?:https?:)?\/\/[^"'`\s]+get_video\?[^"'`\s]+/);
    if (hm) base = hm[0];
  }
  const url = base.startsWith('//') ? 'https:' + base : base;
  const v = await validateMedia(url, 'streamtape', { Referer: String(embedUrl) });
  if (v.estado === 'disponible') {
    return { ok: true, mp4: url, validacion: v, headers: { Referer: String(embedUrl) }, ms: Date.now() - t0 };
  }
  return { ok: false, error: 'mp4_no_valido', ms: Date.now() - t0 };
}

module.exports = { name, match, resolve };
