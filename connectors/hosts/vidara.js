/**
 * connectors/hosts/vidara.js — familia vidara/vidhide/new-full (v6.0).
 * Patrón VERIFICADO 2026-12-21 contra embed real de pelisplushd:
 *   1. GET /e/<code> → shell congetPlayer: POST /api/stream {filecode,device,codecs}
 *   2. respuesta JSON → streaming_url = master.m3u8 con token
 * La shell carga /assets/js/new100.js que hace el POST; aquí se replica directo
 * (sin ejecutar su JS ofuscado). Familia: vidara.to, ogbnequ.co (hop real),
 * vidhidepro.com, vidhidevip, etc. — todos con /api/stream.
 */
const { fetchUrl } = require('../../lib/fetcher');
const { validateMedia } = require('../../lib/validate');

const name = 'vidara';
const match = (host) => /vidara|vidhide|ogbnequ|new-full|vidplay|fastshadow|mcloud/i.test(host);

async function resolve(embedUrl) {
  const t0 = Date.now();
  let u;
  try { u = new URL(embedUrl); } catch (_) { return { ok: false, error: 'url_invalida', ms: 0 }; }

  // filecode: último segmento de la ruta
  const code = (u.pathname.match(/\/(?:e|v|embed|f)\/([A-Za-z0-9_-]+)/) || u.pathname.match(/\/([A-Za-z0-9_-]{6,})\/?$/) || [])[1];
  if (!code) return { ok: false, error: 'sin_filecode', ms: Date.now() - t0 };

  // la shell puede estar en el propio host o en un hop; probamos /api/stream en el host del embed
  const base = `${u.protocol}//${u.hostname}`;
  const body = JSON.stringify({ filecode: code, device: 'desktop', codecs: { mp4: true, hls: true } });

  const r = await fetchUrl(base + '/api/stream', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Referer': embedUrl,
      'Origin': base,
      'Accept': 'application/json, text/plain, */*',
    },
    body,
    timeoutMs: 12000,
  });
  if (!r.ok || !r.text) return { ok: false, error: 'api_sin_respuesta:' + r.status, ms: Date.now() - t0 };

  let j;
  try { j = JSON.parse(r.text); } catch (_) { return { ok: false, error: 'api_json_invalido', ms: Date.now() - t0 }; }

  const master = j.streaming_url || (j.sources && j.sources[0] && j.sources[0].file) || null;
  if (!master || !/^https?:/.test(master)) return { ok: false, error: 'sin_streaming_url', ms: Date.now() - t0 };

  // validar que el master responde de verdad.
  // OJO (verificado 2026-12-21): el CDN de esta familia RECHAZA el Referer
  // (404 con Referer de ogbnequ, 200 sin él) — el token de la URL autentica.
  // No se envía NI referer NI origin al master.
  const v = await validateMedia(master);
  if (v.estado !== 'disponible') {
    return { ok: false, error: 'master_no_valido:' + (v.estado || '?'), ms: Date.now() - t0 };
  }

  // subtítulos si vienen
  let subs = null;
  if (Array.isArray(j.subtitles) && j.subtitles.length) {
    subs = j.subtitles.map((s) => ({ idioma: s.label || s.language || s.lang || '?', url: s.file || s.src || s.url || null })).filter((s) => s.url);
  }

  return {
    ok: true,
    master,
    validacion: v,
    headers: {},   // SIN headers: el token va en la URL; el Referer rompe el CDN
    subtitles: subs,
    title: j.title || null,
    ms: Date.now() - t0,
  };
}

module.exports = { name, match, resolve };
