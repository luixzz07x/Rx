/**
 * * RxPro Server v9.0 — «resuelve el capítulo reproducible» (MOTOR ADAPTIVO
 * + CATÁLOGO LOCAL + SESIÓN +18). Termux-first (IP del teléfono pasa
 * bloqueos a datacenter). SQLite local, dependencias npm reales.
 *
 * ARQUITECTURA v5.0: el servidor NO transmite NI un byte de vídeo.
 * Solo RESUELVE: encuentra la URL reproducible + los headers que el CDN
 * exige y se los entrega a la app. LA APP TRANSMITE EL VÍDEO ELLA MISMA
 * con su LocalProxy interno (127.0.0.1 dentro del teléfono), inyectando
 * Referer/UA/Range directamente al CDN. El servidor manda, como mucho,
 * JSON pequeño con URLs y hints.
 *
 * v8: el servidor TAMBIÉN tiene su propio catálogo local (crece solo con el
 * crawler) y su página web: LA RAÍZ / ES LA WEB (v9; el JSON de arranque
 * sigue en /?json=1). Sesiones +18 con verificación de edad real (v9).
 *
 * API /api/v1 (auth X-Api-Key opcional):
 *   GET  /                                   LA WEB del catálogo (v9; JSON en /?json=1)
 *   GET  /api/v1/health                      estado + versión + DB + catálogo + adultos
 *   GET  /api/v1/openapi.json                 OpenAPI 3.1 completo (22 rutas)
 *   ---- sesión +18 (v9, protección de menores) ----
 *   POST /api/v1/adult/verify                {nacimiento, confirma} → token (24 h)
 *   GET  /api/v1/adult/status                estado del subsistema +18
 *   POST /api/v1/adult/logout                cierra la sesión +18
 *   ---- catálogo local (v8/v9, instantáneo: SQLite) ----
 *   GET  /api/v1/catalog/sections            secciones (animes, pelis, series, dramas, hentai…)
 *   GET  /api/v1/catalog/section/:slug      títulos (paginado ?page=; +18 exige sesión)
 *   GET  /api/v1/catalog/search?q=           búsqueda local (sin +18 sin sesión)
 *   GET  /api/v1/catalog/title/:anilistId    ficha completa (+18 exige sesión)
 *   GET  /api/v1/catalog/trending            tendencias locales
 *   GET  /api/v1/catalog/random              «¿qué veo hoy?» (v9)
 *   GET  /api/v1/catalog/stats               estadísticas del catálogo
 *   ---- motor de búsqueda ----
 *   POST /api/v1/sources/search              {title,season,episode,idioma,kind} → searchId
 *                                             kind:"hentai"/adult:true exige sesión +18 (v9)
 *   GET  /api/v1/sources/search/:id/events   eventos progresivos (polling ?after=)
 *   GET  /api/v1/sources/search/:id/events/stream   SSE
 *   POST /api/v1/sources/analyze             URLs pegadas → medios validados
 *   POST /api/v1/sources/resolve             re-resolver embed/URL caducada
 *   GET  /api/v1/sources/hints?url=          headers que la app debe inyectar
 *   POST /api/v1/playback/report             la app reporta: fuente murió / funcionó
 *   POST /api/v1/bridge/report               puente móvil: medios/HTML con red del teléfono
 *   POST /api/v1/bridge/fetch                pedir al móvil que baje una página (devuelve job)
 *   GET  /api/v1/sources/status              salud de fuentes/motores + hosts (medido)
 *   GET  /api/v1/diagnostics                 tiempos reales por fuente (benchmark)
 *   POST /api/v1/diagnostics/benchmark       mide 3 capítulos y guarda el reporte
 *
 * v9 — anti-anuncios (redes publicitarias descartadas antes de gastar una
 * petición), reproductor web en cada ficha («Buscar capítulo» reproduce en el
 * navegador), alias latinos como variantes de búsqueda, descubrimiento de
 * URLs construidas en JS (players SPA), semillas +18 solo con sesión válida.
 */
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const VERSION = "9.3.0";
const APP_MIN_VERSION = "7.1.0";
const PORT = process.env.PORT || 8787;
const API_KEY = process.env.RXPRO_API_KEY || null;
const ENV = process.env.RXPRO_ENV || (process.env.TERMUX_VERSION ? 'termux' : 'local');

const db = require('./lib/db');
const engine = require('./lib/engine');
const lc = require('./lib/localcatalog');
const grower = require('./lib/grower');
const webui = require('./lib/webui');
const arsenal = require('./lib/arsenal');
const adult = require('./lib/adult');
const analyze = require('./lib/analyze');
const recipes = require('./lib/recipes');
const websearch = require('./lib/websearch');
const hosts = require('./connectors/hosts');
const hints = require('./lib/hints');
const hostHealth = require('./lib/hostHealth');
const resolveCache = require('./lib/resolveCache');
const { validateMedia, kindOfUrl } = require('./lib/validate');
const { fixTitle } = require('./lib/titlefix');

// ---------------------------------------------------------------------------
// utilidades
// ---------------------------------------------------------------------------
const rid = () => 'req_' + crypto.randomBytes(8).toString('hex');
function json(res, status, obj, extraHeaders = {}) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Request-Id': res.reqId, ...extraHeaders });
  res.end(body);
}
function fail(res, status, code, message, retryable, details) { json(res, status, { error: { code, message, retryable: !!retryable, details: details || null } }); }
const readBody = (req) => new Promise((r) => { let b = ''; req.on('data', (c) => { if (b.length < 500000) b += c; }); req.on('end', () => { try { r(JSON.parse(b || '{}')); } catch (_) { r({}); } }); req.on('error', () => r({})); });
/** v9: lee un formulario HTML (application/x-www-form-urlencoded) */
const readForm = (req) => new Promise((r) => { let b = ''; req.on('data', (c) => { if (b.length < 100000) b += c; }); req.on('end', () => { const out = {}; try { for (const [k, v] of new URLSearchParams(b)) out[k] = v; } catch (_) { } r(out); }); req.on('error', () => r({})); });

