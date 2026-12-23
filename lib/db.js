/**
 * lib/db.js — capa de almacenamiento (SQLite vía node:sqlite, sin dependencias).
 * Interfaz única: si más tarde se migra a Turso/Neon (ver FASE-0), solo cambia este archivo.
 * Esquema: catálogo cacheado, episodios, fuentes medidas, búsquedas y eventos, salud de conectores.
 */
const { DatabaseSync } = require('node:sqlite');
const fs = require('fs');
const path = require('path');

// v9: si el paquete trae una DB semilla (rxpro-seed-*.db) y aún no existe
// rxpro.db, se usa como arranque (bug real del zip v8: traía la semilla pero
// el servidor buscaba rxpro.db → instalación limpia nacía con catálogo vacío)
const DB_PATH = process.env.RXPRO_DB || path.join(__dirname, '..', 'rxpro.db');
if (!process.env.RXPRO_DB && !fs.existsSync(DB_PATH)) {
  const seeds = fs.existsSync(path.join(__dirname, '..', 'seed'))
    ? fs.readdirSync(path.join(__dirname, '..', 'seed')).filter((f) => /^rxpro-seed.*\.db$/.test(f))
    : [];
  const old = fs.readdirSync(path.join(__dirname, '..')).filter((f) => /^rxpro-seed.*\.db$/.test(f));
  const cand = [...seeds, ...old].sort().pop();
  if (cand) {
    const src = seeds.includes(cand) ? path.join(__dirname, '..', 'seed', cand) : path.join(__dirname, '..', cand);
    try { fs.copyFileSync(src, DB_PATH); console.log(`[v9] DB semilla usada: ${cand}`); } catch (_) { }
  }
}

