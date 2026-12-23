/**
 * lib/grower.js — EL CRAWLER QUE HACE CRECER EL CATÁLOGO SOLO (v8).
 *
 * «El catálogo crece solo»: corre en background dentro del servidor (en tu
 * Android) en tandas pequeñas para no comerle batería. Cada tanda hace UNA
 * cosa, en rotación:
 *
 *   1. IDENTIDADES NUEVAS — AniList por páginas (5, 6, 7…): cada página trae
 *      50 animes con géneros, tags, póster y sinopsis. Dedupe automático por
 *      anilist_id: lo que ya existe solo se enriquece, nunca se duplica.
 *   2. FICHAS — listados PÚBLICOS de los sitios (/animes, /series, /peliculas):
 *      cada título del listado que matchea una entrada (EN o ES: «Ataque a
 *      los Titanes» = «Shingeki no Kyojin») se registra como ficha de esa
 *      entrada en ese sitio. Los buscadores internos (?s=) son predictivos
 *      (JS) y no sirven para crawlear: se usa el listado.
 *   3. SITIOS NUEVOS — de cada página visitada se sacan hosts externos; los
 *      que parecen sitios de streaming se registran y prueban.
 *
 * Todo queda en la SQLite local; la app nunca espera al crawler: lee lo que
 * ya hay. El crawler solo asegura que mañana haya más que hoy.
 */
const { fetchUrl } = require('./fetcher');
const lc = require('./localcatalog');
const { norm } = require('./titlefix');
const SEED_SITES = require('./catalog').SITES;

const state = {
  anilistPage: 5,        // 1-4 ya los calentó warmPopular()
  adultPage: 2,          // v9: páginas hentai de AniList (la 1 la calienta warmPopular)
  batchIdx: 0,
  turno: 0,              // rotación de PASOS (avanza en cada tick)
  enrichIdx: 0,          // v9: cursor de enriquecimiento de pósters
  running: false,
  timer: null,
  lastReport: null,
};

// ---------------- listados públicos por sitio ----------------

/**
 * rutas de listado probadas por sitio. Las de pelisplushd están verificadas
 * desde aquí; las de doramas/devuelven 0 bytes desde esta IP del sandbox
 * pero responden desde el teléfono de Latinoamérica (ver catalog.js): el
 * crawler del teléfono las indexa con multi-patrón.
 * v9: hentaila — su catálogo público /catalogo?page=N (verificado 2026-12-22:
 * responde 200 con pósters y /media/<slug> enlazados) alimenta la sección +18.
 */
const LISTINGS = {
  'ww6.pelisplushd.to': [
    { path: '/animes', tipo: 'anime', kind: 'anime' },
    { path: '/series', tipo: 'serie', kind: 'series' },
    { path: '/peliculas', tipo: 'pelicula', kind: 'movie' },
    { path: '/generos/dorama', tipo: 'dorama', kind: 'drama' },
    { path: '/animes/?page=2', tipo: 'anime', kind: 'anime' },
    { path: '/series/?page=2', tipo: 'serie', kind: 'series' },
  ],
  'pelisplushd.to': [
    { path: '/animes', tipo: 'anime', kind: 'anime' },
    { path: '/series', tipo: 'serie', kind: 'series' },
    { path: '/peliculas', tipo: 'pelicula', kind: 'movie' },
  ],
  'doramasflix.how': [
    { path: '/doramas', tipo: 'dorama', kind: 'drama' },
  ],
  'mundodoramas.club': [
    { path: '/doramas', tipo: 'dorama', kind: 'drama' },
  ],
  'estrenosdoramas.net': [
    { path: '/generos/doramas', tipo: 'dorama', kind: 'drama' },
  ],
  'hentaila.com': [
    { path: '/catalogo', tipo: 'hentai', kind: 'anime', adult: true },
    { path: '/catalogo?page=2', tipo: 'hentai', kind: 'anime', adult: true },
    { path: '/catalogo?page=3', tipo: 'hentai', kind: 'anime', adult: true },
  ],
  // ---- v9.3 ARSENAL ANIMAX: listados de los sitios de anime latino ----
  // (rutas verificadas en el servidor ANIMAX 2.2.0 — cada una llena fichas
  //  de ESE sitio para los títulos del catálogo: ya no solo Pelisplus)
  'animelatinohd.net': [
    { path: '/latinos', tipo: 'latino', kind: 'anime' },
  ],
  'animedlatino.com': [
    { path: '/', tipo: 'anime', kind: 'anime' },
    { path: '/animes', tipo: 'anime', kind: 'anime' },
  ],
  'animeblix.com': [
    { path: '/', tipo: 'anime', kind: 'anime' },
  ],
  'animemovil.com': [
    { path: '/', tipo: 'anime', kind: 'anime' },
  ],
  'animeonline.ninja': [
    { path: '/', tipo: 'anime', kind: 'anime' },
  ],
  'shuu.tv': [
    { path: '/', tipo: 'anime', kind: 'anime' },
  ],
  'latino.solo-latino.com': [
    { path: '/', tipo: 'anime', kind: 'anime' },
  ],
  'sololatino.net': [
    { path: '/animes', tipo: 'anime', kind: 'anime' },
    { path: '/series', tipo: 'serie', kind: 'series' },
  ],
  'tioanime.com': [
    { path: '/directorio', tipo: 'directorio', kind: 'anime' },
  ],
  'monoschinos.st': [
    { path: '/directorio', tipo: 'directorio', kind: 'anime' },
  ],
  'animefenix.tv': [
    { path: '/animes', tipo: 'anime', kind: 'anime' },
  ],
  'latanime.org': [
    { path: '/', tipo: 'anime', kind: 'anime' },
  ],
};

