/* ================================================================
   UltraPlugin · index.js — la FACHADA (esto es lo que el servidor carga)
   ================================================================
   UltraPlugin v1.0: las 9 webs del ecosistema /es/detail/{tipo}/{ID}
   unidas en un solo plugin, al nivel de los servidores de Seekee y
   ZUPER. Con SOLO el ID de una ficha (p. ej.
   "MdpUkP2oMneAfFppRBkY4-One-Piece" o incluso solo
   "MdpUkP2oMneAfFppRBkY4") el plugin:

     · /v1/ultra/ids      → los 9 dominios con sus espejos y patrones
     · /v1/ultra/detail   → la ficha en TODOS los dominios a la vez
       (paralelo, con espejos como respaldo): título, póster, año,
       episodios, reproductores — el dominio que la tenga gana
     · /v1/ultra/resolve  → el vídeo REPRODUCIBLE del episodio N:
       extractores del servidor + verificación dura + embeds de
       respaldo para el WebView de la app
     · /v1/ultra/search   → búsqueda interna en las 9 webs a la vez
     · /v1/ultra/health   → estado del plugin y últimos intentos

   Todo MÓVIL: perfil Android/WebView, cookie-jar, reintentos anti-403
   y rotación de UA — nada de modo PC.
   ================================================================ */
"use strict";

const fs = require("fs");
const path = require("path");

const net = require("./net");
const parse = require("./parse");
const engine = require("./engine");
const resolveMod = require("./resolve");
const browser = require("./browser");
const findMod = require("./find");
const bridge = require("./bridge");

const VERSION = "1.3.0";

/* ---------- carga de los 9 sitios ---------- */
const SITES_DIR = path.join(__dirname, "sites");
const sites = fs.readdirSync(SITES_DIR).filter(f => f.endsWith(".js"))
  .map(f => { try { return engine.makeSite(require(path.join(SITES_DIR, f))); } catch (e) { console.warn("[ultra] sitio con error:", f, e.message); return null; } })
  .filter(Boolean);
const byId = new Map(sites.map(s => [s.id, s]));

/* ---------- caché local del plugin (aparte de la del servidor) ---------- */
const LCACHE = new Map();
function lget(k, ms) { const c = LCACHE.get(k); return c && Date.now() - c.at < ms ? c.v : null; }
function lput(k, v) { LCACHE.set(k, { at: Date.now(), v }); if (LCACHE.size > 400) for (const k2 of [...LCACHE.keys()].slice(0, 150)) LCACHE.delete(k2); }

/* ---------- registro de intentos (para /v1/ultra/health) ---------- */
const LOG = []; // últimos 40 intentos de detalle/resolve
function logIt(op, site, ok, extra) {
  LOG.unshift({ at: new Date().toISOString(), op, site, ok, ...(extra || {}) });
  if (LOG.length > 40) LOG.length = 40;
}

/* ---------- normalización del ID ----------
   Acepta: "MdpUkP2oMneAfFppRBkY4-One-Piece", "MdpUkP2oMneAfFppRBkY4",
   una URL completa https://host/es/detail/drama/ID/3, o id + tipo.
   Devuelve { id, kind, ep, slug } */