const db = new DatabaseSync(DB_PATH);
db.exec(`
PRAGMA journal_mode = WAL;
CREATE TABLE IF NOT EXISTS catalog (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  external_id TEXT UNIQUE,             -- "anilist:123" / "tmdb:456"
  source TEXT NOT NULL,                -- anilist | jikan | tmdb | manual
  kind TEXT NOT NULL DEFAULT 'anime',  -- anime | series | drama | movie
  title TEXT NOT NULL,
  title_native TEXT,
  aliases TEXT,                        -- JSON array de títulos alternativos
  year INTEGER, episodes INTEGER, genres TEXT, synopsis TEXT,
  poster_url TEXT,
  fetched_at INTEGER NOT NULL, ttl_until INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS episodes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  content_id INTEGER NOT NULL REFERENCES catalog(id),
  season INTEGER NOT NULL,
  episode INTEGER NOT NULL,
  episode_abs INTEGER,                 -- numeración absoluta (clave en anime)
  external_ref TEXT,
  title TEXT,
  UNIQUE(content_id, season, episode)  -- sin capítulos duplicados
);
CREATE TABLE IF NOT EXISTS sources (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  episode_id INTEGER NOT NULL REFERENCES episodes(id),
  kind TEXT NOT NULL,                  -- media_directo | manifiesto | embed | pagina
  url TEXT NOT NULL, host TEXT, conector TEXT,
  idioma TEXT, confianza_idioma TEXT,  -- confirmado | probable | sin_confirmar
  calidad TEXT, formato TEXT,
  headers TEXT,                        -- JSON {Referer, User-Agent}
  estado TEXT NOT NULL,                -- sin_consultar | buscando | disponible | no_encontrado | caducada
  ultima_validacion INTEGER, expira_en INTEGER,
  score REAL
);
CREATE TABLE IF NOT EXISTS searches (
  search_id TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL,
  query TEXT, idioma TEXT,
  status TEXT NOT NULL DEFAULT 'en_progreso',  -- en_progreso | completada | error | expirada
  done INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS search_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  search_id TEXT NOT NULL REFERENCES searches(search_id),
  seq INTEGER NOT NULL,
  at INTEGER NOT NULL,
  type TEXT NOT NULL,                  -- coverage | source | done | error
  payload TEXT NOT NULL                -- JSON
);
CREATE TABLE IF NOT EXISTS connector_health (
  name TEXT PRIMARY KEY,
  queries INTEGER NOT NULL DEFAULT 0,
  ok INTEGER NOT NULL DEFAULT 0,
  fail INTEGER NOT NULL DEFAULT 0,
  blocked INTEGER NOT NULL DEFAULT 0,
  total_ms INTEGER NOT NULL DEFAULT 0,
  last_error TEXT, last_ok_at INTEGER,
  breaker_state TEXT NOT NULL DEFAULT 'cerrado',  -- cerrado | abierto | semiabierto
  breaker_until INTEGER,
  avg_ms REAL
);
CREATE TABLE IF NOT EXISTS learned_recipes (
  name TEXT PRIMARY KEY,
  base TEXT NOT NULL,
  json TEXT NOT NULL,
  learned_at INTEGER NOT NULL,
  hits INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS bridge_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  url TEXT, html_len INTEGER, media TEXT,
  at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS resolve_cache (
  key TEXT PRIMARY KEY,                 -- "titulo::1x5::latino"
  sources TEXT NOT NULL,               -- JSON array de fuentes validadas
  at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS host_knowledge (
  host TEXT NOT NULL,
  pattern_type TEXT NOT NULL,          -- api_stream | episode_url | search_url | direct_media | iframe_chain
  pattern_json TEXT NOT NULL,          -- CÓMO se resolvió este host (endpoint, plantilla, referer...)
  success_count INTEGER NOT NULL DEFAULT 1,
  fail_count INTEGER NOT NULL DEFAULT 0,
  learned_at INTEGER NOT NULL,
  last_used_at INTEGER,
  PRIMARY KEY (host, pattern_type)
);
CREATE TABLE IF NOT EXISTS link_index (
  url TEXT PRIMARY KEY,                -- CADA enlace aprendido queda indexado en el celular
  host TEXT,
  kind TEXT,                           -- episode_page | serie_page | player_embed | media
  title TEXT,
  anilist_id INTEGER,                  -- v7.1: identidad del anime (mismo anime, cualquier nombre)
  episode_ref TEXT,                    -- "titulo::s1e5"
  idioma TEXT,
  resolved INTEGER NOT NULL DEFAULT 0, -- ¿ya dio vídeo reproducible?
  via TEXT,                            -- qué patrón lo resolvió
  discovered_at INTEGER NOT NULL,
  hit_count INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_sources_ep ON sources(episode_id);
CREATE INDEX IF NOT EXISTS idx_events_search ON search_events(search_id, seq);
CREATE INDEX IF NOT EXISTS idx_link_host ON link_index(host);
`);

// migración v7.1: anilist_id en link_index (identidad del anime para reutilizar
// lo aprendido aunque el usuario lo llame por otro nombre)
try {
  db.exec('ALTER TABLE link_index ADD COLUMN anilist_id INTEGER');
} catch (_) { /* ya existe */ }
try {
  db.exec('CREATE INDEX IF NOT EXISTS idx_link_anilist ON link_index(anilist_id)');
} catch (_) { }

const now = () => Date.now();

