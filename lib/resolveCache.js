/**
 * lib/resolveCache.js — CACHÉ DE RESOLUCIONES CON TTL (v5.0).
 *
 * Lo caro de resolver un capítulo es el recorrido: buscador del sitio →
 * ficha → capítulo → players → extractor → manifiesto → validación.
 * Eso son 5-15 s. El manifiesto resultante caduca (1-6 h típicamente),
 * pero caduca MUERTO: no cambia a los 30 segundos.
 *
 * Reglas:
 *   · TTL corto (25 min por defecto): si la app pide el mismo capítulo otra
 *     vez (reintentos, otra fuente de la misma lista, «se me cerró»), se
 *     resuelve en 0 ms sin volver a rastrear los sitios.
 *   · TTL largo «stale-while-revalidate» (6 h): caducado pero reciente se
 *     SIRVE marcado stale=true mientras se re-resuelve en segundo plano.
 *     La app decide si usarlo ya o esperar la fresca.
 *   · invalidación por URL: si la app reporta «esta fuente murió»
 *     (/playback/report), su entrada muere AHORA y la re-resolución la
 *     rellena en cuanto el motor la encuentre.
 */
const db = require('./db');

const TTL_FRESH_MS = 25 * 60e3;   // fresco: 25 min
const TTL_STALE_MS = 6 * 3600e3;  // revalidable: 6 h
const MAX_KEYS = 200;

/** clave compuesta: título normalizado + cap + idioma */
function keyOf({ title, season, episode, idioma }) {
  const t = String(title || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  return `${t}::${+season || 1}x${+episode || 1}::${idioma || 'latino'}`;
}

/**
 * lookup(key) → { sources, stale, ageSec } | null
 * stale=true significa: tómalo YA pero el motor ya está refrescando.
 */
function lookup(key) {
  const raw = db.resolveCacheGet(key);
  if (!raw) return null;
  const age = Date.now() - raw.at;
  if (age > TTL_STALE_MS) return null;        // demasiado viejo: no sirve
  return { sources: raw.sources, stale: age > TTL_FRESH_MS, ageSec: Math.round(age / 1000) };
}

/** guarda las fuentes validadas de un capítulo */
function store(key, sources) {
  if (!sources || !sources.length) return;
  const clean = sources
    .filter((s) => s && s.url)
    .slice(0, 12)
    .map((s) => ({
      url: s.url, host: s.host || safeHost(s.url), formato: s.formato || null,
      estado: s.estado || 'disponible', kind: s.kind || null,
      idioma: s.idioma || null, confianza_idioma: s.confianza_idioma || null,
      calidad: s.calidad || null, headers: s.headers || {}, score: s.score || 0,
      desde: s.desde || null, via: s.via || null,
    }));
  if (!clean.length) return;
  db.resolveCachePut(key, clean);
}

/** la app reporta que una fuente murió a mitad de reproducción */
function invalidateSource(url) {
  if (!url) return 0;
  let n = 0;
  for (const k of db.resolveCacheKeys()) {
    const raw = db.resolveCacheGet(k);
    if (!raw) continue;
    const kept = raw.sources.filter((s) => s.url !== url);
    if (kept.length !== raw.sources.length) {
      n += raw.sources.length - kept.length;
      if (kept.length) db.resolveCachePut(k, kept);
      else db.resolveCacheDel(k);
    }
  }
  return n;
}

const safeHost = (u) => { try { return new URL(String(u)).hostname; } catch (_) { return ''; } };

module.exports = { keyOf, lookup, store, invalidateSource, TTL_FRESH_MS, TTL_STALE_MS };