/** patrones de item que un listado puede usar (se prueban todos) */
const ITEM_PATTERNS = ['anime', 'serie', 'pelicula', 'dorama', 'drama', 'movie', 'hentai', 'media', 'latino', 'directorio'];

/** saca items «url + título + nota» de un listado: prueba TODOS los patrones */
function parseListing(html, baseUrl, _pref) {
  const out = [];
  const seen = new Set();
  let base = ''; try { base = new URL(baseUrl); } catch (_) { return out; }
  const s = String(html || '');
  for (const pat of ITEM_PATTERNS) {
    const rx = new RegExp(`<a[^>]+href="(/${pat}/[^"]+)"[^>]*>([\\s\\S]{0,600}?)</a>`, 'g');
    for (const m of s.matchAll(rx)) {
      // el pattern no puede ser una sección de navegación (/anime/estrenos)
      if (/\/(estrenos|populares|temporada|temporadas)$/i.test(m[1])) continue;
      let href; try { href = new URL(m[1], base).href; } catch (_) { continue; }
      const raw = String(m[2]).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      if (!raw || raw.length < 3) continue;
      const g = raw.match(/^(.{3,90}?)\s*(\d{1,2}[.,]\d)?\s*\/\s*10$/);
      const title = g ? g[1].trim() : raw.replace(/\s\d{1,2}[.,]\d\s*\/\s*10$/, '').trim();
      if (!title || title.length > 90) continue;
      const k = href.split('?')[0];
      if (seen.has(k)) continue;
      seen.add(k);
      out.push({ url: k, title, score: g && g[2] ? Math.round(parseFloat(g[2].replace(',', '.')) * 10) : null });
    }
  }
  return out;
}

/** ¿este texto corresponde a una entrada del catálogo? (EN, romaji o ES) */
function matchEntry(text) {
  const direct = lc.findEntry(null, text);
  if (direct) return direct;
  const n = norm(text);
  if (!n || n.length < 5) return null;
  for (const r of lc.searchLocal(text, { limit: 3 }) || []) {
    const rt = norm(r.title);
    if (rt && n.includes(rt)) return lc.entryByAnilist(r.anilistId);
  }
  return null;
}