function normalizeId(input, kind, ep) {
  let id = String(input || "").trim();
  let url = null, kind2 = kind || "", ep2 = parseInt(ep, 10) || 0;
  if (/^https?:\/\//i.test(id)) {
    try { url = new URL(id); } catch (e) { url = null; }
    if (url) {
      const m = url.pathname.match(/\/es\/detail\/(drama|movie)\/([^/?#]+)(?:\/(\d{1,4}))?/i);
      if (m) { kind2 = kind2 || m[1].toLowerCase(); id = m[2]; ep2 = ep2 || parseInt(m[3], 10) || 0; }
      else { id = url.pathname.split("/").pop() || id; }
    }
  }
  id = id.replace(/^\/+|\/+$/g, "").replace(/\.(html|php)$/i, "");
  if (!kind2) kind2 = null; // el motor prueba drama y movie si el usuario no dijo
  return { id, kind: kind2, ep: ep2, url: url ? url.origin : null };
}

/* ---------- dominios a probar para un ID ----------
   si la URL vino de un dominio concreto, ese primero; luego el resto,
   con espejos intercalados (ww1→ww2→base) */
function domainOrder(prefHost) {
  const order = [];
  const push = h => { if (h && !order.includes(h)) order.push(h); };
  for (const s of sites) {
    if (prefHost) {
      push(prefHost);   // el dominio que trajo el ID va primero
      prefHost = null;
    }
    const ms = s.mirrors || [s.host];
    ms.forEach(push);
  }
  return order.slice(0, 14); // tope: 9 dominios + espejos principales
}

/* ══════════════ OPERACIONES ══════════════ */

/* ficha por ID en todos los dominios (paralelo por tandas de 4) */
async function detail(idInput, kind, ep, opts) {
  opts = opts || {};
  const norm = normalizeId(idInput, kind, ep);
  if (!norm.id) return { ok: false, error: "falta el ID (ej. /v1/ultra/detail?id=MdpUkP2oMneAfFppRBkY4-One-Piece)" };
  const ck = "ud:" + norm.id + ":" + (norm.kind || "") + ":" + norm.ep;
  const hit = lget(ck, 30 * 60000);
  if (hit && !opts.fresh) return { ...hit, cache: true };

  const domains = domainOrder(norm.url);
  const kinds = norm.kind ? [norm.kind] : ["drama", "movie"];
  const combos = [];
  for (const k of kinds) for (const h of domains) combos.push({ host: h, kind: k });

  const results = [];
  const BATCH = 6;
  const deadline = Date.now() + (opts.deadlineMs || 30000); // fecha límite del sondeo
  outer:
  for (let i = 0; i < combos.length; i += BATCH) {
    if (Date.now() > deadline) break;
    const batch = combos.slice(i, i + BATCH);
    const settled = await Promise.allSettled(batch.map(async c => {
      const site = sites.find(s => s.mirrors.includes(c.host) || s.host === c.host);
      if (!site) return null;
      const r = await site.detail(c.kind, norm.id, norm.ep, opts);
      return { site, host: c.host, kind: c.kind, r };
    }));
    for (const s of settled) {
      if (s.status !== "fulfilled" || !s.value) continue;
      const { site, host, kind: kk, r } = s.value;
      logIt("detail", host, r.ok, { status: r.attempts && r.attempts[r.attempts.length - 1] && r.attempts[r.attempts.length - 1].status });
      results.push({ site, host, kind: kk, r });
      /* el primero que trae ficha con título gana el combate: salimos
         de la tandas restantes solo si ya hay GANADOR con episodios */
      const good = r.ok && r.detail && r.detail.title && (r.detail.episodes.length || r.detail.embeds.length || r.detail.kind === "movie");
      if (good && opts.firstHit) break;
    }
    if (results.some(x => x.r.ok && x.r.detail && x.r.detail.title && (x.r.detail.episodes.length || x.r.detail.kind === "movie")) && opts.firstHit !== false && !opts.all) break;
  }

  const winners = results.filter(x => x.r.ok && x.r.detail && x.r.detail.found);
  if (!winners.length) {
    // los fallos NO se cachean: un reintento desde otra red debe sondear de nuevo
    const st = results.map(x => x.r.attempts && x.r.attempts[0] ? x.r.attempts[0].status : 0);
    const allBlocked = st.length > 0 && st.every(s => s === 403 || s === 429 || s === 503);
    const out = {
      ok: false, id: norm.id, kind: norm.kind, ep: norm.ep || null,
      error: allBlocked
        ? "los dominios responden 403/503 (Cloudflare) desde esta IP: reintenta desde el móvil o desde Render (la red móvil pasa el reto)"
        : "ninguno de los dominios tiene este ID",
      allBlocked,
      tried: results.map(x => ({ host: x.host, kind: x.kind, ok: x.r.ok, status: x.r.attempts && x.r.attempts[0] ? x.r.attempts[0].status : null, error: x.r.error || undefined })),
      hint: "revisa que el ID copie la parte de /es/detail/drama/ID tal cual (con o sin slug)"
    };
    return out;
  }

  /* fusiona las mejores fichas: el dominio con más episodios manda,
     el resto aporta datos que falten (póster, año, descripción) */
  winners.sort((a, b) => ((b.r.detail.episodes.length || (b.r.detail.kind === "movie" ? 1 : 0)) - (a.r.detail.episodes.length || (a.r.detail.kind === "movie" ? 1 : 0))));
  const W = winners[0];
  const d = W.r.detail;
  for (const o of winners.slice(1)) {
    const od = o.r.detail;
    if (!d.poster && od.poster) d.poster = od.poster;
    if (!d.description && od.description) d.description = od.description;
    if (!d.year && od.year) d.year = od.year;
    if (!d.rating && od.rating) d.rating = od.rating;
    if (!d.embeds.length && od.embeds.length) d.embeds = od.embeds;
  }
  d.fixDetail && W.site.fixDetail(d);

  const out = {
    ok: true, v: VERSION, id: norm.id, kind: d.kind || W.kind, ep: norm.ep || null,
    title: d.title, originalTitle: d.originalTitle || undefined, poster: d.poster, backdrop: d.backdrop || undefined,
    description: d.description, year: d.year, rating: d.rating, genre: d.genre,
    totalEps: d.totalEps, seasons: d.seasons || undefined,
    episodes: d.episodes.slice(0, 500),
    embeds: d.embeds.slice(0, 12),
    source: { host: W.host, url: d.url, engine: d.engine },
    alsoOn: winners.slice(1).map(x => x.host),
    tried: results.length
  };
  lput(ck, out);
  return out;
}

/* resolve: ficha + extractores del servidor + verificación */
async function resolve(idInput, kind, ep, opts) {
  const norm = normalizeId(idInput, kind, ep);
  if (!norm.id) return { ok: false, error: "falta el ID" };
  const dtl = await detail(norm.id, norm.kind, norm.ep, { firstHit: true });
  if (!dtl.ok) return { ok: false, ...dtl, stage: "detail" };
  const entry = { id: norm.id, kind: dtl.kind, ep: norm.ep || null, detail: { title: dtl.title, poster: dtl.poster, url: dtl.source && dtl.source.url, embeds: dtl.embeds, episodes: dtl.episodes } };
  const r = await resolveMod.resolveEntry(entry, opts);
  logIt("resolve", dtl.source.host, r.ok, { verified: r.verified, sources: r.sources.length });
  return { ...r, source: dtl.source, alsoOn: dtl.alsoOn };
}

/* búsqueda en las 9 webs (tandas de 3) */
async function search(q, opts) {
  opts = opts || {};
  const ck = "us:" + q.toLowerCase();
  const hit = lget(ck, 20 * 60000);
  if (hit && !opts.fresh) return { ...hit, cache: true };
  const out = [];
  const deadline = Date.now() + (opts.deadlineMs || 35000);
  for (let i = 0; i < sites.length; i += 3) {
    if (Date.now() > deadline) break;
    const settled = await Promise.allSettled(sites.slice(i, i + 3).map(async s => {
      const r = await s.search(q, opts);
      logIt("search", s.host, r.length > 0, { n: r.length });
      return r;
    }));
    for (const s of settled) if (s.status === "fulfilled") out.push(...s.value);
  }
  /* dedupe por (kind+id): el mismo ID aparece en varios dominios */
  const seen = new Map();
  for (const it of out) {
    const k = it.kind + "|" + it.id;
    if (!seen.has(k)) seen.set(k, it);
    else { const prev = seen.get(k); prev.via += " + " + it.via; prev.mirrors = (prev.mirrors || [prev.host]).concat(it.host); }
  }
  const res = { ok: true, q, total: seen.size, items: [...seen.values()].slice(0, opts.limit || 24) };
  if (res.total > 0) lput(ck, res);   // los fallos no se cachean
  return res;
}

/* ══════════════ ANIME NUEVO (v6.2) ══════════════ */

/* últimos agregados de la(s) web(s), leídos por NAVEGADOR REAL en modo
   celular (Pixel 7, es-MX). opts: { site: "sololatino"|"all"|id, kind:
   "anime"|"drama"|"movie"|"" , limit, fresh, baseUrl (tests) }.
   El orden del DOM en la portada es el orden de la web: primero = más nuevo. */
async function latest(opts) {
  opts = opts || {};
  const which = (opts.site || "sololatino").toLowerCase();
  const targets = which === "all"
    ? sites
    : [byId.get(which) || sites.find(s => s.id.startsWith(which))].filter(Boolean);
  if (!targets.length) {
    return { ok: false, error: "sitio desconocido: " + opts.site + " (usa uno de: " + sites.map(s => s.id).join(", ") + " o 'all')" };
  }
  const ck = "un:" + which + ":" + (opts.kind || "") + ":" + (opts.baseUrl || "");
  const hit = lget(ck, 10 * 60000);
  if (hit && !opts.fresh) return { ...hit, cache: true };

  const deadline = Date.now() + (opts.deadlineMs || 40000);
  const out = [];
  for (let i = 0; i < targets.length; i += 3) {
    if (Date.now() > deadline) break;
    const settled = await Promise.allSettled(targets.slice(i, i + 3).map(async s => {
      const r = await s.latest({ baseUrl: opts.baseUrl, ms: opts.ms });
      logIt("latest", s.host, r.ok, { n: (r.items || []).length, path: r.path });
      return { site: s, r };
    }));
    for (const s of settled) {
      if (s.status !== "fulfilled") continue;
      const { site, r } = s.value;
      if (!r.ok) { out.push({ site: site.name, host: site.host, ok: false, error: r.error }); continue; }
      for (const it of r.items) out.push({ ...it, via: site.name, host: site.host });
    }
  }

  /* dedupe por (kind+id) — la misma ficha puede salir en varios listados */
  const seen = new Map();
  for (const it of out) {
    if (!it.id) continue;
    const k = (it.kind || "") + "|" + it.id;
    if (!seen.has(k)) seen.set(k, it);
  }
  /* filtro por tipo: "anime" también acepta dramas de webs con catálogo
     anime (SoloLatino los lista como drama), documentado en el informe */
  let items = [...seen.values()];
  if (opts.kind) {
    const k = String(opts.kind).toLowerCase();
    items = items.filter(it => {
      if (it.kind === k) return true;
      if (k === "anime" && it.kind === "drama") {
        const s = targets.find(t => t.name === it.via);
        return s && (s.cats || []).includes("anime");
      }
      return false;
    });
  }
  items = items.slice(0, opts.limit || 24);

  const res = {
    ok: items.length > 0, q: "anime nuevo (últimos agregados)",
    site: which, kind: opts.kind || "todos",
    total: items.length,
    items,
    fallos: out.filter(x => x.ok === false),
    browser: browser.status(),
    hint: "toma el id de cualquier item y pásalo a /v1/ultra/resolve?id=…&ep=1 para el vídeo"
  };
  if (res.ok) lput(ck, res);  // los fallos no se cachean
  return res;
}

/* ══════════════ FIND (v6.2.2): título → URLs exactas ══════════════ */

/* Cuatro estrategias (bridge.js):
   1. "index"  → el servidor ya conoce el título (ultra-index.json):
      responde ÉL SOLO con la URL exacta, sin tocar ninguna web.
   2. "direct" → la IP del servidor pasa el WAF (Termux/casa).
   3. "serp"   → buscadores renderizados (respaldo).
   4. "puente" → el servidor entrega el plan: la app abre UNA búsqueda
      con su IP móvil, POSTea el HTML a /v1/ultra/parse-search y recibe
      las URLs /es/detail/{tipo}/{ID}/{ep} completas (y el servidor las
      graba en su índice para responder solo la próxima vez). */
async function find(q, opts) {
  opts = opts || {};
  return bridge.findSmart(q, opts, async (q2, o2) => {
    const r = await search(q2, { limit: 18, deadlineMs: (o2 && o2.deadlineMs) || 20000 });
    return (r && r.items) || [];
  });
}

/* índice de dominios (para /v1/ultra/ids) */
function index() {
  return {
    ok: true, v: VERSION, plugin: "UltraPlugin",
    pattern: "https://{host}/es/detail/{drama|movie}/{ID}/{ep?}",
    howTo: "copia la parte del ID de cualquier web del ecosistema: /es/detail/drama/MdpUkP2oMneAfFppRBkY4-One-Piece → id=MdpUkP2oMneAfFppRBkY4-One-Piece (funciona con o sin slug)",
    sites: sites.map(s => ({ id: s.id, name: s.name, host: s.host, mirrors: s.mirrors, cats: s.cats, note: s.note }))
  };
}

function health() {
  return {
    ok: true, plugin: "UltraPlugin", v: VERSION, sites: sites.length,
    sitesUp: sites.map(s => s.name),
    mirrorPool: [...new Set(sites.flatMap(s => s.mirrors || [s.host]))].length,
    net: { uas: net.MOBILE_UAS.length, jarHosts: net.jarSize() },
    browser: browser.status(),
    lastOps: LOG.slice(0, 12)
  };
}

/* ---------- arranque: inyección del contexto del servidor ---------- */
function initServerCtx(ctx) {
  net.init(ctx);
  resolveMod.init(ctx);
}

module.exports = { VERSION, sites, byId, detail, resolve, search, latest, find, index, health, normalizeId, initServerCtx, parseSearch: bridge.parseSearch, indexStats: bridge.indexStats, lookupIndex: bridge.lookupIndex, recordToIndex: bridge.recordToIndex, _parse: parse, _net: net, _browser: browser, _find: findMod, _bridge: bridge };