// ---------------- catálogo ----------------
function upsertCatalog(item) {
  db.prepare(`INSERT INTO catalog (external_id, source, kind, title, title_native, aliases, year, episodes, genres, synopsis, poster_url, fetched_at, ttl_until)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(external_id) DO UPDATE SET title=excluded.title, title_native=excluded.title_native, aliases=excluded.aliases,
      year=excluded.year, episodes=excluded.episodes, genres=excluded.genres, synopsis=excluded.synopsis,
      poster_url=excluded.poster_url, fetched_at=excluded.fetched_at, ttl_until=excluded.ttl_until`)
    .run(item.external_id, item.source, item.kind || 'anime', item.title, item.title_native || null,
      JSON.stringify(item.aliases || []), item.year || null, item.episodes || null,
      JSON.stringify(item.genres || []), item.synopsis || null, item.poster_url || null, now(), now() + (item.ttl_ms || 24 * 3600e3));
  const row = db.prepare('SELECT id FROM catalog WHERE external_id=?').get(item.external_id);
  if (item.episodesList && item.episodesList.length) {
    const ins = db.prepare('INSERT OR IGNORE INTO episodes (content_id, season, episode, episode_abs, external_ref, title) VALUES (?,?,?,?,?,?)');
    for (const e of item.episodesList) ins.run(row.id, e.season, e.episode, e.episode_abs ?? null, e.external_ref ?? null, e.title ?? null);
  }
  return row.id;
}
function catalogByExternal(external_id) { return db.prepare('SELECT * FROM catalog WHERE external_id=?').get(external_id); }
function catalogById(id) { return db.prepare('SELECT * FROM catalog WHERE id=?').get(id); }
function catalogFresh(external_id) {
  const r = db.prepare('SELECT * FROM catalog WHERE external_id=? AND ttl_until > ?').get(external_id, now());
  return r || null;
}
function catalogPage({ q = null, kind = null, limit = 20, after = null }) {
  let sql = 'SELECT * FROM catalog WHERE 1=1'; const args = [];
  if (q) { sql += ' AND (title LIKE ? OR title_native LIKE ? OR aliases LIKE ?)'; const like = `%${q}%`; args.push(like, like, like); }
  if (kind) { sql += ' AND kind = ?'; args.push(kind); }
  if (after) { sql += ' AND id > ?'; args.push(after); }
  sql += ' ORDER BY id LIMIT ?'; args.push(limit + 1);
  const rows = db.prepare(sql).all(...args);
  const hasMore = rows.length > limit;
  const items = rows.slice(0, limit).map(rowToCatalog);
  return { items, nextCursor: hasMore ? String(rows[limit - 1].id) : null };
}
function rowToCatalog(r) {
  return { id: r.external_id, internalId: r.id, kind: r.kind, source: r.source, title: r.title, titleNative: r.title_native, aliases: JSON.parse(r.aliases || '[]'), year: r.year, episodes: r.episodes, genres: JSON.parse(r.genres || '[]'), synopsis: r.synopsis, poster: r.poster_url };
}
function episodesOf(contentInternalId) {
  return db.prepare('SELECT * FROM episodes WHERE content_id=? ORDER BY season, episode').all(contentInternalId)
    .map((e) => ({ id: `${e.external_ref || e.content_id + ':' + e.season + ':' + e.episode}`, season: e.season, episode: e.episode, episodeAbs: e.episode_abs, title: e.title, internalId: e.id }));
}