/** identidad para un item de listado: local → IMDb suggest (pelis/series) */
async function identityForItem(title, kind) {
  const local = matchEntry(title);
  if (local) return { entry: local, via: 'local' };
  if (kind === 'anime') return null;   // animes: solo AniList (tanda aparte)
  const { getJson } = require('./fetcher');
  const t = String(title || '').trim();
  if (!t || !/^[a-z0-9]/i.test(t)) return null;
  const first = encodeURIComponent(t.charAt(0).toLowerCase());
  const r = await getJson(`https://v2.sg.media-imdb.com/suggestion/${first}/${encodeURIComponent(t)}.json`, { timeoutMs: 6000 });
  if (!r.ok || !r.json || !Array.isArray(r.json.d)) return null;
  const n = norm(t);
  let best = null;
  for (const d of r.json.d.slice(0, 8)) {
    if (!d.l) continue;
    const dl = norm(d.l);
    if (dl !== n && !(dl.length >= 6 && (dl.includes(n) || n.includes(dl)))) continue;
    const isSeries = /tv series/i.test(d.q || '');
    const isMovie = /feature|tv movie|video/i.test(d.q || '');
    const k = isSeries ? (kind === 'drama' ? 'drama' : 'series') : (isMovie ? 'movie' : null);
    if (!k) continue;
    if (!best || (d.y || 0) > (best.d.y || 0)) best = { d, k };   // el más reciente
  }
  if (!best) return null;
  const d = best.d;
  let poster = null;
  try {
    const imgs = d.i && d.i.images ? Object.values(d.i.images) : [];
    const vert = imgs.filter((x) => x && x.h > x.w).sort((a, b) => b.w - a.w);
    if (vert[0]) poster = vert[0].u;
  } catch (_) { }
  const id = lc.upsertEntry({
    kind: best.k, title: d.l, year: d.y || null,
    aliases: [t], poster, via: 'imdb',
    popularity: 1,   // recién nacido: que no encabece listados
  });
  if (!id) return null;
  return { entry: lc.entryByAnilist(null) || lc.findEntry(null, d.l), via: 'imdb' };
}

/** una tanda de fichas: un listado de un sitio (máx 40 items por pasada) */
async function fichasFromListing(host, { path, tipo, kind }) {
  const url = `https://${host}${path}`;
  const r = await fetchUrl(url, { timeoutMs: 9000, mobileUa: true });
  if (!r.ok) return { ok: false, motivo: 'http_' + r.status };
  const items = parseListing(r.body ? r.body.toString('utf8') : '', url);
  let nuevas = 0, matched = 0, creadas = 0;
  for (const it of items.slice(0, 40)) {
    let e = matchEntry(it.title);
    let via = 'local';
    if (!e) {
      const idn = await identityForItem(it.title, kind);
      if (idn && idn.entry) { e = idn.entry; via = idn.via; }
    }
    if (e) {
      lc.addFicha(e.id, { url: it.url, host, idioma: 'latino', tipo, via: 'crawler' });
      matched++; if (via === 'imdb') creadas++;
    } else nuevas++;
  }
  return { ok: true, host, listado: path, items: items.length, fichas: matched, sin_identidad: nuevas, nuevas_identidades: creadas };
}

async function tickFichas() {
  const hosts = Object.keys(LISTINGS);
  const host = hosts[state.batchIdx % hosts.length];
  const paths = LISTINGS[host];
  const path = paths[state.batchIdx % paths.length];
  const res = await fichasFromListing(host, path);
  lc.clog('fichas', `${host}${path.path} → ${res.fichas || 0}/${res.items || 0} fichas ${res.ok ? '' : '(' + (res.motivo || '') + ')'}`);
  state.batchIdx++;
  return { paso: 'fichas', ...res };
}

// ---------------- tanda 2: identidades nuevas (AniList) ----------------

async function tickAnilist() {
  const res = await lc.warmAnilist({ perPage: 50, page: state.anilistPage });
  lc.clog('anilist', `página ${state.anilistPage} → ${res.agregados} títulos`);
  state.anilistPage++;
  if (state.anilistPage > 300) state.anilistPage = 1;   // ~1500 páginas de populares: rota
  return { paso: 'anilist', pagina: state.anilistPage - 1, ...res };
}

// ---------------- tanda 2b: v9 hentai (AniList isAdult, sección +18) ----------------

async function tickAdult() {
  // v9.1: con el modo +18 desactivado no se gasta red en calentarlo (la
  // sección ya trae 130 títulos de fábrica; al activarlo, sigue creciendo)
  if (!require('./adult').habilitado()) return { paso: 'hentai_anilist', nota: 'modo +18 desactivado: se omite' };
  const res = await lc.warmAdult({ perPage: 50, page: state.adultPage });
  lc.clog('hentai', `página ${state.adultPage} → ${res.agregados} títulos +18`);
  state.adultPage++;
  if (state.adultPage > 60) state.adultPage = 1;
  return { paso: 'hentai_anilist', pagina: state.adultPage - 1, ...res };
}

// ---------------- tanda 2c: v9 enriquecer pósters/años de pelis/series/dramas ----------------

/** IMDb suggest sin clave: rellena póster/año de entradas nacidas de listados
 *  de sitios que no los traen. Un puñado por tanda (5): no come batería. */
