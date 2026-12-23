/**
 * lib/localcatalog.js — CATÁLOGO LOCAL DEL SERVIDOR (v8).
 *
 * «El servidor tiene su propio catálogo organizado, como una página de
 * anime/películas/series/dramas, que crece solo, sin duplicados y todo en
 * latino». Esto es ese catálogo: vive en la SQLite de TU Android y la app
 * solo le pregunta a él. Segunda búsqueda del mismo título: milisegundos,
 * sin red.
 *
 * Por cada título guarda:
 *  - identidad: anilist_id, todos sus nombres (romaji/EN/nativo/sinónimos),
 *    año, episodios, formato, géneros, tags, póster, sinopsis
 *  - fichas: en qué sitios existe (url, host, idioma latino/sub/castellano)
 *  - capítulos ya resueltos: página + players con su idioma — la próxima
 *    vez se entrega directo, sin buscar
 *  - popularidad: mezcla la popularidad global (AniList) + lo que TÚ buscas
 *
 * Regla anti-duplicados: cada entrada se ancla al AniList ID (o al título
 * exacto para películas/series/dramas). «Dragon Ball Super» y «Dragon Ball
 * Super: Broly» son DOS entradas distintas, y un mismo anime encontrado en
 * 5 sitios es UNA entrada con 5 fichas.
 */
const rawDb = require('./db').rawDb;
const { norm } = require('./titlefix');
const { esAliasesFor } = require('./esaliases');

// ---------------- esquema (migración auto) ----------------
rawDb.exec(`
CREATE TABLE IF NOT EXISTS local_catalog (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  anilist_id INTEGER UNIQUE,             -- identidad del anime (pelis/series: null)
  kind TEXT NOT NULL,                   -- anime | movie | series | drama
  title TEXT NOT NULL,                  -- título principal (romaji/EN)
  title_native TEXT,
  aliases TEXT NOT NULL DEFAULT '[]',   -- TODOS sus otros nombres (JSON)
  year INTEGER, episodes INTEGER, format TEXT,
  genres TEXT NOT NULL DEFAULT '[]',    -- ["Action","Romance",...] (AniList)
  tags TEXT NOT NULL DEFAULT '[]',      -- ["Shounen","Isekai",...] (AniList, rank>=60)
  is_adult INTEGER NOT NULL DEFAULT 0,  -- 1 = hentai/adulto (sección propia)
  score INTEGER,                        -- nota media (0-100)
  popularity INTEGER NOT NULL DEFAULT 0,-- global (AniList/1000) + búsquedas reales (+100)
  poster TEXT, synopsis TEXT,
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_localcat_kind ON local_catalog(kind);
CREATE INDEX IF NOT EXISTS idx_localcat_pop ON local_catalog(popularity DESC);
CREATE INDEX IF NOT EXISTS idx_localcat_adult ON local_catalog(is_adult);

CREATE TABLE IF NOT EXISTS local_fichas (
  catalog_id INTEGER NOT NULL,
  url TEXT NOT NULL,
  host TEXT NOT NULL,
  idioma TEXT,                          -- latino | sub | castellano
  tipo TEXT,                            -- serie | anime | pelicula | dorama
  via TEXT,                             -- cómo se encontró (semilla|web|catálogo)
  hits INTEGER NOT NULL DEFAULT 0,      -- cuántas veces dio vídeos
  created_at INTEGER NOT NULL,
  UNIQUE(catalog_id, url)
);
CREATE INDEX IF NOT EXISTS idx_lfichas_host ON local_fichas(host);

CREATE TABLE IF NOT EXISTS local_episodes (
  catalog_id INTEGER NOT NULL,
  season INTEGER NOT NULL,
  episode INTEGER NOT NULL,
  page_url TEXT,                        -- página del capítulo en el sitio
  embeds TEXT NOT NULL DEFAULT '[]',    -- players [{url,host,idioma,estado}]
  resolved INTEGER NOT NULL DEFAULT 0,  -- 1 = ya dio vídeo reproducible
  resolved_at INTEGER,
  via TEXT,
  PRIMARY KEY (catalog_id, season, episode)
);

CREATE TABLE IF NOT EXISTS crawler_sites (   -- sitios que el crawler conoce/vigila
  host TEXT PRIMARY KEY,
  seed_url TEXT,
  estado TEXT NOT NULL DEFAULT 'nuevo',  -- nuevo | indexando | ok | muerto
  fichas INTEGER NOT NULL DEFAULT 0,
  ultima_pasada INTEGER,
  descubierto_via TEXT
);
CREATE TABLE IF NOT EXISTS crawler_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at INTEGER NOT NULL, accion TEXT, detalle TEXT
);
`);

