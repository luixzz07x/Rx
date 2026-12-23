/**
 * connectors/hosts.js — Capa 4: dispatcher de extractores por HOST (v3.0).
 * Un archivo por host en connectors/hosts/; este módulo los registra y
 * resuelve en paralelo con p-queue cuando se piden varios.
 * Interfaz de cada extractor: { name, match(host), resolve(embedUrl) }
 */
const path = require('path');
const fs = require('fs');
const db = require('../lib/db');

// hosts conocidos SIN extractor de servidor: se reportan solo_web (capa 3:
// la WebView del teléfono los abre con su red y captura el vídeo)
const SOLO_WEB = /filelions|moonplayer|kerapixo|mp4upload|streamtape|strtape|voe|voe-un|nwolv|asianembed|gogo|goload|youtube|youtu\.be|vidsrc|supervideo|vimeo|tubitv|crunchyroll|boosty|vidrae|streambucket|bembed|playerx|streamify|embtaku|smashy|vidfast|supernova/i;

function loadExtractors() {
  const dir = path.join(__dirname, 'hosts');
  const out = [];
  try {
    for (const f of fs.readdirSync(dir).sort()) {
      if (!f.endsWith('.js')) continue;
      try {
        const e = require(path.join(dir, f));
        if (e && e.name && typeof e.resolve === 'function') out.push(e);
      } catch (_) { /* extractor roto: no rompe el dispatcher */ }
    }
  } catch (_) { /* sin directorio */ }
  return out;
}

const extractors = loadExtractors();

/** ¿hay extractor dedicado para este host? */
function extractorFor(host) {
  return extractors.find((e) => e.match(host)) || null;
}

/** ¿host conocido solo_web? */
function isSoloWeb(host) { return SOLO_WEB.test(host); }

/**
 * Resuelve un embed por host.
 * Devuelve { ok, url, formato, headers, validacion, via } o
 * { ok:false, motivo: 'requiere_webview' | 'host_desconocido' | ..., host, via }.
 */
async function resolve(host, embedUrl) {
  const e = extractorFor(host);
  if (e) {
    try {
      const r = await e.resolve(embedUrl);
      if (r && r.ok) {
        db.recordConnector('host:' + e.name, { ok: true, ms: r.ms || 0 });
        return { ok: true, url: r.master || r.mp4, formato: (r.validacion && r.validacion.formato) || 'hls', headers: r.headers || {}, validacion: (r.validacion && r.validacion.evidencia) || null, via: 'capa4:' + e.name, ms: r.ms || 0 };
      }
      db.recordConnector('host:' + e.name, { ok: false, ms: (r && r.ms) || 0, error: (r && r.error) || 'sin_media' });
      return { ok: false, motivo: (r && r.error) || 'extractor_sin_media', host, via: 'capa4:' + e.name };
    } catch (err) {
      db.recordConnector('host:' + e.name, { ok: false, ms: 0, error: 'extractor_error' });
      return { ok: false, motivo: 'extractor_error:' + String(err && err.message || err).slice(0, 60), host, via: 'capa4:' + e.name };
    }
  }
  if (isSoloWeb(host)) {
    db.recordConnector('soloweb:' + host.split('.')[0], { ok: true, ms: 0 });
    return { ok: false, motivo: 'requiere_webview', host, via: 'capa4:solo_web', known: true };
  }
  return { ok: false, motivo: 'host_desconocido', host, via: 'capa4' };
}

/** resuelve VARIOS embeds con p-queue (concurrencia 4) y devuelve todos */
async function resolveMany(pairs, { concurrency = 4 } = {}) {
  const mod = require('p-queue');
  const PQueue = mod.default || mod;
  const q = new PQueue({ concurrency });
  const jobs = pairs.map((p) => q.add(async () => ({ input: p, result: await resolve(p.host, p.url) })));
  return Promise.all(jobs);
}

/** compat con el motor: knows() — ¿hay extractor o es solo_web? */
function knows(host) {
  const e = extractorFor(host);
  if (e) return { fn: e.resolve, name: e.name, soloWeb: false };
  if (isSoloWeb(host)) return { fn: null, name: 'solo_web', soloWeb: true };
  return null;
}

module.exports = { resolve, resolveMany, extractorFor, isSoloWeb, knows, SOLO_WEB, extractors };