async function tickEnrich() {
  const rawDb = require('./db').rawDb;
  const pend = rawDb.prepare(`SELECT id, kind, title FROM local_catalog
    WHERE anilist_id IS NULL AND (poster IS NULL OR year IS NULL) AND is_adult=0
    ORDER BY updated_at DESC LIMIT 5 OFFSET ?`).all(state.enrichIdx * 5);
  if (!pend.length) { state.enrichIdx = 0; return { paso: 'enriquecer', revisados: 0, nota: 'nada pendiente: cursor reiniciado' }; }
  const { getJson } = require('./fetcher');
  let llenados = 0;
  for (const it of pend) {
    const t = String(it.title || '').trim();
    if (!t || !/^[a-z0-9]/i.test(t)) continue;
    const first = encodeURIComponent(t.charAt(0).toLowerCase());
    const r = await getJson(`https://v2.sg.media-imdb.com/suggestion/${first}/${encodeURIComponent(t)}.json`, { timeoutMs: 6000 });
    if (!r.ok || !r.json || !Array.isArray(r.json.d)) continue;
    const n = t.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
    const d = r.json.d.find((x) => x && x.l && x.l.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim() === n);
    if (!d) continue;
    let poster = null;
    if (d.i && d.i.imageUrl && d.i.height > d.i.width) poster = d.i.imageUrl;
    rawDb.prepare('UPDATE local_catalog SET poster=COALESCE(poster, ?), year=COALESCE(year, ?), updated_at=? WHERE id=?')
      .run(poster, d.y || null, Date.now(), it.id);
    llenados++;
  }
  state.enrichIdx++;
  return { paso: 'enriquecer', revisados: pend.length, llenados };
}

// ---------------- tanda 3: descubrir sitios nuevos ----------------

const BAD_LINK_HOSTS = /\.(google|gstatic|googleapis|facebook|twitter|x\.com|instagram|tiktok|pinterest|reddit|youtube|youtu\.be|wikipedia|imdb|myanimelist|anilist|crunchyroll|netflix|disneyplus|primevideo|hbo|spotify|amazon|apple|microsoft|cloudflare|jquery|bootstrap|google-analytics|googletagmanager|doubleclick|gravatar|wp\.com|wordpress|whatsapp|telegram|t\.me|discord|discordapp|mega\.nz|mediafire|drive\.google)/i;

function discoverHosts(html, baseUrl) {
  const found = new Set();
  let baseHost = ''; try { baseHost = new URL(baseUrl).hostname; } catch (_) { return []; }
  for (const m of String(html || '').matchAll(/href="(https?:\/\/[^"]+)"/g)) {
    let h = ''; try { h = new URL(m[1]).hostname; } catch (_) { continue; }
    if (h === baseHost || BAD_LINK_HOSTS.test(h)) continue;
    found.add(h);
  }
  return [...found];
}

/** prueba un host nuevo como sitio de listado (patrón /animes, /series) */
async function probeNewSite(host) {
  for (const path of ['/', '/animes', '/series']) {
    const u = `https://${host}${path === '/' ? '' : path}`;
    const r = await fetchUrl(u, { timeoutMs: 7000, mobileUa: true });
    if (r.ok) {
      const items = parseListing(r.body ? r.body.toString('utf8') : '', u, 'anime')
        .concat(parseListing(r.body ? r.body.toString('utf8') : '', u, 'serie'));
      if (items.length >= 3) {
        lc.setSiteState(host, 'ok', items.length);
        lc.clog('sitio_nuevo', `${host} tiene listado (${items.length} items) vía ${u}`);
        return { host, ok: true, url: u, enlaces: items.length };
      }
    }
  }
  lc.setSiteState(host, 'muerto');
  return { host, ok: false };
}

async function tickSitios() {
  // descubrir hosts nuevos desde un listado que sí responde
  const r = await fetchUrl('https://ww6.pelisplushd.to/animes', { timeoutMs: 9000, mobileUa: true });
  if (!r.ok) return { paso: 'sitios', detalle: 'semilla no respondió' };
  const hosts = discoverHosts(r.body.toString('utf8'), 'https://ww6.pelisplushd.to/animes').slice(0, 3);
  const nuevos = [];
  for (const h of hosts) {
    if (lc.siteState(h)) continue;
    lc.upsertSite(h, { seed_url: 'https://' + h, descubierto_via: 'pelisplushd' });
    const p = await probeNewSite(h);
    if (p.ok) nuevos.push(p);
  }
  return { paso: 'sitios', descubiertos: hosts.length, operativos: nuevos };
}

