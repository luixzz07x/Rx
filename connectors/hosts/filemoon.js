/**
 * connectors/hosts/filemoon.js — embeds filemoon/moonplayer (mismo motor).
 * Estrategia verificada en este ecosistema (2026-12-21):
 *   1) página del embed → script "eval(function(p,a,c,k,e,d)" (Dean-Edwards)
 *      con jwplayer sources; a veces el packer está ofuscado con una capa
 *      atob + rot previa.
 *   2) si el packer no aparece, el HTML trae un enlace directo a /v/ o al
 *      manifiesto en un <script type="application/json">.
 * Si el host hoy exige JS real del navegador, devuelve requiere_webview y la
 * capa 3 (WebView del teléfono) toma el relevo — nunca se reporta como
 * "funcionó" si no validó.
 */
const { fetchUrl } = require('../../lib/fetcher');
const { validateMedia } = require('../../lib/validate');
const { unpackDean, jwSources, tryBase64Rot } = require('../../lib/packer');

const name = 'filemoon';
const match = (host) => /filemoon|moonplayer|kerapixo|filelions/i.test(host);

async function resolve(embedUrl) {
  const t0 = Date.now();
  const page = await fetchUrl(embedUrl, { headers: { Referer: 'https://filemoon.sx/' }, timeoutMs: 12000 });
  if (!page.ok || !page.body) return { ok: false, error: 'embed_no_accesible', ms: Date.now() - t0 };
  const html = page.body.toString('utf8');

  // a) packer directo
  let unpacked = unpackDean(html);
  // b) packer tras capa base64 (patrón document.write(atob("...")))
  if (!unpacked) {
    const b64m = html.match(/atob\(\s*["']([A-Za-z0-9+/=]{80,})["']/);
    if (b64m) {
      for (const rot of [0, 13, 47]) {
        const dec = tryBase64Rot(b64m[1], { rot });
        if (dec) { const p = unpackDean(dec); if (p) { unpacked = p; break; } }
      }
    }
  }
  if (unpacked) {
    const srcs = jwSources(unpacked);
    for (const u of srcs) {
      const v = await validateMedia(u, 'filemoon');
      if (v.estado === 'disponible') return { ok: true, master: u, validacion: v, headers: { Referer: 'https://filemoon.sx/' }, ms: Date.now() - t0 };
    }
  }
  // c) manifiesto suelto en JSON incrustado
  const jm = html.match(/"(https?:\/\/[^"]+?\.(?:m3u8|mpd)[^"]*?)"/i);
  if (jm) {
    const v = await validateMedia(jm[1], 'filemoon');
    if (v.estado === 'disponible') return { ok: true, master: jm[1], validacion: v, headers: { Referer: 'https://filemoon.sx/' }, ms: Date.now() - t0 };
  }
  return { ok: false, error: 'requiere_webview', ms: Date.now() - t0 };
}

module.exports = { name, match, resolve };