// ---------------- fuentes ----------------
function saveSource(episodeInternalId, s) {
  const cur = db.prepare('SELECT id, estado FROM sources WHERE episode_id=? AND host=? AND kind=? AND url=?').get(episodeInternalId, s.host, s.kind, s.url);
  if (cur) {
    db.prepare('UPDATE sources SET idioma=?, confianza_idioma=?, calidad=?, formato=?, headers=?, estado=?, ultima_validacion=?, expira_en=?, score=? WHERE id=?')
      .run(s.idioma, s.confianza_idioma, s.calidad || null, s.formato || null, JSON.stringify(s.headers || {}), s.estado, now(), s.expira_en || null, s.score || null, cur.id);
    return cur.id;
  }
  db.prepare(`INSERT INTO sources (episode_id, kind, url, host, conector, idioma, confianza_idioma, calidad, formato, headers, estado, ultima_validacion, expira_en, score)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(episodeInternalId, s.kind, s.url, s.host, s.conector || null, s.idioma, s.confianza_idioma, s.calidad || null, s.formato || null, JSON.stringify(s.headers || {}), s.estado, now(), s.expira_en || null, s.score ?? null);
  return db.prepare('SELECT last_insert_rowid() AS id').get().id;
}
function sourcesForEpisode(episodeInternalId) {
  return db.prepare('SELECT * FROM sources WHERE episode_id=? ORDER BY score DESC').all(episodeInternalId).map(rowToSource);
}
function rowToSource(r) {
  return { id: r.id, kind: r.kind, url: r.url, host: r.host, conector: r.conector, idioma: r.idioma, confianza_idioma: r.confianza_idioma, calidad: r.calidad, formato: r.formato, headers: JSON.parse(r.headers || '{}'), estado: r.estado, ultima_validacion: r.ultima_validacion, expira_en: r.expira_en, score: r.score };
}
function findEpisodeByRef(contentInternalId, season, episode) {
  const r = db.prepare('SELECT * FROM episodes WHERE content_id=? AND season=? AND episode=?').get(contentInternalId, season, episode);
  return r || null;
}
function getEpisode(id) { return db.prepare('SELECT * FROM episodes WHERE id=?').get(id) || null; }

// ---------------- búsquedas + eventos progresivos ----------------
function newSearch(query, idioma) {
  const searchId = 's_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  db.prepare('INSERT INTO searches (search_id, created_at, query, idioma) VALUES (?,?,?,?)').run(searchId, now(), query, idioma || 'latino');
  return searchId;
}
function finishSearch(searchId, status = 'completada') { db.prepare('UPDATE searches SET status=?, done=1 WHERE search_id=?').run(status, searchId); }
function searchMeta(searchId) { return db.prepare('SELECT * FROM searches WHERE search_id=?').get(searchId) || null; }
function pushEvent(searchId, type, payload) {
  const seq = (db.prepare('SELECT MAX(seq) AS m FROM search_events WHERE search_id=?').get(searchId).m || 0) + 1;
  db.prepare('INSERT INTO search_events (search_id, seq, at, type, payload) VALUES (?,?,?,?,?)').run(searchId, seq, now(), type, JSON.stringify(payload));
  return seq;
}
function eventsAfter(searchId, afterSeq) {
  return db.prepare('SELECT * FROM search_events WHERE search_id=? AND seq > ? ORDER BY seq').all(searchId, afterSeq || 0)
    .map((r) => ({ seq: r.seq, at: r.at, type: r.type, ...JSON.parse(r.payload) }));
}

// ---------------- salud de conectores ----------------
function recordConnector(name, { ok = false, blocked = false, ms = 0, error = null } = {}) {
  // INSERT: name, queries=1, ok, fail, blocked, total_ms, last_error, last_ok_at
  // UPSERT setters: +ok, +fail, +blocked, +total_ms, last_error, last_ok_at, avg_ms(name)
  db.prepare(`INSERT INTO connector_health (name, queries, ok, fail, blocked, total_ms, last_error, last_ok_at)
    VALUES (?, 1, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(name) DO UPDATE SET queries=queries+1, ok=ok+?, fail=fail+?, blocked=blocked+?, total_ms=total_ms+?,
      last_error=COALESCE(?, last_error), last_ok_at=COALESCE(?, last_ok_at),
      avg_ms=(SELECT total_ms*1.0/queries FROM connector_health WHERE name=?)`)
    .run(name,
      ok ? 1 : 0, ok ? 0 : 1, blocked ? 1 : 0, ms, ok ? null : error, ok ? now() : null, // INSERT
      ok ? 1 : 0, ok ? 0 : 1, blocked ? 1 : 0, ms, ok ? null : error, ok ? now() : null, // UPDATE
      name);
}
function connectorStats() {
  return db.prepare('SELECT * FROM connector_health ORDER BY queries DESC').all().map((r) => ({
    name: r.name, queries: r.queries, ok: r.ok, fail: r.fail, blocked: r.blocked, avgMs: Math.round(r.avg_ms || 0), lastError: r.last_error, lastOkAt: r.last_ok_at, breaker: { state: r.breaker_state, until: r.breaker_until },
  }));
}

// ---------------- recetas aprendidas (capa 1 dinámica) ----------------
function saveLearnedRecipe(recipe) {
  db.prepare(`INSERT INTO learned_recipes (name, base, json, learned_at, hits) VALUES (?,?,?,?,0)
    ON CONFLICT(name) DO UPDATE SET base=excluded.base, json=excluded.json, learned_at=excluded.learned_at`)
    .run(recipe.name, recipe.base, JSON.stringify(recipe), now());
  return recipe;
}
function learnedRecipes() {
  try {
    return db.prepare('SELECT json FROM learned_recipes').all().map((r) => {
      try { return JSON.parse(r.json); } catch (_) { return null; }
    }).filter(Boolean);
  } catch (_) { return []; }
}
function recordBridgeReport({ url, html_len, media }) {
  db.prepare('INSERT INTO bridge_reports (url, html_len, media, at) VALUES (?,?,?,?)')
    .run(url || null, html_len || null, media ? JSON.stringify(media) : null, now());
}

// ---------------- caché de resoluciones (v5.0) ----------------
function resolveCachePut(key, sources) {
  db.prepare('INSERT OR REPLACE INTO resolve_cache (key, sources, at) VALUES (?,?,?)')
    .run(key, JSON.stringify(sources || []), now());
}
function resolveCacheGet(key) {
  const r = db.prepare('SELECT * FROM resolve_cache WHERE key=?').get(key);
  if (!r) return null;
  let sources;
  try { sources = JSON.parse(r.sources); } catch (_) { return null; }
  return { sources, at: r.at };
}
function resolveCacheDel(key) { db.prepare('DELETE FROM resolve_cache WHERE key=?').run(key); }
function resolveCacheKeys() { return db.prepare('SELECT key FROM resolve_cache').all().map((r) => r.key); }
function resolveCacheCount() { return db.prepare('SELECT COUNT(*) AS n FROM resolve_cache').get().n; }

// ---------------- v7: conocimiento de hosts (aprendido y persistido) ----------------

/** guarda CÓMO se resolvió un host (para reusarlo la próxima vez sin descubrir de nuevo) */
function saveHostKnowledge(host, patternType, pattern, ok = true) {
  db.prepare(`INSERT INTO host_knowledge (host, pattern_type, pattern_json, success_count, fail_count, learned_at, last_used_at)
    VALUES (?,?,?,1,0,?,?)
    ON CONFLICT(host, pattern_type) DO UPDATE SET
      pattern_json=excluded.pattern_json,
      success_count=success_count+?, fail_count=fail_count+?,
      last_used_at=excluded.last_used_at`)
    .run(host, patternType, JSON.stringify(pattern), now(), now(), ok ? 1 : 0, ok ? 0 : 1);
}

/** todos los patrones conocidos de un host */
function hostKnowledge(host) {
  return db.prepare('SELECT * FROM host_knowledge WHERE host=?').all(host)
    .map((r) => { try { return { type: r.pattern_type, pattern: JSON.parse(r.pattern_json), success: r.success_count, fail: r.fail_count }; } catch (_) { return null; } })
    .filter(Boolean);
}

/** patrones de host que han funcionado (para probarlos en hosts NUEVOS parecidos) */
function allWorkingPatterns() {
  return db.prepare('SELECT * FROM host_knowledge WHERE success_count > 0 ORDER BY success_count DESC').all()
    .map((r) => { try { return { host: r.host, type: r.pattern_type, pattern: JSON.parse(r.pattern_json), success: r.success_count }; } catch (_) { return null; } })
    .filter(Boolean);
}

// ---------------- v7: índice de enlaces (CADA enlace aprendido, en el celular) ----------------

function indexLink({ url, host, kind, title, anilistId = null, episodeRef, idioma, resolved, via }) {
  if (!url) return;
  db.prepare(`INSERT INTO link_index (url, host, kind, title, anilist_id, episode_ref, idioma, resolved, via, discovered_at, hit_count)
    VALUES (?,?,?,?,?,?,?,?,?,?,0)
    ON CONFLICT(url) DO UPDATE SET
      kind=COALESCE(excluded.kind, kind), title=COALESCE(excluded.title, title),
      anilist_id=COALESCE(excluded.anilist_id, anilist_id),
      idioma=COALESCE(excluded.idioma, idioma),
      resolved=MAX(resolved, excluded.resolved),
      via=COALESCE(excluded.via, via), hit_count=hit_count+1`)
    .run(url, host || null, kind || null, title || null, anilistId || null, episodeRef || null, idioma || null, resolved ? 1 : 0, via || null, now());
}

/** busca en el índice por título (fuzzy LIKE) + referencia de capítulo */
function findIndexedLinks(title, { season, episode, anilistId = null, limit = 8 } = {}) {
  // v7.1: si hay AniList ID, busca por IDENTIDAD del anime (mismo anime con
  // cualquier nombre: «Frieren» reutiliza lo aprendido de «Sousou no
  // Frieren»); si no, por parecido de título como antes.
  let rows;
  if (anilistId) {
    rows = db.prepare(
      `SELECT * FROM link_index WHERE anilist_id = ? ORDER BY resolved DESC, hit_count DESC, discovered_at DESC LIMIT ?`
    ).all(anilistId, limit * 3);
  } else {
    const like = `%${String(title || '').replace(/\s+/g, '%')}%`;
    rows = db.prepare(
      `SELECT * FROM link_index WHERE (title LIKE ? OR episode_ref LIKE ?) ORDER BY resolved DESC, hit_count DESC, discovered_at DESC LIMIT ?`
    ).all(like, like, limit * 3);
  }
  const want = [];
  for (const r of rows) {
    if (season != null && episode != null && r.episode_ref) {
      // coincide el capítulo exacto o la página de la serie (episode_ref null = portada)
      const m = r.episode_ref.match(/s(\d+)e(\d+)/i);
      if (m && (+m[1] !== +season || +m[2] !== +episode)) continue;
    }
    want.push(r);
    if (want.length >= limit) break;
  }
  return want.map((r) => ({ url: r.url, host: r.host, kind: r.kind, title: r.title, anilistId: r.anilist_id || null, episodeRef: r.episode_ref, idioma: r.idioma, resolved: !!r.resolved, via: r.via }));
}

function linkIndexStats() {
  const total = db.prepare('SELECT COUNT(*) AS n FROM link_index').get().n;
  const resolved = db.prepare('SELECT COUNT(*) AS n FROM link_index WHERE resolved=1').get().n;
  const hosts = db.prepare('SELECT host, COUNT(*) AS n, SUM(resolved) AS ok FROM link_index GROUP BY host ORDER BY n DESC LIMIT 30').all();
  const patterns = db.prepare('SELECT COUNT(*) AS n FROM host_knowledge').get().n;
  return { total, resolved, patterns, hosts: hosts.map((h) => ({ host: h.host, links: h.n, resueltos: h.ok || 0 })) };
}

module.exports = {
  DB_PATH, now, rawDb: db,
  upsertCatalog, catalogByExternal, catalogById, catalogFresh, catalogPage, episodesOf,
  saveSource, sourcesForEpisode, findEpisodeByRef, getEpisode,
  newSearch, finishSearch, searchMeta, pushEvent, eventsAfter,
  recordConnector, connectorStats, saveLearnedRecipe, learnedRecipes, recordBridgeReport,
  resolveCachePut, resolveCacheGet, resolveCacheDel, resolveCacheKeys, resolveCacheCount,
  saveHostKnowledge, hostKnowledge, allWorkingPatterns,
  indexLink, findIndexedLinks, linkIndexStats,
};
