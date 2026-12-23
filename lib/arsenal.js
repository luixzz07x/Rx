/**
 * lib/arsenal.js — EL ARSENAL de semillas (v9.3).
 *
 * Portado del servidor ANIMAX 2.2.0 (el que SÍ encuentra anime latino):
 * ANIMAX navega ~160 sitios porque usa ESPEJOS por plantilla — cuando un
 * dominio muere, otro de la misma familia responde — y sus URLs de
 * búsqueda estaban verificadas el día que funcionaba. Aquí está esa misma
 * artillería para el motor adaptativo de RxPro: el discovery descubre la
 * estructura de cada sitio al vuelo, así que SOLO hace falta la URL del
 * buscador interno de cada uno.
 *
 *   · Pools de espejos (seed/arsenal-pools.json, extraído de ANIMAX):
 *       - DooPlay ×63  (/search?s= · fichas /pelicula|serie|anime|dorama/) — latino
 *       - AnimeFLV ×25 (/?s= · /anime/{slug} · {slug}-{ep}) — sub
 *       - Fenix ×12    (/?s= · /anime/{slug} · /ver/{slug}/{ep}) — sub
 *       - Latino ×30   (plantilla flv, catálogo doblado) — LATINO
 *       - Sub ×18      (plantilla fenix) — sub
 *   · Sitios dedicados con buscador propio (animelatinohd /latinos?q=,
 *     animemovil /buscar?q=, shuu, animeonline, solo-latino, tioanime
 *     /directorio?q=, monoschinos /directorio?buscar=…)
 *
 * SONDA (la «ultraronda» de ANIMAX): en el arranque se sondean TODOS en
 * paralelo (6 s por dominio) y el motor usa las VIVAS primero. La sonda se
 * refresca cada 30 min y su resultado depende de la IP que corre el
 * servidor: en Render/EE. UU. y en el teléfono de Latinoamérica viven
 * muchísimas más que desde una IP de China.
 */
const fs = require('fs');
const path = require('path');

const { fetchUrl } = require('./fetcher');

// ---------------- pools de espejos (extraídos de ANIMAX 2.2.0) ----------------

const POOLS = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'seed', 'arsenal-pools.json'), 'utf8'));

/** plantilla de búsqueda por familia (verificado en ANIMAX):
 *  dooplay → /search?s= · flv/fenix/latino/sub → /?s= */
const TPL_BUSQUEDA = {
  dooplay: (base) => `${base}/search?s={q}`,
  flv: (base) => `${base}/?s={q}`,
  fenix: (base) => `${base}/?s={q}`,
};
const POOL_A_TPL = { POOL_DOOPLAY_MASIVO: 'dooplay', POOL_ANIMEFLV: 'flv', POOL_FENIX: 'fenix', POOL_LATINO: 'flv', POOL_SUB: 'fenix' };

// ---------------- sitios dedicados (buscador propio, verificados en ANIMAX) ----

const DEDICADOS = [
  { name: 'animeblix', url: 'https://animeblix.com/?s={q}', idioma: 'sub', tipo: 'anime' },
  { name: 'animedlatino', url: 'https://animedlatino.com/buscar?q={q}', idioma: 'latino', tipo: 'anime' },
  { name: 'animefenix', url: 'https://animefenix.tv/animes?fecha=estrenos&q={q}', idioma: 'sub', tipo: 'anime' },
  { name: 'animelatinohd', url: 'https://animelatinohd.net/latinos?q={q}', idioma: 'latino', tipo: 'anime' },
  { name: 'animemovil', url: 'https://www.animemovil.com/buscar?q={q}', idioma: 'latino', tipo: 'anime' },
  { name: 'animeonline', url: 'https://animeonline.ninja/buscar?q={q}', idioma: 'latino', tipo: 'anime' },
  { name: 'shuu', url: 'https://shuu.tv/buscar?q={q}', idioma: 'latino', tipo: 'anime' },
  { name: 'solo-latino', url: 'https://latino.solo-latino.com/?s={q}', idioma: 'latino', tipo: 'anime' },
  { name: 'pelisplay', url: 'https://pelisplay.cfd/?s={q}', idioma: 'latino', tipo: 'pelis/series' },
  { name: 'sololatino', url: 'https://sololatino.net/?s={q}', idioma: 'latino', tipo: 'series' },
  { name: 'tioanime', url: 'https://tioanime.com/directorio?q={q}', idioma: 'sub', tipo: 'anime' },
  { name: 'monoschinos2', url: 'https://monoschinos.st/directorio?buscar={q}', idioma: 'latino', tipo: 'anime' },
  { name: 'animeflv-st', url: 'https://animeflv.st/?s={q}', idioma: 'sub', tipo: 'anime' },
  { name: 'jkanime2', url: 'https://jkanime.com/api/search/?value={q}', idioma: 'sub', tipo: 'anime(JSON)' },
  { name: 'pelisflix2-hd', url: 'https://pelisflix2.how/search?s={q}', idioma: 'latino', tipo: 'series/pelis' },
];