// ---------------- tanda 5: v9.2 PREFETCH PREDICTIVO ----------------

/**
 * v9.2 META 15 s: el capítulo POPULAR ya resuelto cuando el usuario lo pida.
 * El prefetch mira qué es lo más buscado (popularidad local = lo que TÚ buscas
 * + tendencias de AniList) y pre-resuelve en background su episodio 1 para
 * llenar la caché de resoluciones (capa 1 del motor: entrega en 0 ms).
 * Solo 1 título por tanda (barato para la batería) y solo si no está en caché.
 */
async function tickPrefetch() {
  try {
    const db = require('./db');
    const engine = require('./engine');
    // lo más buscado/clicado local, con episodios (anime)
    const pendientes = lc.trending(30).filter((e) => e.kind === 'anime');
    for (const e of pendientes) {
      const key = `anilist:${e.anilistId}::1x1::latino::anime`;
      const cached = db.resolveCacheGet(key);
      if (cached && cached.sources && cached.sources.length) continue;   // ya caliente
      const r = await engine.searchEpisode({ title: e.title, season: 1, episode: 1, idioma: 'latino', kind: 'anime' }, () => { });
      lc.clog('prefetch', `${e.title} 1x1 → ${(r.sources || []).length} fuentes (pre-resuelto para entrega instantánea)`);
      return { paso: 'prefetch', titulo: e.title, fuentes: (r.sources || []).length };
    }
    return { paso: 'prefetch', nota: 'todo lo popular ya está pre-resuelto' };
  } catch (err) {
    return { paso: 'prefetch', error: String(err && err.message || err).slice(0, 80) };
  }
}

// ---------------- orquestador ----------------

/**
 * v9.2: rotación de SEIS pasos (una tanda = un paso). Cada 6 ticks se completa
 * el ciclo: anilist → fichas → sitios → hentai → enriquecer → prefetch.
 * El catálogo crece solo en TODAS sus secciones y lo popular queda
 * pre-resuelto para entrega instantánea.
 */
async function tick() {
  if (state.running) return null;
  state.running = true;
  try {
    // v9: higiene de sesiones +18 (las expiradas se borran)
    try { require('./adult').purgeExpired(); } catch (_) { }
    const mode = state.turno % 6;
    state.turno++;
    let res;
    if (mode === 0) res = await tickAnilist();
    else if (mode === 1) res = await tickFichas();
    else if (mode === 2) res = await tickSitios();
    else if (mode === 3) res = await tickAdult();
    else if (mode === 4) res = await tickEnrich();
    else res = await tickPrefetch();
    state.lastReport = { at: Date.now(), ...res };
    return state.lastReport;
  } catch (err) {
    lc.clog('error', String(err && err.message || err));
    return null;
  } finally { state.running = false; }
}

function startLoop(ms = 90000, { firstTickMs = 5000 } = {}) {
  if (state.timer) return { ya_corriendo: true, cada_ms: ms };
  // v9.2: la PRIMERA tanda sale a los 5 s (no a los 90): el catálogo empieza
  // a crecer apenas arranca el servidor, no 90 s después.
  setTimeout(() => { tick().catch(() => { }); }, firstTickMs);
  state.timer = setInterval(() => { tick().catch(() => { }); }, ms);
  lc.clog('start', `crawler iniciado: 1ª tanda en ${firstTickMs / 1000} s y luego cada ${ms / 1000} s`);
  return { ok: true, cada_ms: ms, primera_tanda_ms: firstTickMs };
}

function stopLoop() {
  if (state.timer) { clearInterval(state.timer); state.timer = null; }
  lc.clog('stop', 'crawler detenido');
  return { ok: true };
}

function status() {
  return {
    corriendo: !!state.timer,
    anilist_pagina: state.anilistPage,
    hentai_pagina: state.adultPage,
    tanda: state.turno,
    pasos: ['anilist', 'fichas', 'sitios_nuevos', 'hentai_anilist', 'enriquecer', 'prefetch'],
    ultima: state.lastReport,
    log: lc.recentLog(15),
  };
}

module.exports = { tick, startLoop, stopLoop, status, state, parseListing, matchEntry, discoverHosts, probeNewSite, fichasFromListing, tickFichas, tickAnilist, tickSitios, tickAdult, tickEnrich, tickPrefetch, LISTINGS };