// rate limit por IP: 120 req/min
const rl = new Map();
function rateLimited(ip) {
  const now = Date.now();
  const win = rl.get(ip) || { n: 0, t: now };
  if (now - win.t > 60000) { win.n = 0; win.t = now; }
  win.n++;
  rl.set(ip, win);
  return win.n > 120;
}

function isPrivateHost(host) {
  const h = (host || '').split(':')[0];
  if (!h) return true;
  if (/^(localhost|127\.|10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.|169\.254\.|0\.0\.0\.0|100\.6[4-9]\.|100\.[7-9]\d\.|100\.1[01]\d\.|100\.12[0-7]\.)/.test(h)) return true;
  if (/^\[?::1\]?$/.test(h)) return true;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(h)) {
    const p = h.split('.').map(Number);
    if (p[0] === 127 || p[0] === 10 || (p[0] === 192 && p[1] === 168) || (p[0] === 172 && p[1] >= 16 && p[1] <= 31) || (p[0] === 169 && p[1] === 254) || (p[0] === 100 && p[1] >= 64 && p[1] <= 127)) return true;
  }
  if (['metadata.google.internal', '169.254.169.254'].includes(h)) return true;
  return false;
}
const safeUrl = (u) => { try { const x = new URL(String(u)); return /^https?:$/.test(x.protocol) && !isPrivateHost(x.hostname) ? x.href : null; } catch (_) { return null; } };

/** añade hint + salud a cada fuente «disponible» (la app transmite sola) */
function decorateSource(s) {
  if (s.estado !== 'disponible') return s;
  const h = hints.forUrl(s.url, s.headers || {});
  return {
    ...s,
    headers: h,                     // { referer, origin, userAgent, cookies }
    host_salud: hostHealth.penalty(safeHost(s.url)) ? 'degradado' : 'sano',
  };
}
const safeHost = (u) => { try { return new URL(String(u)).hostname; } catch (_) { return ''; } };

// ---------------------------------------------------------------------------
// OpenAPI 3.1 (completo; también en docs/openapi.yaml)
// ---------------------------------------------------------------------------
const OPENAPI_PATH = path.join(__dirname, 'docs-openapi.yaml');
function openapiJson() {
  if (openapiJson._c && Date.now() - openapiJson._t < 60000) return openapiJson._c;
  let spec = null;
  try { spec = JSON.parse(fs.readFileSync(path.join(__dirname, 'docs-openapi.json'), 'utf8')); } catch (_) { }
  if (!spec) {
    spec = {
      openapi: '3.1.0',
      info: { title: 'RxPro Server', version: VERSION, summary: 'Resuelve el capítulo reproducible. El catálogo vive en la app. La app transmite el vídeo ella misma.' },
      servers: [{ url: '/' }],
      components: { securitySchemes: { apiKey: { type: 'apiKey', in: 'header', name: 'X-Api-Key' } } },
      paths: {},
    };
  }
  openapiJson._c = spec; openapiJson._t = Date.now();
  return spec;
}

// ---------------------------------------------------------------------------
// búsqueda asíncrona con eventos + caché de resoluciones (v5.0)
// ---------------------------------------------------------------------------
async function runSearch(searchId, { title, season, episode, idioma, kind, serverTag, fresh, allowAdult = false }) {
  // v7: el engine emite «sources» ANTES de «done» (la app cierra el polling
  // al ver done). Aquí se intercepta para decorar cada fuente con el hint de
  // headers del CDN antes de persistirla en el stream de eventos.
  const push = (type, payload) => {
    if (type === 'sources' && payload && Array.isArray(payload.sources)) {
      // v7.1: los embeds solo_web de páginas CONFIRMADAS del anime pedido
      // también se entregan (la app los abre con su WebView y SU red: es lo
      // que garantiza «encontrar cada anime sin importar dónde está» cuando el
      // servidor no puede validar el CDN). Orden: disponibles primero.
      const disp = payload.sources.filter((s) => s && s.estado === 'disponible').map(decorateSource);
      const web = payload.sources.filter((s) => s && s.estado === 'solo_web').slice(0, 4);
      payload = { ...payload, sources: [...disp, ...web], total_disponibles: disp.length };
    }
    db.pushEvent(searchId, type, { ...payload, ...(serverTag ? { servidor: serverTag } : {}) });
  };
  const t0 = Date.now();
  try {
    const key = resolveCache.keyOf({ title, season, episode, idioma });

    // ---- v5.0: caché de resoluciones (stale-while-revalidate) ----
    if (!fresh) {
      const hit = resolveCache.lookup(key);
      if (hit && hit.sources.length) {
        push('etapa', { etapa: 'cache_resoluciones', nota: hit.stale ? 'revalidando en segundo plano' : 'resolucion reciente' });
        const decorated = hit.sources.map(decorateSource);
        push('sources', { sources: decorated, desde_cache: true, stale: hit.stale, ageSec: hit.ageSec });
        push('done', {
          total: hit.sources.length, ms_total: Date.now() - t0, desde_cache: true, stale: hit.stale,
          ranking: 'idioma_pedido_confirmado > probable > otros > calidad',
          aviso_idioma: avisoIdioma(hit.sources, idioma),
        });
        db.finishSearch(searchId, 'completada');
        // SWR: si stale, re-resolver en segundo plano para la próxima
        if (hit.stale) {
          revalidateInBackground(key, { title, season, episode, idioma, kind, allowAdult }).catch(() => { });
        }
        return;
      }
    }

    const { sources } = await engine.searchEpisode({ title, season, episode, idioma, kind, allowAdult }, push);
    // registrar salud de hosts (para penalizar hosts caídos en el ranking futuro)
    for (const s of sources) {
      if (s.host) hostHealth.record(s.host, s.estado === 'disponible');
    }
    resolveCache.store(key, sources);   // guardar también solo_web para no repetir trabajo

    // guardar en el índice las fuentes validadas (para la próxima)
    try {
      const fix = await fixTitle(title);
      if (fix.anilist) {
        const catId = db.upsertCatalog({ external_id: `anilist:${fix.anilist.id}`, source: 'anilist', kind: 'anime', title: fix.anilist.title, aliases: fix.anilist.synonyms, year: fix.anilist.year, episodes: fix.anilist.episodes });
        let epId = (db.findEpisodeByRef(catId, season, episode) || {}).id;
        if (!epId) {
          db.upsertCatalog({ external_id: `anilist:${fix.anilist.id}`, source: 'anilist', kind: 'anime', title: fix.anilist.title, episodesList: [{ season, episode }] });
          epId = (db.findEpisodeByRef(catId, season, episode) || {}).id;
        }
        if (epId) for (const s of sources.filter((x) => x.estado === 'disponible')) db.saveSource(epId, s);
      }
    } catch (_) { /* el índice es best-effort */ }
    db.finishSearch(searchId, 'completada');
  } catch (e) {
    push('error', { message: String(e && e.message || e) });
    db.finishSearch(searchId, 'error');
  }
}