// ---------------- lista combinada ----------------

const TODOS = (() => {
  const out = DEDICADOS.map((d) => ({ ...d, familia: 'dedicado' }));
  const seen = new Set(out.map((d) => new URL(d.url.replace('{q}', 'x')).hostname));
  for (const [pool, tpl] of Object.entries(POOL_A_TPL)) {
    for (const e of POOLS[pool] || []) {
      const host = new URL(e.url).hostname;
      if (seen.has(host)) continue;   // dedupe por dominio (el clásico ya puede traerlo)
      seen.add(host);
      out.push({
        name: host, url: TPL_BUSQUEDA[tpl](e.url.replace(/\/$/, '')) , idioma: e.idioma,
        tipo: e.firma ? `espejo:${e.firma}` : 'espejo', familia: pool,
      });
    }
  }
  return out;
})();

// ---------------- sonda de salud (la «ultraronda») ----------------

const state = {
  salud: new Map(),     // host -> { ok, ms, at, status }
  sondeando: null,      // promesa en curso
  ultima: null,         // { at, vivas, total, ms }
  timer: null,
};

const TTL_SONDA = 30 * 60e3;   // re-sondar cada 30 min

/** sondea TODAS las semillas en paralelo (una vez cada TTL) */
function probe({ force = false } = {}) {
  if (state.sondeando && !force) return state.sondeando;
  if (state.ultima && !force && Date.now() - state.ultima.at < TTL_SONDA) {
    return Promise.resolve(status());
  }
  const t0 = Date.now();
  state.sondeando = (async () => {
    const checks = TODOS.map(async (s) => {
      const host = new URL(s.url.replace('{q}', 'x')).hostname;
      const url = s.url.replace('{q}', 'pokemon');   // query neutra de sondeo
      const t1 = Date.now();
      try {
        const r = await fetchUrl(url, { timeoutMs: 6000, mobileUa: true });
        const ok = r.ok && r.body && r.body.length > 2000;   // página real, no parking
        state.salud.set(host, { ok: !!ok, ms: Date.now() - t1, at: Date.now(), status: r.status });
      } catch (_) {
        state.salud.set(host, { ok: false, ms: Date.now() - t1, at: Date.now(), status: 0 });
      }
    });
    await Promise.all(checks);
    state.ultima = { at: Date.now(), vivas: vivas().length, total: TODOS.length, ms: Date.now() - t0 };
    state.sondeando = null;
    return status();
  })();
  return state.sondeando;
}

function vivas() {
  const out = [];
  for (const s of TODOS) {
    const host = new URL(s.url.replace('{q}', 'x')).hostname;
    const h = state.salud.get(host);
    if (h && h.ok) out.push(s);
  }
  return out;
}

/** las semillas del arsenal para el motor:
 *  · sin sonda aún → todas (arranque en frío)
 *  · con sonda → las VIVAS primero + una muestra rotante de las muertas
 *    (los espejos reviven; nunca dejar de probarlas del todo)
 *  · si la IP bloquea casi todo (< 5 vivas) → todas (no autosabotearse) */
function semillas() {
  const vs = vivas();
  if (!state.ultima || vs.length < 5) return TODOS;
  const muertas = TODOS.filter((s) => {
    const host = new URL(s.url.replace('{q}', 'x')).hostname;
    const h = state.salud.get(host);
    return !h || !h.ok;
  });
  // 15 % de las muertas, rotando: cada llamada puede traer otras (revivan y
  // se vean) sin quemar las 150 en cada búsqueda
  const paso = Math.max(1, Math.ceil(muertas.length / (muertas.length * 0.15)));
  const offset = Math.floor(Math.random() * muertas.length);
  const muestra = [];
  for (let i = 0; i < muertas.length && muestra.length < 22; i += paso) muestra.push(muertas[(offset + i) % muertas.length]);
  return [...vs, ...muestra];
}

/** URLs de búsqueda ({q}) listas para el engine */
function seedUrls() {
  return semillas().map((s) => s.url);
}

function status() {
  const vs = vivas();
  return {
    total_semillas: TODOS.length,
    vivas: vs.length,
    muertas: TODOS.length - vs.length,
    ultima_sonda: state.ultima,
    vivas_lista: vs.slice(0, 60).map((s) => ({ host: new URL(s.url.replace('{q}', 'x')).hostname, idioma: s.idioma, tipo: s.tipo })),
  };
}

/** refresco automático (lo llama el server al arrancar; cada TTL) */
function startAuto(refreshMs = TTL_SONDA) {
  if (state.timer) return { ya: true };
  probe().catch(() => { });
  state.timer = setInterval(() => probe({ force: true }).catch(() => { }), refreshMs);
  return { ok: true, cada_ms: refreshMs };
}

module.exports = { probe, seedUrls, semillas, status, vivas, startAuto, TODOS };
