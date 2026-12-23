/**
 * lib/hostHealth.js — SALUD RODANTE POR HOST (v5.0).
 *
 * El resolvedor prueba decenas de hosts por capítulo. Cuando un CDN lleva
 * varios fallos seguidos, seguir intentándolo cuesta segundos por búsqueda.
 * Aquí se lleva una ventana corta de éxitos/fallos por host para:
 *   · PENALIZAR en el ranking a los hosts enfermos (engine.scoreSource)
 *   · SALTARSE variantes repetidas de un host ya caído
 *
 * Es memoria pura (sin DB): ventana de 10 minutos, decae sola.
 */
const WINDOW_MS = 10 * 60e3;
const MAX_ENTRIES = 300;

/** host → { events: [{t, ok}], } */
const health = new Map();

function record(host, ok) {
  if (!host) return;
  let e = health.get(host);
  if (!e) {
    if (health.size >= MAX_ENTRIES) {
      // recorte: eliminar la entrada más vieja
      let oldest = null, oldestT = Infinity;
      for (const [h, v] of health) {
        const t = v.events.length ? v.events[0].t : Infinity;
        if (t < oldestT) { oldestT = t; oldest = h; }
      }
      if (oldest) health.delete(oldest);
    }
    e = { events: [] };
    health.set(host, e);
  }
  e.events.push({ t: Date.now(), ok: !!ok });
  if (e.events.length > 20) e.events.shift();
}

/** ventana limpia (llamado perezosamente desde penalty/all) */
function prune() {
  const cutoff = Date.now() - WINDOW_MS;
  for (const [host, e] of health) {
    while (e.events.length && e.events[0].t < cutoff) e.events.shift();
    if (!e.events.length) health.delete(host);
  }
}

/**
 * penalty(host) → 0..20 puntos que el ranking RESTA.
 * 0 = sano o desconocido; 20 = todo fallos recientes.
 */
function penalty(host) {
  if (!host) return 0;
  prune();
  const e = health.get(host);
  if (!e || !e.events.length) return 0;
  const okN = e.events.filter((x) => x.ok).length;
  const failN = e.events.length - okN;
  if (failN === 0) return 0;
  const failRatio = failN / e.events.length;
  // ratio de fallos ponderado por volumen (mínimo 1 fallo no castiga)
  const weight = Math.min(e.events.length, 5) / 5;
  return Math.round(failRatio * weight * 20);
}

/** estado para /api/v1/sources/status y diagnóstico */
function all() {
  prune();
  const out = [];
  for (const [host, e] of health) {
    const okN = e.events.filter((x) => x.ok).length;
    out.push({ host, ok: okN, fail: e.events.length - okN, penalty: penalty(host) });
  }
  return out.sort((a, b) => b.penalty - a.penalty);
}

function clear() { health.clear(); }

module.exports = { record, penalty, all, clear };