/** revalidación en segundo plano (stale-while-revalidate) */
async function revalidateInBackground(key, { title, season, episode, idioma, kind, allowAdult }) {
  const { sources } = await engine.searchEpisode({ title, season, episode, idioma, kind, allowAdult }, () => { });
  if (sources && sources.length) resolveCache.store(key, sources);
}

function avisoIdioma(sources, idioma) {
  const confirmado = sources.some((s) => s.estado === 'disponible' && s.idioma === idioma && s.confianza_idioma === 'confirmado');
  return confirmado ? null : `${idioma} no confirmado; resultados etiquetados con su idioma real`;
}

// benchmark: 3 capítulos fijos, mide tiempos por fuente y total
async function runBenchmark(serverTag) {
  const casos = [
    { title: 'That Time I Got Reincarnated as a Slime', season: 1, episode: 5, idioma: 'latino' },
    { title: 'Rent a Girlfriend', season: 1, episode: 1, idioma: 'latino' },
    { title: 'Frieren: Beyond Journey\'s End', season: 1, episode: 1, idioma: 'latino' },
  ];
  const out = { servidor: serverTag || ENV, at: new Date().toISOString(), casos: [] };
  for (const c of casos) {
    const t0 = Date.now();
    const events = [];
    const { sources } = await engine.searchEpisode(c, (type, payload) => events.push({ type, ...payload }));
    const coverage = events.filter((e) => e.type === 'coverage');
    out.casos.push({
      titulo: c.title, capitulo: `${c.season}x${c.episode}`,
      ms_total: Date.now() - t0,
      fuentes_validadas: sources.filter((s) => s.estado === 'disponible').length,
      solo_web: sources.filter((s) => s.estado === 'solo_web').length,
      detalle_ms: coverage.filter((e) => e.ms != null).map((e) => ({ fuente: e.recipe || e.fuente || e.engine || e.paso, ms: e.ms, ok: e.ok, paso_fallo: e.paso || null })),
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// router
// ---------------------------------------------------------------------------
const pendingBridge = {};

const server = http.createServer(async (req, res) => {
  res.reqId = rid();
  const u = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const p = u.pathname;
  const ip = req.socket.remoteAddress || 'x';

  if (rateLimited(ip)) return fail(res, 429, 'rate_limit', 'Demasiadas solicitudes (120/min)', true, { retryAfter: 60 });

  try {
    // ---- públicos ----
    // v9: LA RAÍZ ES LA WEB DEL SERVIDOR. Antes devolvía un JSON y al abrir
    // «http://<ip-del-teléfono>:8787» desde la red solo se veía eso y nada
    // más. Ahora la raíz ES la página del catálogo (el JSON sigue en /?json=1
    // y en /api/v1/health, que es lo que la app lee).
    if (req.method === 'GET' && (p === '/' || p === '/index.html')) {
      if (u.searchParams.get('json') === '1') {
        return json(res, 200, { service: 'rxpro-server', version: VERSION, env: ENV, api: '/api/v1/health', web: '/web', nota: 'La raíz es la web del catálogo; la API vive en /api/v1. Catálogo local + crawler que crece solo.' });
      }
      const adultOk = adult.sessionValid(adult.tokenFromRequest(req));
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Request-Id': res.reqId });
      return res.end(webui.render('/', { adultOk }));
    }
    // ---- v8: LA WEB DEL SERVIDOR (catálogo navegable, sin auth: es la
    // «página de anime/películas/series/dramas» del usuario, abrible desde
    // el navegador del teléfono) ----
    // búsqueda de la web (GET con ?q=) — ANTES del catch /web para que lea el query
    if (req.method === 'GET' && p === '/web/busqueda') {
      const q = (u.searchParams.get('q') || '').trim();
      const adultOk = adult.sessionValid(adult.tokenFromRequest(req));
      const html = webui.viewSearch(q, { adultOk });
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end(html);
    }
    // ---- v9: verificación de edad de la WEB (form POST) ----
    if (req.method === 'POST' && p === '/web/adult/verify') {
      const b = await readForm(req);
      const next = typeof b.next === 'string' && b.next.startsWith('/web') ? b.next : '/web/hentai';
      const r = adult.verify({ nacimiento: b.nacimiento, confirma: b.confirma === '1' || b.confirma === 'on' || b.confirma === 'true', ip, userAgent: req.headers['user-agent'] });
      if (!r.ok) {
        const html = webui.viewAdultGate(r.motivo, next);
        res.writeHead(403, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        return res.end(html);
      }
      res.writeHead(303, { 'Set-Cookie': adult.cookieHeader(r.token, Math.floor((r.expiresAt - Date.now()) / 1000)), Location: next });
      return res.end();
    }
    if (req.method === 'GET' && p === '/web/adult/logout') {
      const token = adult.tokenFromRequest(req);
      adult.revoke(token);
      res.writeHead(303, { 'Set-Cookie': `${adult.COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`, Location: '/web' });
      return res.end();
    }
    if (req.method === 'GET' && (p === '/web' || p.startsWith('/web/'))) {
      const adultOk = adult.sessionValid(adult.tokenFromRequest(req));
      const page = Math.max(1, parseInt(u.searchParams.get('page') || '1', 10) || 1);
      const html = webui.render(p, { adultOk, page });
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Request-Id': res.reqId });
      return res.end(html);
    }
    // ---- v9: API DE LA SESIÓN +18 (protección contra menores) ----
    if (req.method === 'GET' && p === '/api/v1/adult/status') {
      return json(res, 200, adult.stats());
    }
    // v9.1: el modo +18 viene DESACTIVADO; la app lo activa/desactiva desde
    // sus configuraciones con este endpoint (persistido en la DB del teléfono)
    if (req.method === 'POST' && p === '/api/v1/adult/settings') {
      const b = await readBody(req);
      if (typeof b.habilitar !== 'boolean') return fail(res, 400, 'falta_habilitar', 'Manda {"habilitar": true|false}', false, null);
      const nuevo = adult.setHabilitado(b.habilitar);
      return json(res, 200, {
        ok: true, habilitado: nuevo,
        nota: b.habilitar ? 'Modo +18 activado: los vídeos adultos requieren verificación de edad (POST /api/v1/adult/verify).' : 'Modo +18 desactivado: toda la sección y las sesiones +18 se cerraron.',
      });
    }
    if (req.method === 'POST' && p === '/api/v1/adult/verify') {
      const b = await readBody(req);
      const r = adult.verify({ nacimiento: b.nacimiento, confirma: !!b.confirma, ip, userAgent: req.headers['user-agent'] });
      if (!r.ok) return fail(res, 403, r.error, r.motivo, r.error === 'demasiados_intentos', null);
      return json(res, 200, {
        ok: true, token: r.token, expira_en_ms: r.expiresAt - Date.now(),
        instruccion: 'Manda el token en cada petición adulta: header X-Adult-Token (o cookie rx18 en la web)',
      });
    }
    if (req.method === 'POST' && p === '/api/v1/adult/logout') {
      const n = adult.revoke(adult.tokenFromRequest(req));
      return json(res, 200, { ok: true, sesiones_cerradas: n });
    }
    // ---- v8: API DEL CATÁLOGO para la app (instantánea: SQLite local) ----
    if (req.method === 'GET' && p === '/api/v1/catalog/sections') {
      return json(res, 200, {
        secciones: lc.sections()
          .filter((s) => !s.adult || adult.habilitado())   // v9.1: la sección +18 no se lista desactivada
          .map((s) => ({ ...s, requiere_sesion_adulta: !!s.adult })),
        adultos_habilitado: adult.habilitado(),
        nota_adultos: adult.habilitado() ? 'Sección +18 activa: exige verificación de edad' : 'Modo +18 desactivado por defecto: actívalo con POST /api/v1/adult/settings {"habilitar":true}',
      });
    }
    if (req.method === 'GET' && p === '/api/v1/catalog/stats') {
      return json(res, 200, { stats: lc.stats(), version: VERSION });
    }
    if (req.method === 'GET' && p === '/api/v1/catalog/trending') {
      return json(res, 200, { trending: lc.trending(+(u.searchParams.get('limit') || 12)) });
    }
    // v9: «¿qué veo hoy?» — un título al azar. Respeta la sesión +18: sin
    // verificar jamás sale contenido adulto, ni siquiera al azar.
    const rndM = p.match(/^\/api\/v1\/catalog\/random\/?$/);
    if (req.method === 'GET' && rndM) {
      const kind = u.searchParams.get('kind') || null;
      if (kind && !['anime', 'movie', 'series', 'drama'].includes(kind)) return fail(res, 400, 'kind_invalido', 'kind debe ser anime|movie|series|drama', false, null);
      const includeAdult = kind === null && adult.sessionValid(adult.tokenFromRequest(req));
      const item = lc.randomEntry(kind, { includeAdult });
      if (!item) return json(res, 200, { item: null, nota: 'catálogo aún vacío' });
      return json(res, 200, { item, url_web: item.anilistId ? `/web/titulo/${item.anilistId}` : null });
    }
    const secM = p.match(/^\/api\/v1\/catalog\/section\/([a-z_]+)$/);
    if (req.method === 'GET' && secM) {
      const sec = lc.sections().find((x) => x.slug === secM[1]);
      // v9.1: secciones +18 → primero ¿está el modo activado?, luego ¿hay sesión?
      if (sec && sec.adult) {
        if (!adult.habilitado()) {
          return fail(res, 403, 'adultos_desactivado', 'El modo +18 está desactivado en este servidor. Actívalo en las configuraciones de la app (POST /api/v1/adult/settings) o arranca con RXPRO_ADULT_ENABLED=true.', false, { como_activarlo: '/api/v1/adult/settings' });
        }
        if (!adult.sessionValid(adult.tokenFromRequest(req))) {
          return fail(res, 403, 'adult_session_requerida', 'Esta sección es +18: verifica tu edad primero (POST /api/v1/adult/verify {nacimiento, confirma} → X-Adult-Token)', false, { como_verificarse: '/api/v1/adult/verify' });
        }
      }
      const page = Math.max(1, parseInt(u.searchParams.get('page') || '1', 10) || 1);
      const d = webui.sectionData(secM[1], { page });
      if (!d) return fail(res, 404, 'seccion_no_existe', 'Esa sección no existe', false, null);
      return json(res, 200, { ...d, por_pagina: webui.PER_PAGE });
    }
    const catSearch = p.match(/^\/api\/v1\/catalog\/search\/?$/);
    if (req.method === 'GET' && catSearch) {
      const q = (u.searchParams.get('q') || '').trim();
      if (!q) return fail(res, 400, 'falta_q', 'Falta ?q=', false, null);
      const t0 = Date.now();
      // v9: los títulos +18 solo aparecen con sesión adulta válida
      const includeAdult = adult.sessionValid(adult.tokenFromRequest(req));
      const resultados = lc.searchLocal(q, { limit: +(u.searchParams.get('limit') || 15), includeAdult });
      return json(res, 200, { q, resultados, ms: Date.now() - t0, origen: 'catalogo_local', incluye_adultos: includeAdult });
    }
    const titM = p.match(/^\/api\/v1\/catalog\/title\/(\d+)$/);
    if (req.method === 'GET' && titM) {
      // v9.1: ficha adulta → 403 si el modo está desactivado o falta sesión
      const entry = lc.entryByAnilist(+titM[1]);
      if (entry && entry.isAdult && !adult.habilitado()) {
        return fail(res, 403, 'adultos_desactivado', 'El modo +18 está desactivado en este servidor. Actívalo en las configuraciones de la app (POST /api/v1/adult/settings).', false, { como_activarlo: '/api/v1/adult/settings' });
      }
      if (entry && entry.isAdult && !adult.sessionValid(adult.tokenFromRequest(req))) {
        return fail(res, 403, 'adult_session_requerida', 'Este título es +18: verifica tu edad primero (POST /api/v1/adult/verify)', false, { como_verificarse: '/api/v1/adult/verify' });
      }
      const d = webui.detailData(+titM[1]);
      if (!d) return fail(res, 404, 'titulo_no_existe', 'No está en el catálogo local', false, null);
      return json(res, 200, d);
    }
    if (req.method === 'GET' && p === '/api/v1/crawler/status') {
      return json(res, 200, grower.status());
    }
    if (req.method === 'POST' && p === '/api/v1/crawler/tick') {
      const r = await grower.tick();
      return json(res, 200, r || { ocupado: true });
    }
    // ---- v9.3 ARSENAL: el estado de las ~160 semillas (sonda de salud) ----
    if (req.method === 'GET' && (p === '/api/v1/arsenal' || p === '/api/v1/arsenal/status')) {
      return json(res, 200, arsenal.status());
    }
    if (req.method === 'POST' && p === '/api/v1/arsenal/probe') {
      const r = await arsenal.probe({ force: true });
      return json(res, 200, r);
    }
    if (p === '/health' || p === '/api/v1/health' || p === '/api/v1/version') {
      const cat = require('./lib/catalog');
      return json(res, 200, {
        status: 'ok', service: 'rxpro-server', version: VERSION, app_min: APP_MIN_VERSION,
        env: ENV, uptime: Math.floor(process.uptime()),
        despertando: false, // Termux no se duerme (wake lock); campo por compatibilidad de la app
        timestamp: new Date().toISOString(),
        db: fs.existsSync(db.DB_PATH) ? 'sqlite_ok' : 'sin_db',
        cache_resoluciones: db.resolveCacheCount(),
        fuentes: cat.count().total,   // v7.1: 76 fuentes cargadas al arranque
        catalogo: lc.stats().titulos,
        adultos: { habilitado: adult.habilitado(), activo_para_esta_peticion: adult.sessionValid(adult.tokenFromRequest(req)) },
      });
    }
    if (p === '/api/v1/openapi.json' || p === '/api/v1/openapi.yaml') {
      const spec = openapiJson();
      if (p.endsWith('.yaml') && fs.existsSync(OPENAPI_PATH)) {
        res.writeHead(200, { 'Content-Type': 'text/yaml; charset=utf-8' });
        return res.end(fs.readFileSync(OPENAPI_PATH, 'utf8'));
      }
      return json(res, 200, spec);
    }

    // ---- auth ----
    if (API_KEY && req.headers['x-api-key'] !== API_KEY) {
      return fail(res, 401, 'no_autorizado', 'Falta o es inválida la cabecera X-Api-Key', false, { hint: 'X-Api-Key' });
    }

    // ---- Opción B: búsqueda de capítulo ----
    if (req.method === 'POST' && p === '/api/v1/sources/search') {
      const b = await readBody(req);
      if (!b.title) return fail(res, 400, 'falta_title', 'Falta el título', false, null);
      // v9: buscar hentai (o con flag adulto) exige sesión +18 verificada.
      // Un usuario menor puede enviar kind:'hentai' desde la app: se le niega
      // aquí, antes de tocar el motor.
      const wantAdult = b.kind === 'hentai' || b.adult === true;
      const allowAdult = wantAdult && adult.sessionValid(adult.tokenFromRequest(req));
      if (wantAdult && !allowAdult) {
        // dos casos distintos: modo desactivado (se activa en configuraciones)
        // o activado pero sin verificación de edad
        if (!adult.habilitado()) {
          return fail(res, 403, 'adultos_desactivado', 'El modo +18 está desactivado en este servidor. Actívalo en las configuraciones de la app (POST /api/v1/adult/settings) o arranca con RXPRO_ADULT_ENABLED=true.', false, { como_activarlo: '/api/v1/adult/settings' });
        }
        return fail(res, 403, 'adult_session_requerida', 'La búsqueda de contenido +18 requiere sesión adulta verificada: POST /api/v1/adult/verify {nacimiento, confirma} y luego header X-Adult-Token', false, { como_verificarse: '/api/v1/adult/verify' });
      }
      const searchId = db.newSearch(b.title, b.idioma || 'latino');
      runSearch(searchId, {
        title: b.title, season: +b.season || 1, episode: +b.episode || 1,
        idioma: b.idioma || 'latino', kind: b.kind || null, serverTag: b.serverTag || null, fresh: !!b.fresh, allowAdult,
      }); // sin await: progresivo
      return json(res, 202, {
        searchId,
        eventos: `/api/v1/sources/search/${searchId}/events?after=0`,
        sse: `/api/v1/sources/search/${searchId}/events/stream`,
        nota: 'polling cada 1s o SSE',
      });
    }
    const evMatch = p.match(/^\/api\/v1\/sources\/search\/([^/]+)\/events$/);
    if (req.method === 'GET' && evMatch) {
      const meta = db.searchMeta(evMatch[1]);
      if (!meta) return fail(res, 404, 'busqueda_no_existe', 'searchId no encontrado', false, null);
      const after = +(u.searchParams.get('after') || 0);
      const events = db.eventsAfter(evMatch[1], after);
      return json(res, 200, { searchId: evMatch[1], status: meta.status, done: !!meta.done, events, nextAfter: events.length ? events[events.length - 1].seq : after });
    }
    const sseMatch = p.match(/^\/api\/v1\/sources\/search\/([^/]+)\/events\/stream$/);
    if (req.method === 'GET' && sseMatch) {
      const meta = db.searchMeta(sseMatch[1]);
      if (!meta) return fail(res, 404, 'busqueda_no_existe', 'searchId no encontrado', false, null);
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', 'X-Request-Id': res.reqId, Connection: 'keep-alive' });
      let last = 0;
      const tick = setInterval(() => {
        const evs = db.eventsAfter(sseMatch[1], last);
        for (const e of evs) { res.write(`id: ${e.seq}\nevent: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`); last = e.seq; }
        const m = db.searchMeta(sseMatch[1]);
        if (m && m.done) { res.write('event: end\ndata: {}\n\n'); clearInterval(tick); res.end(); }
      }, 700);
      req.on('close', () => clearInterval(tick));
      return;
    }

    // ---- Opción A: analizar URLs pegadas ----
    if (req.method === 'POST' && p === '/api/v1/sources/analyze') {
      const b = await readBody(req);
      const urls = Array.isArray(b.urls) ? b.urls : b.url ? [b.url] : null;
      if (!urls) return fail(res, 400, 'falta_urls', 'Envía url o urls[]', false, null);
      const priv = urls.map((x) => { try { return isPrivateHost(new URL(String(x)).hostname); } catch (_) { return false; } });
      if (priv.length && priv.every(Boolean)) {
        const firstHost = (() => { try { return new URL(String(urls[0])).hostname; } catch (_) { return 'todas'; } })();
        return fail(res, 403, 'ssrf_bloqueado', 'Todas las URLs apuntan a redes privadas o localhost', false, { host: firstHost });
      }
      const allowed = urls.filter((x) => !(() => { try { return isPrivateHost(new URL(String(x)).hostname); } catch (_) { return false; } })());
      const out = await analyze.analyzeUrls(allowed, { idioma: b.idioma || 'latino', season: b.season || null, episode: b.episode || null });
      // v5.0: cada medio validado sale con su hint de headers (la app transmite sola)
      for (const r of out) {
        const m = r.media || (r.media_lista && r.media_lista.find((x) => !x.solo_web));
        if (r.estado === 'disponible' && m && m.url) {
          r.headers = hints.forUrl(m.url, m.headers || {});
        }
      }
      return json(res, 200, { resultados: out });
    }

    // ---- resolve: URL caducada / embed → medio fresco ----
    if (req.method === 'POST' && p === '/api/v1/sources/resolve') {
      const b = await readBody(req);
      if (!b.url) return fail(res, 400, 'falta_url', 'Falta la URL', false, null);
      let host = ''; try { host = new URL(b.url).hostname; } catch (_) { return fail(res, 400, 'url_invalida', 'URL no válida', false, null); }
      if (isPrivateHost(host)) return fail(res, 403, 'ssrf_bloqueado', 'URL apunta a red privada', false, { host });
      const known = hosts.knows(host);
      if (known && known.fn) {
        const res2 = await hosts.resolve(host, b.url);
        if (res2 && res2.ok) {
          return json(res, 200, { ok: true, url: res2.url, formato: res2.formato, headers: hints.forUrl(res2.url, res2.headers || {}), validacion: res2.validacion });
        }
        return json(res, 200, { ok: false, motivo: res2 ? res2.motivo : 'sin_extractor' });
      }
      const one = await analyze.analyzeOne(b.url, { idioma: b.idioma || 'latino' });
      if (one.estado === 'disponible') {
        const m = one.media || (one.media_lista && one.media_lista[0]);
        if (m) {
          return json(res, 200, { ok: true, estado: one.estado, formato: m.formato || null, media: m, headers: hints.forUrl(m.url, m.headers || {}), motivo: null });
        }
      }
      return json(res, 200, { ok: false, estado: one.estado, formato: one.formato || null, media: null, motivo: one.motivo || null });
    }

    // ---- v5.0: hints públicos para el LocalProxy de la app ----
    if (req.method === 'GET' && p === '/api/v1/sources/hints') {
      const target = u.searchParams.get('url');
      if (!target) return json(res, 200, { tabla: hints.all() });
      const safe = safeUrl(target);
      if (!safe) return fail(res, 403, 'ssrf_bloqueado', 'URL privada o no válida', false, null);
      return json(res, 200, { url: safe, headers: hints.forUrl(safe, {}) });
    }

    // ---- v5.0: reporte de reproducción de la APP (la app transmite sola) ----
    if (req.method === 'POST' && p === '/api/v1/playback/report') {
      const b = await readBody(req);
      const target = safeUrl(b.url);
      if (!target) return fail(res, 400, 'url_invalida', 'Falta url del vídeo o es privada', false, null);
      const host = safeHost(target);
      const evento = String(b.evento || 'ok');   // ok | fuente_muerta | stall | lento
      hostHealth.record(host, evento === 'ok');
      let invalidadas = 0;
      if (evento === 'fuente_muerta') invalidadas = resolveCache.invalidateSource(target);
      db.recordConnector('playback:' + host, { ok: evento === 'ok', ms: Math.max(0, +b.ms || 0), error: evento === 'ok' ? null : evento });
      return json(res, 200, { ok: true, host, evento, entradas_invalidadas: invalidadas });
    }

    // ---- puente móvil (capa 3) ----
    if (req.method === 'POST' && p === '/api/v1/bridge/report') {
      const b = await readBody(req);
      const out = { guardado: 0, analizados: [], aprendidas: [] };
      if (Array.isArray(b.urls) && b.urls.length) {
        const okUrls = b.urls.map(safeUrl).filter(Boolean).slice(0, 10);
        out.analizados = await analyze.analyzeUrls(okUrls, { idioma: b.idioma || 'latino' });
        out.guardado = out.analizados.filter((x) => x.estado === 'disponible').length;
        for (const a of out.analizados) if (a.receta_aprendida) out.aprendidas.push(a.receta_aprendida);
      }
      if (b.html && b.url) {
        const safe = safeUrl(b.url);
        if (safe) {
          db.recordBridgeReport({ url: safe, html_len: (b.html || '').length, media: b.urls || null });
          // el HTML capturado por el móvil se analiza aquí (su red ve lo que el servidor no)
          const generic = require('./lib/generic');
          const ex = generic.extractFromHtml(String(b.html), safe);
          const validadas = [];
          for (const mu of ex.media.slice(0, 5)) {
            const v = await validateMedia(mu.url);
            if (v.estado === 'disponible') validadas.push({ url: mu.url, formato: v.formato, evidencia: v.evidencia, estado: 'disponible' });
          }
          out.desde_html = { idioma: ex.idioma, og: ex.og, iframes: ex.iframes, media_validada: validadas };
          out.guardado += validadas.length;
        }
      }
      db.recordConnector('bridge', { ok: true, ms: 0 });
      return json(res, 200, out);
    }
    if (req.method === 'POST' && p === '/api/v1/bridge/fetch') {
      // el servidor pide al móvil que baje una página bloqueada para datacenter
      const b = await readBody(req);
      const target = safeUrl(b.url);
      if (!target) return fail(res, 400, 'url_invalida', 'URL no válida o privada', false, null);
      const jobId = 'br_' + crypto.randomBytes(6).toString('hex');
      pendingBridge[jobId] = { url: target, at: Date.now() };
      return json(res, 202, { jobId, url: target, instruccion: 'La app descarga esta URL con su red y POSTea a /api/v1/bridge/report con {url, html}' });
    }

    // ---- estado y diagnóstico ----
    if (p === '/api/v1/sources/status') {
      const recs = recipes.all().map((r) => ({ name: r.name, base: r.base, enabled: r.enabled !== false, origin: r.origin, learned: !!r.learned }));
      return json(res, 200, {
        env: ENV, fuentes: recs, extractores_host: hosts.extractors.map((e) => e.name),
        conectores: db.connectorStats(),
        hosts_v5: hostHealth.all(),
        cache_resoluciones: { entradas: db.resolveCacheCount() },
        nota: 'Solo cifras medidas; nada simulado',
      });
    }
    if (p === '/api/v1/diagnostics') {
      return json(res, 200, { env: ENV, conectores: db.connectorStats(), recetas: recipes.all().length, uptime: Math.floor(process.uptime()), hosts_degradados: hostHealth.all().slice(0, 10) });
    }
    // ---- v7: el índice aprendido (vive en el celular) ----
    if (p === '/api/v1/index/stats') {
      return json(res, 200, db.linkIndexStats());
    }
    if (p === '/api/v1/index/links') {
      const q = u.searchParams.get('q') || '';
      const limit = Math.min(+(u.searchParams.get('limit') || 30), 200);
      const links = q ? db.findIndexedLinks(q, { limit }) : null;
      const stats = db.linkIndexStats();
      return json(res, 200, {
        q, links,
        patrones_aprendidos: db.allWorkingPatterns().slice(0, 50),
        resumen: { total: stats.total, resueltos: stats.resolved, patrones: stats.patterns, hosts: stats.hosts },
      });
    }
    if (req.method === 'POST' && p === '/api/v1/diagnostics/benchmark') {
      const b = await readBody(req).catch(() => ({}));
      const out = await runBenchmark(b.serverTag || null);
      try { fs.writeFileSync(path.join(__dirname, 'last-benchmark.json'), JSON.stringify(out, null, 2)); } catch (_) { }
      return json(res, 200, out);
    }
    // ---- v7.1: catálogo de FUENTES (76) y sondeo en vivo ----
    if (p === '/api/v1/sources') {
      const cat = require('./lib/catalog');
      return json(res, 200, { ...cat.all(), recuento: cat.count(), nota: 'Catálogo cargado al arranque; probe en vivo con /api/v1/sources/probe' });
    }
    if (p === '/api/v1/sources/probe') {
      const cat = require('./lib/catalog');
      const t0 = Date.now();
      const probe = await cat.liveProbe();
      const operativas = probe.filter((x) => x.estado === 'operativa').length;
      return json(res, 200, {
        desde: ENV, ms_total: Date.now() - t0,
        operativas_ahora: operativas,
        resumen: { operativa: operativas, bloqueadas_aqui: probe.filter((x) => x.estado === 'bloqueada_aqui').length, sin_respuesta_aqui: probe.filter((x) => x.estado === 'sin_respuesta').length },
        detalle: probe,
        nota: 'medido AHORA desde la IP de ESTE servidor; en el teléfono de Latinoamérica el número de operativas sube (aquí varias responden 403 a IP de China)',
      });
    }

    return fail(res, 404, 'NOT_FOUND', 'Ruta no encontrada', false, { path: p, hint: '/api/v1/openapi.json' });
  } catch (e) {
    if (res.headersSent) return; // stream ya en marcha: no se puede escribir JSON
    return fail(res, 500, 'error_interno', 'Error interno', false, { message: String(e && e.message || e).slice(0, 200) });
  }
});

if (require.main === module) {
  const cat = require('./lib/catalog');
  const n = cat.count();
  server.listen(PORT, () => {
    console.log(`[RxPro Server v${VERSION}] ${ENV} · escuchando en ${PORT} · DB ${db.DB_PATH} · ${n.total} FUENTES (${n.sitios} sitios + ${n.sitios_adultos} +18 + ${n.extractores} extractores + ${n.hosts_webview} hosts WebView + ${n.motores} motores + ${n.apis} APIs)`);
    console.log(`[v9] Web del catálogo en la RAÍZ: http://localhost:${PORT}/ (también /web) · API: /api/v1/catalog/sections`);
    // v9: catálogo listo al comenzar — semillas de películas/series/dramas
    // con póster y año reales (seed/seed-extra.json, cero red) y calentado
    // AniList si falta. Las páginas nacen pobladas, no vacías.
    (async () => {
      try {
        if (lc.seedNeeded().movie || lc.seedNeeded().series || lc.seedNeeded().drama) {
          const s = lc.seedFromFile();
          if (s.ok && s.agregados) console.log(`[v9] semillas listas: +${s.agregados} películas/series/dramas (${lc.stats().titulos} títulos en total)`);
        } else {
          console.log('[v9] catálogo ya tiene pelis/series/dramas: no re-siembra');
        }
      } catch (e) { console.log('[v9] siembra falló:', String(e.message || e).slice(0, 80)); }
      try {
        const stats = lc.stats();
        if (stats.titulos < 50) {
          const w = await lc.warmPopular();
          console.log(`[v9] catálogo calentado: +${w.agregados} títulos (${lc.stats().titulos} total)`);
        } else if (lc.seedNeeded().hentai) {
          // v9.1: la sección +18 se PRE-CALENTa una vez (datos invisibles hasta
          // activar el modo; así al activarlo ya hay 80+ títulos). El crawler
          // recurrente sí se salta con el modo desactivado.
          const w = await lc.warmAdult({ perPage: 50, page: 2 });
          console.log(`[v9] sección +18 pre-calentada: +${w.agregados || 0} títulos (modo aún desactivado: se activa en las configuraciones de la app)`);
        } else {
          console.log(`[v9] catálogo ya tiene ${stats.titulos} títulos: no recalienta · modo +18: ${adult.habilitado() ? 'activado' : 'desactivado'}`);
        }
      } catch (e) { console.log('[v9] warm falló (sin red?):', String(e.message || e).slice(0, 80)); }
      // v9.2 CATÁLOGO GIGANTE al primer arranque: si aún no llega a 1 600
      // títulos, se calientan en background más páginas de AniList —
      // popularidad 5-24 + trending 1-4 (órdenes distintos traen títulos
      // NUEVOS). No bloquea nada: la app puede buscar mientras esto corre.
      try {
        if (lc.stats().titulos < 1600) {
          let extra = 0;
          for (let pg = 5; pg <= 24; pg++) {
            try { const w = await lc.warmAnilist({ perPage: 50, page: pg }); extra += w.agregados || 0; } catch (_) { break; }
          }
          for (let pg = 1; pg <= 4; pg++) {
            try { const w = await lc.warmAnilist({ perPage: 50, page: pg, sort: 'TRENDING_DESC' }); extra += w.agregados || 0; } catch (_) { break; }
          }
          console.log(`[v9.2] catálogo gigante: +${extra} títulos AniList en background (${lc.stats().titulos} total)`);
        }
      } catch (e) { /* best-effort */ }
      // v9.2: FICHAS inmediatas — el catálogo no solo crece: se CONECTA con
      // los sitios desde el primer minuto (las «páginas resueltas»).
      try {
        if (lc.stats().fichas < 200) {
          const f = await grower.tickFichas();
          console.log(`[v9.2] fichas indexadas al arranque: ${JSON.stringify(f).slice(0, 140)}`);
        }
      } catch (e) { /* best-effort */ }
      grower.startLoop(90_000);   // luego: una tanda cada 90 s (la 1ª a los 5 s)
      console.log('[v9.2] crawler iniciado: 6 tareas en rotación (anilist → fichas → sitios → hentai → enriquecer → prefetch) · 1ª tanda en 5 s');
      // v9.3: SONDA del arsenal (la «ultraronda»): ~160 semillas sondeadas en
      // paralelo; el motor usará las VIVAS primero (refresco cada 30 min).
      arsenal.startAuto();
      setTimeout(() => {
        const st = arsenal.status();
        console.log(`[v9.3] arsenal: ${st.vivas}/${st.total_semillas} semillas vivas desde esta IP (${st.ultima_sonda ? st.ultima_sonda.ms + ' ms de sonda' : 'sondando…'})`);
      }, 45000);
    })();
  });
  process.on('SIGTERM', () => server.close(() => process.exit(0)));
  process.on('SIGINT', () => server.close(() => process.exit(0)));
}

module.exports = { server, VERSION, APP_MIN_VERSION, runSearch, runBenchmark, isPrivateHost, openapiJson };