// migraciones de columnas (por si la tabla existía de una versión anterior)
function ensureColumn(table, col, decl) {
  const cols = rawDb.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
  if (!cols.includes(col)) rawDb.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${decl}`);
}
ensureColumn('local_catalog', 'genres', "TEXT NOT NULL DEFAULT '[]'");
ensureColumn('local_catalog', 'tags', "TEXT NOT NULL DEFAULT '[]'");
ensureColumn('local_catalog', 'is_adult', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('local_catalog', 'score', 'INTEGER');
ensureColumn('local_catalog', 'poster', 'TEXT');
ensureColumn('local_catalog', 'synopsis', 'TEXT');

// ---------------- identidad: alta/consulta ----------------

/** registra o actualiza un título (dedupe por anilist_id o título exacto) */
function upsertEntry({ anilistId = null, kind = 'anime', title, titleNative = null, aliases = [], year = null, episodes = null, format = null, genres = [], tags = [], isAdult = false, score = null, popularity = 0, poster = null, synopsis = null }) {
  const t = String(title || '').trim();
  if (!t) return null;
  // alias en español de los sitios latinos (tabla verificada): se unen solos
  const es = esAliasesFor(anilistId, [t, ...aliases]);
  if (es.length) aliases = [...new Set([...aliases, ...es])];
  const exists = anilistId
    ? rawDb.prepare('SELECT id FROM local_catalog WHERE anilist_id=?').get(anilistId)
    : rawDb.prepare('SELECT id FROM local_catalog WHERE anilist_id IS NULL AND kind=? AND title=? COLLATE NOCASE').get(kind, t);
  if (exists) {   // ya está: solo enriquece lo que falte (nunca duplica)
    rawDb.prepare(`UPDATE local_catalog SET
        title_native=COALESCE(title_native, ?), year=COALESCE(year, ?), episodes=COALESCE(episodes, ?),
        format=COALESCE(format, ?), genres=CASE WHEN json_array_length(genres)>0 THEN genres ELSE ? END,
        tags=CASE WHEN json_array_length(tags)>0 THEN tags ELSE ? END,
        is_adult=MAX(is_adult, ?), score=COALESCE(score, ?), poster=COALESCE(poster, ?),
        synopsis=COALESCE(synopsis, ?), aliases=(SELECT json_group_array(DISTINCT value) FROM (
          SELECT value FROM json_each(local_catalog.aliases) UNION ALL SELECT value FROM json_each(?)
        )), updated_at=?
      WHERE id=?`)
      .run(titleNative, year, episodes, format,
        JSON.stringify(genres || []), JSON.stringify(tags || []),
        isAdult ? 1 : 0, score, poster, synopsis, JSON.stringify([t, ...aliases]), Date.now(), exists.id);
    return exists.id;
  }
  rawDb.prepare(`INSERT INTO local_catalog
    (anilist_id, kind, title, title_native, aliases, year, episodes, format, genres, tags, is_adult, score, popularity, poster, synopsis, created_at, updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(anilistId, kind, t, titleNative, JSON.stringify([...new Set([t, ...aliases].map(String))]),
      year, episodes, format, JSON.stringify(genres || []), JSON.stringify(tags || []),
      isAdult ? 1 : 0, score, popularity, poster, synopsis, Date.now(), Date.now());
  return rawDb.prepare('SELECT last_insert_rowid() AS id').get().id;
}

function findEntry(anilistId, title) {
  if (anilistId) {
    const r = rawDb.prepare('SELECT * FROM local_catalog WHERE anilist_id=?').get(anilistId);
    if (r) return rowToEntry(r);
  }
  const n = norm(title || '');
  if (!n) return null;
  for (const r of rawDb.prepare('SELECT * FROM local_catalog').all()) {
    const cand = [r.title, r.title_native, ...safeJson(r.aliases)].map(norm).filter(Boolean);
    if (cand.some((c) => c === n)) return rowToEntry(r);
  }
  return null;
}

function safeJson(s) { try { return JSON.parse(s || '[]'); } catch (_) { return []; } }

function rowToEntry(r) {
  return {
    id: r.id, anilistId: r.anilist_id, kind: r.kind, title: r.title, titleNative: r.title_native,
    aliases: safeJson(r.aliases), year: r.year, episodes: r.episodes, format: r.format,
    genres: safeJson(r.genres), tags: safeJson(r.tags), isAdult: !!r.is_adult, score: r.score,
    popularity: r.popularity, poster: r.poster, synopsis: r.synopsis,
  };
}

// ---------------- fichas (en qué sitios existe, en qué idioma) ----------------

function addFicha(catalogId, { url, host, idioma = null, tipo = null, via = 'semilla' }) {
  if (!catalogId || !url || !host) return;
  rawDb.prepare(`INSERT INTO local_fichas (catalog_id, url, host, idioma, tipo, via, hits, created_at)
    VALUES (?,?,?,?,?,?,0,?)
    ON CONFLICT(catalog_id, url) DO UPDATE SET hits=hits+1, idioma=COALESCE(excluded.idioma, idioma), tipo=COALESCE(excluded.tipo, tipo)`)
    .run(catalogId, url, host, idioma, tipo, via, Date.now());
}

function fichasOf(catalogId) {
  return rawDb.prepare('SELECT url, host, idioma, tipo, via, hits FROM local_fichas WHERE catalog_id=? ORDER BY hits DESC').all(catalogId);
}

// ---------------- capítulos resueltos ----------------

function saveResolvedEpisode(catalogId, { season, episode, pageUrl, embeds = [], resolved, via }) {
  if (!catalogId) return;
  rawDb.prepare(`INSERT INTO local_episodes (catalog_id, season, episode, page_url, embeds, resolved, resolved_at, via)
    VALUES (?,?,?,?,?,?,?,?)
    ON CONFLICT(catalog_id, season, episode) DO UPDATE SET
      page_url=COALESCE(excluded.page_url, page_url),
      embeds=CASE WHEN excluded.resolved > resolved THEN excluded.embeds ELSE local_episodes.embeds END,
      resolved=MAX(resolved, excluded.resolved),
      resolved_at=CASE WHEN excluded.resolved > resolved THEN excluded.resolved_at ELSE local_episodes.resolved_at END,
      via=excluded.via`)
    .run(catalogId, season, episode, pageUrl || null, JSON.stringify(embeds), resolved ? 1 : 0, resolved ? Date.now() : null, via || null);
}

/** lo que ya sabemos de este capítulo (para la app: CERO red) */
function knownEpisode(anilistId, title, season, episode) {
  const e = findEntry(anilistId, title);
  if (!e) return null;
  const r = rawDb.prepare('SELECT * FROM local_episodes WHERE catalog_id=? AND season=? AND episode=?').get(e.id, season, episode);
  if (!r) return null;
  return {
    entry: { id: e.anilistId, title: e.title, aliases: e.aliases, year: e.year, kind: e.kind },
    page_url: r.page_url, embeds: safeJson(r.embeds), resolved: !!r.resolved,
    resolved_at: r.resolved_at, via: r.via,
    ms: 0, origen: 'catálogo_local',
  };
}

// ---------------- secciones (la «página del servidor») ----------------

/** definición de las secciones de la web del servidor (orden = menú) */
function sections() {
  return [
    { slug: 'inicio', nombre: 'Inicio', tipo: 'home' },
    { slug: 'busqueda', nombre: 'Búsqueda', tipo: 'search' },
    { slug: 'todo', nombre: 'Todo lo que existe', tipo: 'list', adult: false },
    { slug: 'anime', nombre: 'Anime', tipo: 'list', kind: 'anime', adult: false },
    { slug: 'peliculas', nombre: 'Películas', tipo: 'list', kind: 'movie', adult: false },
    { slug: 'series', nombre: 'Series', tipo: 'list', kind: 'series', adult: false },
    { slug: 'dramas', nombre: 'Dramas', tipo: 'list', kind: 'drama', adult: false },
    { slug: 'shonen', nombre: 'Shonen', tipo: 'list', tag: 'Shounen', adult: false },
    { slug: 'hentai', nombre: 'Hentai', tipo: 'list', adult: true, aviso: '+18' },
    { slug: 'romance', nombre: 'Romance', tipo: 'list', genre: 'Romance', adult: false },
    { slug: 'accion', nombre: 'Acción', tipo: 'list', genre: 'Action', adult: false },
    { slug: 'comedia', nombre: 'Comedia', tipo: 'list', genre: 'Comedy', adult: false },
    { slug: 'drama_genre', nombre: 'Drama (género)', tipo: 'list', genre: 'Drama', adult: false },
    { slug: 'fantasia', nombre: 'Fantasía', tipo: 'list', genre: 'Fantasy', adult: false },
    { slug: 'ciencia_ficcion', nombre: 'Ciencia ficción', tipo: 'list', genre: 'Sci-Fi', adult: false },
    { slug: 'slice_of_life', nombre: 'Slice of life', tipo: 'list', genre: 'Slice of Life', adult: false },
    { slug: 'deportes', nombre: 'Deportes', tipo: 'list', genre: 'Sports', adult: false },
    { slug: 'sobrenatural', nombre: 'Sobrenatural', tipo: 'list', genre: 'Supernatural', adult: false },
    { slug: 'terror', nombre: 'Terror', tipo: 'list', genre: 'Horror', adult: false },
    { slug: 'misterio', nombre: 'Misterio', tipo: 'list', genre: 'Mystery', adult: false },
    { slug: 'aventura', nombre: 'Aventura', tipo: 'list', genre: 'Adventure', adult: false },
    { slug: 'ecchi', nombre: 'Ecchi', tipo: 'list', genre: 'Ecchi', adult: false },
    { slug: 'isekai', nombre: 'Isekai', tipo: 'list', tag: 'Isekai', adult: false },
    { slug: 'escolar', nombre: 'Escolar', tipo: 'list', tag: 'School', adult: false },
  ];
}

/** lista una sección (kind/género/tag/adult) con paginación */
function listBySection({ kind = null, genre = null, tag = null, adult = null, limit = 60, offset = 0 } = {}) {
  let sql = 'SELECT * FROM local_catalog WHERE 1=1'; const args = [];
  if (kind) { sql += ' AND kind=?'; args.push(kind); }
  if (genre) { sql += ' AND genres LIKE ?'; args.push(`%"${genre}"%`); }
  if (tag) { sql += ' AND tags LIKE ?'; args.push(`%"${tag}"%`); }
  if (adult === true) sql += ' AND is_adult=1';
  else if (adult === false) sql += ' AND is_adult=0';
  sql += ' ORDER BY popularity DESC, updated_at DESC LIMIT ? OFFSET ?'; args.push(limit, offset);
  return rawDb.prepare(sql).all(...args).map(rowToEntrySlim);
}

function countBySection({ kind = null, genre = null, tag = null, adult = null } = {}) {
  let sql = 'SELECT COUNT(*) n FROM local_catalog WHERE 1=1'; const args = [];
  if (kind) { sql += ' AND kind=?'; args.push(kind); }
  if (genre) { sql += ' AND genres LIKE ?'; args.push(`%"${genre}"%`); }
  if (tag) { sql += ' AND tags LIKE ?'; args.push(`%"${tag}"%`); }
  if (adult === true) sql += ' AND is_adult=1';
  else if (adult === false) sql += ' AND is_adult=0';
  return rawDb.prepare(sql).get(...args).n;
}

function entryByAnilist(anilistId) {
  const r = rawDb.prepare('SELECT * FROM local_catalog WHERE anilist_id=?').get(anilistId);
  return r ? rowToEntry(r) : null;
}

// ---------------- popularidad ----------------

function bump(anilistId, title) {
  const e = findEntry(anilistId, title);
  if (e) rawDb.prepare('UPDATE local_catalog SET popularity=popularity+100, updated_at=? WHERE id=?').run(Date.now(), e.id);
}

function trending(limit = 12) {
  return rawDb.prepare('SELECT * FROM local_catalog WHERE is_adult=0 ORDER BY popularity DESC, updated_at DESC LIMIT ?').all(limit).map(rowToEntrySlim);
}

/** v9: un título al azar («¿qué veo hoy?»). Sin sesión adulta nunca sale +18. */
function randomEntry(kind = null, { includeAdult = false } = {}) {
  const row = kind
    ? rawDb.prepare('SELECT * FROM local_catalog WHERE kind=? AND is_adult<=? ORDER BY RANDOM() LIMIT 1').get(kind, includeAdult ? 1 : 0)
    : rawDb.prepare('SELECT * FROM local_catalog WHERE is_adult<=? ORDER BY RANDOM() LIMIT 1').get(includeAdult ? 1 : 0);
  return row ? rowToEntrySlim(row) : null;
}

function rowToEntrySlim(r) {
  return {
    anilistId: r.anilist_id, kind: r.kind, title: r.title, titleNative: r.title_native,
    aliases: safeJson(r.aliases), year: r.year, episodes: r.episodes, format: r.format,
    genres: safeJson(r.genres), tags: safeJson(r.tags), isAdult: !!r.is_adult, score: r.score,
    popularity: r.popularity, poster: r.poster,
    synopsis: r.synopsis ? String(r.synopsis).replace(/<[^>]+>/g, '').slice(0, 260) : null,
    fichas: countFichas(r.id),
  };
}

function countFichas(catalogId) {
  return rawDb.prepare('SELECT COUNT(*) n FROM local_fichas WHERE catalog_id=?').get(catalogId).n;
}

// ---------------- stats ----------------

function stats() {
  const ent = rawDb.prepare('SELECT COUNT(*) n FROM local_catalog').get().n;
  const fich = rawDb.prepare('SELECT COUNT(*) n FROM local_fichas').get().n;
  const eps = rawDb.prepare('SELECT COUNT(*) n FROM local_episodes').get().n;
  const res = rawDb.prepare('SELECT COUNT(*) n FROM local_episodes WHERE resolved=1').get().n;
  const hosts = rawDb.prepare('SELECT host, COUNT(*) n FROM local_fichas GROUP BY host ORDER BY n DESC LIMIT 8').all();
  return { titulos: ent, fichas: fich, episodios: eps, resueltos: res, por_host: hosts };
}

/**
 * búsqueda en el catálogo local por texto libre (para /catalog/search).
 * v9: includeAdult=false por defecto → sin sesión +18 el hentai NUNCA sale
 * en la búsqueda general (protección de menores: la fuga se cierra aquí).
 */
function searchLocal(q, { kind = null, limit = 15, includeAdult = false } = {}) {
  const n = norm(q || '');
  if (!n) return [];
  const out = [];
  const rows = rawDb.prepare(kind ? 'SELECT * FROM local_catalog WHERE kind=?' : 'SELECT * FROM local_catalog').all(...(kind ? [kind] : []));
  for (const r of rows) {
    if (!includeAdult && r.is_adult) continue;   // v9: sin sesión +18 no existe
    const cands = [r.title, r.title_native, ...safeJson(r.aliases)].map(norm).filter(Boolean);
    let score = 0;
    for (const c of cands) {
      if (c === n) score = Math.max(score, 100);
      // contiene: solo si el trozo corto tiene longitud decente (evita que
      // «dragon ball» haga match con un sinónimo de 3 letras de otro anime)
      else if (c.startsWith(n) || n.startsWith(c)) score = Math.max(score, 60);
      else if (c.length >= 6 && n.length >= 6 && (c.includes(n) || n.includes(c))) score = Math.max(score, 40);
    }
    if (score > 0) out.push({ ...rowToEntrySlim(r), score });
  }
  out.sort((a, b) => b.score - a.score || b.popularity - a.popularity);
  return out.slice(0, limit);
}

// ---------------- crawler: sitios y log ----------------

function upsertSite(host, { seed_url = null, descubierto_via = 'semilla' } = {}) {
  rawDb.prepare(`INSERT INTO crawler_sites (host, seed_url, estado, descubierto_via) VALUES (?,?, 'nuevo', ?)
    ON CONFLICT(host) DO NOTHING`).run(host, seed_url, descubierto_via);
}

function siteState(host) { return rawDb.prepare('SELECT * FROM crawler_sites WHERE host=?').get(host) || null; }
function setSiteState(host, estado, fichas = null) {
  rawDb.prepare(`UPDATE crawler_sites SET estado=?, fichas=COALESCE(?, fichas), ultima_pasada=? WHERE host=?`)
    .run(estado, fichas, Date.now(), host);
}
function allSites() { return rawDb.prepare('SELECT * FROM crawler_sites ORDER BY ultima_pasada DESC').all(); }
function clog(accion, detalle) {
  rawDb.prepare('INSERT INTO crawler_log (at, accion, detalle) VALUES (?,?,?)').run(Date.now(), accion, String(detalle || '').slice(0, 300));
}
function recentLog(limit = 40) { return rawDb.prepare('SELECT * FROM crawler_log ORDER BY id DESC LIMIT ?').all(limit); }

// ---------------- calentado inicial (AniList) ----------------

/** limpia HTML de la sinopsis de AniList */
function cleanSynopsis(s) {
  return String(s || '').replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim() || null;
}

/** trae una página de AniList y la vuelca al catálogo (dedupe automático) */
async function warmAnilist({ perPage = 50, page = 1, isAdult = false, sort = 'POPULARITY_DESC' } = {}) {
  const { postJson } = require('./fetcher');
  const query = `query ($p: Int, $pg: Int, $adult: Boolean) {
    Page(page: $pg, perPage: $p) {
      media(type: ANIME, sort: ${sort}, isAdult: $adult) {
        id title { romaji english native } synonyms seasonYear episodes format
        genres tags { name rank } isAdult averageScore popularity
        coverImage { extraLarge } description(asHtml: false)
      }
    }
  }`;
  const r = await postJson('https://graphql.anilist.co', { query, variables: { p: perPage, pg: page, adult: isAdult } }, { timeoutMs: 9000 });
  if (!r.ok || !r.json || !r.json.data) return { ok: false, agregados: 0, actualizados: 0 };
  let n = 0, upd = 0;
  for (const m of r.json.data.Page.media || []) {
    const t = m.title.romaji || m.title.english || m.title.native;
    if (!t) continue;
    // v9.2: «agregados» cuenta solo ALTAS reales. Antes contaba también las
    // actualizaciones y las páginas populares (llenas de repetidos) hacían
    // informar «+500» cuando apenas añadía 50.
    const ya = rawDb.prepare('SELECT id FROM local_catalog WHERE anilist_id=?').get(m.id);
    const id = upsertEntry({
      anilistId: m.id, kind: 'anime', title: t, titleNative: m.title.native,
      aliases: [m.title.english, ...(m.synonyms || [])].filter(Boolean),
      year: m.seasonYear, episodes: m.episodes, format: m.format,
      genres: m.genres || [],
      tags: (m.tags || []).filter((x) => x.rank >= 60).slice(0, 6).map((x) => x.name),
      isAdult: !!m.isAdult, score: m.averageScore || null,
      popularity: Math.min(999, Math.round((m.popularity || 0) / 1000)),
      poster: m.coverImage ? (m.coverImage.extraLarge || null) : null,
      synopsis: cleanSynopsis(m.description),
    });
    if (id) { if (ya) upd++; else n++; }
  }
  return { ok: true, agregados: n, actualizados: upd };
}

/** calentado de arranque: populares + hentai aparte (el resto de géneros se
 *  llena solo porque populares ya cruza géneros; el crawler agrega el resto) */
async function warmPopular() {
  const out = [];
  out.push(await warmAnilist({ perPage: 50, page: 1 }));
  out.push(await warmAnilist({ perPage: 50, page: 2 }));
  out.push(await warmAnilist({ perPage: 50, page: 3 }));
  out.push(await warmAnilist({ perPage: 50, page: 4 }));
  out.push(await warmAnilist({ perPage: 30, page: 1, isAdult: true }));
  return { ok: out.some((x) => x.ok), agregados: out.reduce((a, x) => a + (x.agregados || 0), 0) };
}

/** v9: más hentai para la sección +18 (el crawler lo sigue llenando solo) */
async function warmAdult({ perPage = 50, page = 2 } = {}) {
  return warmAnilist({ perPage, page, isAdult: true });
}

// ---------------- v9: SEMILLAS LISTAS PARA EMPEZAR ----------------

/**
 * v9: catálogo listo al arrancar — películas/series/dramas populares con
 * póster y año REALES (seed/seed-extra.json, generado con la API pública de
 * IMDb suggest). AniList solo trae anime; sin esto las secciones de pelis/
 * series/dramas nacían vacías («ya tiene que tener páginas listas de anime,
 * películas, series, drama, hentai» — pedido del usuario).
 * Solo rellena lo que falta (dedupe por título exacto); cero red.
 */
function seedFromFile() {
  const fs = require('fs');
  const path = require('path');
  const file = path.join(__dirname, '..', 'seed', 'seed-extra.json');
  if (!fs.existsSync(file)) return { ok: false, motivo: 'sin_seed_extra', agregados: 0 };
  let items;
  try { items = JSON.parse(fs.readFileSync(file, 'utf8')).items || []; } catch (_) { return { ok: false, motivo: 'seed_corrupto', agregados: 0 }; }
  let n = 0;
  for (const it of items) {
    const t = String(it.t || '').trim();
    if (!t || !it.k) continue;
    const exists = rawDb.prepare('SELECT id FROM local_catalog WHERE anilist_id IS NULL AND kind=? AND title=? COLLATE NOCASE').get(it.k, t);
    if (exists) continue;
    // columnas: anilist_id(NULL) kind(?) title(?) title_native(NULL) aliases(?)
    // year(?) episodes(NULL) format(NULL) genres(?) tags(?) is_adult(0)
    // score(NULL) popularity(?) poster(?) synopsis(NULL) created_at(?) updated_at(?)
    rawDb.prepare(`INSERT INTO local_catalog
      (anilist_id, kind, title, title_native, aliases, year, episodes, format, genres, tags, is_adult, score, popularity, poster, synopsis, created_at, updated_at)
      VALUES (NULL,?,?,NULL,?,?,NULL,NULL,?,?,0,NULL,?,?,NULL,?,?)`)
      .run(it.k, t, JSON.stringify((it.a || []).map(String)), it.y || null,
        JSON.stringify(it.g || []), JSON.stringify([]), 3, it.p || null, Date.now(), Date.now());
    n++;
  }
  return { ok: true, agregados: n, total_items: items.length };
}

/** v9: ¿el catálogo inicial está listo para estrenarse? (umbral mínimo por sección) */
function seedNeeded() {
  const c = (k) => rawDb.prepare('SELECT COUNT(*) n FROM local_catalog WHERE kind=?').get(k).n;
  const adult = rawDb.prepare('SELECT COUNT(*) n FROM local_catalog WHERE is_adult=1').get().n;
  return { movie: c('movie') < 40, series: c('series') < 40, drama: c('drama') < 20, hentai: adult < 60 };
}

module.exports = {
  upsertEntry, findEntry, entryByAnilist, addFicha, fichasOf, saveResolvedEpisode, knownEpisode,
  bump, trending, stats, searchLocal, sections, listBySection, countBySection,
  upsertSite, siteState, setSiteState, allSites, clog, recentLog,
  warmAnilist, warmPopular, warmAdult, cleanSynopsis, seedFromFile, seedNeeded, randomEntry,
};
