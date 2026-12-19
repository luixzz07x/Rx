#!/usr/bin/env node
/* ================================================================
   Rx Server MEGA v6.1 — TODO en un solo servidor + UltraPlugin, 100% latino
   ================================================================
   Node.js SIN dependencias (fetch + crypto nativos). Diseñado para
   Render gratis, PC o Termux. Da a la app lo que el móvil no puede:

     · /v1/master/search   → busca en TODA la red: fichas (AniList /
       Cinemeta) + catálogos latinos verificados (Latanime, PelisPlus…)
       + multi-buscador (SearXNG → DuckDuckGo → Bing RSS). Una sola
       tarjeta junta TODAS sus fuentes (5 webs = 5 fuentes en 1 card).
     · /v1/master/resolve  → el RESOLVE INFINITO: abre la página, saca
       TODOS los reproductores (filemoon, dood, streamwish, mp4upload,
       voe, lulu, mixdrop…), los RESUELVE en el servidor (PoW + AES-GCM
       de filemoon incluidos), VERIFICA que el vídeo responde (Range
       206 / m3u8 #EXTM3U) y si ninguno va, SALE A BUSCAR MÁS PÁGINAS
       del mismo título hasta dar con el vídeo reproducible.
       SIN dedupe restrictivo: los duplicados se prueban todos —
       «pase lo que pase» encuentra el vídeo del capítulo.
       100% LATINO: búsqueda con sufijo latino, ranking latino-primero
       y páginas sub-español descartadas para anime.
     · /v1/resolve         → el clásico, ahora también resuelve los
       reproductores embebidos en el propio servidor.
     · /v1/proxy           → proxy CORS binario con soporte Range para
       HLS/MP4 (además del de texto de siempre).
     · /v1/master/trending → tendencias por tipo (movie/series/anime)
     · /v1/master/sources  → el índice de la red: 118 plugins Kino/ZUPER
       + hosts de reproductores con su extractor + webs de plantilla.
     · /v1/health          → estado

   Ejecutar:     node server.js
   Config:       node server.js config.json  |  RX_TOKEN=… PORT=…
   ================================================================ */
"use strict";

const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { URL } = require("url");

const VERSION = "8.4.0";
const START = Date.now();

/* v7 · PROXY TRADUCTOR: las fichas del ecosistema se leen desde Render
   a través de translate.google.com (los IPs de Google pasan el WAF) */
const GT = require("./gt");

/* v8 · CANAL DIRECTO .translate.goog + CATÁLOGO «NUMÉRICO»:
   el truco del usuario (26766-S) hecho sistema: IDs numéricos,
   catálogo enumerable cosechado y fichas por JSON _next/data */
const GT2 = require("./gt2");
const SK = require("./seekee");   /* v8.4 · canal Seekee: búsqueda instantánea + VÍDEO directo en español */

/* v7 · catálogo local de anime (AniList, miles de títulos): búsqueda
   instantánea por título + tarjetas con póster para la app */
const ANIME_DB_FILE = path.join(__dirname, "anime-db.json");
let ANIME_DB = null;
function animeDb() {
  if (ANIME_DB !== null) return ANIME_DB;
  ANIME_DB = [];
  try {
    const d = JSON.parse(fs.readFileSync(ANIME_DB_FILE, "utf-8"));
    ANIME_DB = Array.isArray(d.items) ? d.items : [];
    console.log("[anime-db] " + ANIME_DB.length + " títulos cargados (AniList)");
  } catch (e) { console.warn("[anime-db] sin anime-db.json:", e.message); }
  return ANIME_DB;
}
function normT(s) {
  return String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ").trim();
}
function dbSearch(q, limit) {
  const db = animeDb();
  const qn = normT(q);
  if (!qn || !db.length) return [];
  const qw = qn.split(" ").filter(w => w.length > 2);
  const out = [];
  for (const it of db) {
    const names = [it.t].concat(it.alt || []);
    let score = 0;
    for (const n of names) {
      const nn = normT(n);
      if (!nn) continue;
      if (nn === qn) { score = Math.max(score, 100); continue; }
      if (nn.includes(qn) || qn.includes(nn)) {
        if (Math.min(nn.length, qn.length) >= 3) score = Math.max(score, 85);
      }
      if (qw.length) {
        const nw = new Set(nn.split(" ").filter(w => w.length > 2));
        if (nw.size) {
          let inter = 0; for (const w of qw) if (nw.has(w)) inter++;
          const ratio = inter / Math.max(1, Math.min(qw.length, nw.size));
          if (ratio >= 0.6) score = Math.max(score, Math.round(ratio * 70));
        }
      }
    }
    if (score) out.push({ t: it.t, alt: (it.alt || []).slice(0, 3), p: it.p, y: it.y, e: it.e, f: it.f, g: it.g, d: (it.d || "").slice(0, 160), score, q: it.t });
  }
  out.sort((a, b) => b.score - a.score);
  return out.slice(0, limit || 12);
}

/* ---------- configuración ---------- */
function loadConfig() {
  const argCfg = process.argv.find(a => a.endsWith(".json") && fs.existsSync(a));
  const defaults = {
    port: 8787,
    host: "0.0.0.0",
    // multi-buscador: se prueban en orden, el primero que responde gana
    searx: ["https://searxng.world", "https://searx.be", "https://baresearch.org", "https://search.inetol.net", "https://searx.tiekoetter.com", "https://priv.au", "https://opnxng.com", "https://search.bus-hit.me"],
    ddgUrl: "https://lite.duckduckgo.com/lite/?q=",
    bingUrl: "https://www.bing.com/search?format=rss&q=",
    cinemetaUrl: "https://v3-cinemeta.strem.io",
    metadataUrl: "",
    sites: [],              // webs de plantilla propias [{name, base, search, latino}]
    headless: false,
    cache: { trendingMin: 360, searchMin: 20, resolveMin: 8 },
    proxyMaxBytes: 64 * 1024 * 1024,
    powMaxDifficulty: 18    // filemoon: por encima de esto el PoW tarda demasiado → siguiente servidor
  };
  let cfg = defaults;
  const file = process.env.RX_CONFIG || argCfg;
  if (file && fs.existsSync(file)) {
    try { cfg = Object.assign({}, defaults, JSON.parse(fs.readFileSync(file, "utf-8"))); } catch (e) {
      console.warn("config no válida, uso la de serie:", e.message);
    }
  }
  if (process.env.PORT) cfg.port = parseInt(process.env.PORT, 10);
  if (process.env.RX_SEARX) cfg.searx = process.env.RX_SEARX.split(",").map(s => s.trim()).filter(Boolean);
  if (process.env.RX_TOKEN) cfg.token = String(process.env.RX_TOKEN);
  return cfg;
}
const CFG = loadConfig();

/* ---------- caché en memoria ---------- */
const cache = new Map();
function cacheGet(k, ttlMs) {
  const c = cache.get(k);
  if (c && Date.now() - c.at < ttlMs) return c.data;
  return null;
}
function cachePut(k, data) {
  cache.set(k, { at: Date.now(), data });
  if (cache.size > 700) for (const k2 of [...cache.keys()].slice(0, 250)) cache.delete(k2);
}

/* ---------- red ---------- */
const UA = "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36";
const UA_DESK = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
const UA_DESK_WIN = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

/* v6 · cookie jar por host: los 403 de Cloudflare se resuelven conservando
   la cookie cf_clearance/php_sid entre peticiones al MISMO host; sin esto,
   cada fetch es un visitante nuevo y el anti-bot lo rebota. */
const COOKIE_JAR = new Map();   // host → { cookies: Map(name→val), at }
function jarFor(host) {
  /* v6.2.3: la limpieza se hace AL CREAR una jar nueva — antes era código
     muerto a nivel de módulo (corría una sola vez, con la jar vacía) */
  if (COOKIE_JAR.size > 300) { /* memoria: fuera las 100 más viejas */
    const ents = [...COOKIE_JAR.entries()].sort((a, b) => a[1].at - b[1].at);
    for (const [h] of ents.slice(0, 100)) COOKIE_JAR.delete(h);
  }
  let j = COOKIE_JAR.get(host);
  if (!j) { j = { cookies: new Map(), at: Date.now() }; COOKIE_JAR.set(host, j); }
  return j;
}
function jarHeader(host) {
  const j = COOKIE_JAR.get(host);
  if (!j || !j.cookies.size) return "";
  return [...j.cookies.entries()].map(([k, v]) => k + "=" + v).join("; ");
}
function jarStore(host, res) {
  try {
    const list = (res.headers && res.headers.getSetCookie) ? res.headers.getSetCookie() : [];
    if (!list.length) return;
    const j = jarFor(host);
    for (const c of list) {
      const [pair] = c.split(";");
      const eq = pair.indexOf("=");
      if (eq > 0) j.cookies.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
    }
  } catch (e) { }
}
if (COOKIE_JAR.size > 300) { /* memoria: fuera las 100 más viejas */
  const ents = [...COOKIE_JAR.entries()].sort((a, b) => a[1].at - b[1].at);
  for (const [h] of ents.slice(0, 100)) COOKIE_JAR.delete(h);
}

/* v6 · headers de navegador COMPLETOS: fetch nativo con solo user-agent
   delata a Node ante Cloudflare; con el set completo de sec-ch-ua /
   sec-fetch el fingerprint se parece mucho más a Chrome real. */
function browserHeaders(ua) {
  return {
    "user-agent": ua || UA_DESK_WIN,
    "accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
    "accept-language": "es-ES,es;q=0.9,es-419;q=0.8,en;q=0.6",
    "sec-ch-ua": "\"Chromium\";v=\"124\", \"Google Chrome\";v=\"124\", \"Not-A.Brand\";v=\"99\"",
    "sec-ch-ua-mobile": "?0",
    "sec-ch-ua-platform": "\"Windows\"",
    "sec-fetch-dest": "document",
    "sec-fetch-mode": "navigate",
    "sec-fetch-site": "none",
    "sec-fetch-user": "?1",
    "upgrade-insecure-requests": "1"
  };
}

async function rawGet(url, ms, extra) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms || 15000);
  try {
    const host = hostOf(url);
    const h = Object.assign(browserHeaders(), extra || {});
    const ck = jarHeader(host);
    if (ck && !h.cookie) h.cookie = ck;
    const r = await fetch(url, { signal: ctrl.signal, redirect: "follow", headers: h });
    jarStore(host, r);
    return { status: r.status, ok: r.ok, text: () => r.text(), buf: () => r.arrayBuffer(), headers: r.headers, url: r.url };
  } finally { clearTimeout(t); }
}
/* v6 · GET con REINTENTOS: los 403/429 de Cloudflare son intermitentes;
   2 reintentos con espera exponencial recuperan la mayoría. */
const EMPTY_RESP = { status: 0, ok: false, text: async () => "", buf: async () => new ArrayBuffer(0), headers: new Map(), url: "" };
async function rawGetRetry(url, ms, extra) {
  let last = null;
  for (let i = 0; i < 3; i++) {
    try {
      const r = await rawGet(url, ms, extra);
      if (r.status !== 403 && r.status !== 429 && r.status !== 503) return r;
      last = r;
    } catch (e) { last = null; }   // excepción de red: NO guardar el Error como respuesta
    if (i < 2) await sleep(600 * (i + 1) * (i + 1));
  }
  return last || EMPTY_RESP;
}async function httpGet(url, ms, extra) {
  const r = await rawGetRetry(url, ms, extra);
  const text = await r.text();
  return { status: r.status, ok: r.ok, text, url: r.url, headers: r.headers };
}
async function postJson(url, body, ms, extra) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms || 15000);
  try {
    const r = await fetch(url, {
      method: "POST", signal: ctrl.signal, redirect: "follow",
      headers: Object.assign({ "content-type": "application/json", accept: "application/json", "user-agent": UA_DESK_WIN }, extra || {}),
      body: JSON.stringify(body || {})
    });
    return { status: r.status, ok: r.ok, text: await r.text(), url: r.url };
  } finally { clearTimeout(t); }
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* ---------- utilidades ---------- */
function hostOf(u) { try { return new URL(u).hostname.replace(/^www\./, ""); } catch (e) { return ""; } }
function absolutize(href, base) { try { return new URL(href, base).href; } catch (e) { return null; } }

/* POST crudo (form o json) — lo usan ok.ru y streamlare */
async function rawPost(url, body, ms, extra) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms || 12000);
  try {
    const r = await fetch(url, {
      method: "POST", body, signal: ctrl.signal, redirect: "follow",
      headers: Object.assign({ "user-agent": UA_DESK_WIN, "accept-language": "es,es-419;q=0.9,en;q=0.6" }, extra || {})
    });
    return { ok: r.ok, status: r.status, text: await r.text(), url: r.url };
  } finally { clearTimeout(t); }
}

function cleanTitle(t) {
  return String(t == null ? "" : t)
    .replace(/^[\s\u3000]*【[^】]*】/, "")
    .replace(/^[\s\u3000]*\[[^\]]*\]/, "")
    .replace(/^[\s\u3000]*\([^)]{2,30}\)\s*/, "")
    .replace(/\s+/g, " ")
    .replace(/[\s:：·–—-]+$/, "")
    .trim();
}
function normTitle(t) { return cleanTitle(String(t || "")).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim(); }

const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", "#39": "'" };
function unescapeHtml(s) {
  return String(s == null ? "" : s)
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&([a-z0-9#]+);/gi, (m, e) => ENT[e.toLowerCase()] || m);
}
function stripTags(s) { return unescapeHtml(String(s || "").replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim(); }

function b64uDecode(s) {
  const t = String(s || "").replace(/-/g, "+").replace(/_/g, "/");
  return Buffer.from(t + "=".repeat((4 - t.length % 4) % 4), "base64");
}

/* latinux: señales de doblaje latino vs sub */
const LATINO_RE = /latino|doblaje|doblado|espa[nñ]ol\s*latino|es-419|castellano/i;
const SUB_RE = /sub\s*-?\s*espan|subtitul|sub espa|vose|v\.o\.s\.e/i;
function isLatino(u, t) { return LATINO_RE.test(String(u) + " " + String(t)); }
function isSub(u, t) { return SUB_RE.test(String(u) + " " + String(t)); }

/* ranking 100% LATINO: puntuación de una página candidata.
   - señales latinas suman (doblaje, "latino" en URL/título, es-419…)
   - señales de SUB restan (para anime, sub-esp NO es lo pedido)
   - la app pidió TODO en latino: el orden lo decide este score */
function latinoScore(u, t) {
  const s = String(u) + " " + String(t || "");
  let sc = 0;
  if (LATINO_RE.test(s)) sc += 2;
  if (/latino/i.test(String(u))) sc += 2;
  if (/\b(esp|espanol|español|castellano|es)\b/i.test(String(t || ""))) sc += 1;
  if (SUB_RE.test(s)) sc -= 1.5;
  if (/\b(sub|subbed|vose|japones)\b/i.test(String(t || ""))) sc -= 0.5;
  return sc;
}

/* ════════════════════════════════════════════════════════════════
   PoW de FILEMOON — hash custom portado del chunk pow-*.js
   (sha256-leading-zero-bits con permutación propia del sitio)
   ════════════════════════════════════════════════════════════════ */
const FM_MASK = 0xffffffff, FM_BE = 512, FM_LT = FM_BE - 1, FM_DR = 2,
  FM_LR = 2654435761, FM_HR = 2246822519;
const fmRotl = (t, e) => ((t << e) | (t >>> (32 - e))) >>> 0;
function fmYe(s) {
  s[0] = (s[0] + s[1]) >>> 0; s[3] = fmRotl(s[3] ^ s[0], 16);
  s[2] = (s[2] + s[3]) >>> 0; s[1] = fmRotl(s[1] ^ s[2], 12);
  s[0] = (s[0] + s[1]) >>> 0; s[3] = fmRotl(s[3] ^ s[0], 8);
  s[2] = (s[2] + s[3]) >>> 0; s[1] = fmRotl(s[1] ^ s[2], 7);
}
function fmGr(t) {
  const s = [1779033703, 3144134277, 1013904242, 2773480762];
  for (let i = 0; i < t.length; i++) { s[0] = (s[0] + t[i]) >>> 0; s[0] = fmRotl(s[0], 7); fmYe(s); }
  for (let i = 0; i < 8; i++) fmYe(s);
  const r = new Uint32Array(FM_BE);
  for (let i = 0; i < FM_BE; i++) { fmYe(s); r[i] = (s[0] ^ s[2]) >>> 0; }
  for (let i = 0; i < FM_DR; i++) {
    for (let j = 0; j < FM_BE; j++) {
      const a = r[j] & FM_LT;
      let c = (r[j] + r[a]) >>> 0;
      c = fmRotl(c, 13);
      c = (c ^ (Math.imul(r[(j + 1) & FM_LT], FM_LR) >>> 0)) >>> 0;
      r[j] = c; s[0] = (s[0] ^ c) >>> 0; fmYe(s);
    }
  }
  const n = new Uint32Array(8), o = FM_BE / 8;
  for (let i = 0; i < 8; i++) {
    fmYe(s);
    let x = s[0];
    const a = i * o;
    for (let j = 0; j < o; j++) {
      const d = r[a + j];
      x = (x + d) >>> 0; x = fmRotl(x, 5); x = (x ^ (Math.imul(d, FM_HR) >>> 0)) >>> 0;
    }
    n[i] = (x ^ s[2]) >>> 0;
  }
  return n;
}
function fmLeading(t) {
  let e = 0;
  for (let i = 0; i < t.length; i++) {
    if (t[i] === 0) { e += 32; continue; }
    return e + Math.clz32(t[i]);
  }
  return e;
}
/* resuelve el PoW; cede el hilo cada 1024 intentos para no bloquear */
async function fmSolvePow(nonce, difficulty, msLimit) {
  if (difficulty <= 0) return "0";
  if (difficulty > CFG.powMaxDifficulty) throw new Error("PoW demasiado difícil (" + difficulty + " bits), pruebo otro servidor");
  const base = Buffer.from(nonce + ":", "latin1");
  const t0 = Date.now();
  for (let i = 0; i < 20_000_000; i++) {
    const h = fmGr(Buffer.concat([base, Buffer.from(String(i), "latin1")]));
    if (fmLeading(h) >= difficulty) return String(i);
    if ((i & 1023) === 0) {
      if (Date.now() - t0 > (msLimit || 25000)) return null;
      await sleep(0);
    }
  }
  return null;
}

/* descifra el playback de filemoon: AES-256-GCM.
   El orden de key_parts cambia por versión: probamos TODAS las
   combinaciones [v, 31-v] y [31-v, v] (y concatenación lineal como
   último recurso) hasta que el tag GCM valide. */
function fmDecryptPlayback(pb) {
  const parts = Array.isArray(pb.key_parts) ? pb.key_parts.filter(p => typeof p === "string" && p) : [];
  const iv = b64uDecode(pb.iv), payload = b64uDecode(pb.payload);
  const ct = payload.slice(0, -16), tag = payload.slice(-16);
  let v = 0;
  try { v = parseInt(String(pb.version).trim(), 10) || 0; } catch (e) { }
  const idx = [];
  if (v >= 1 && v <= 20) { idx.push([v - 1, 30 - v]); idx.push([30 - v, v - 1]); }
  for (let i = 0; i < Math.min(parts.length, 31); i++) {
    for (const j of [30 - i, i]) {
      if (j >= 0 && j < parts.length && j !== i) idx.push([i, j]);
    }
  }
  const tried = new Set();
  for (const [a, b] of idx) {
    const key = Buffer.concat([b64uDecode(parts[a]), b64uDecode(parts[b])]);
    if (key.length !== 32) continue;
    const k = a + ":" + b;
    if (tried.has(k)) continue;
    tried.add(k);
    try {
      const dec = crypto.createDecipheriv("aes-256-gcm", key, iv);
      dec.setAuthTag(tag);
      const pt = Buffer.concat([dec.update(ct), dec.final()]);
      return JSON.parse(pt.toString("utf-8"));
    } catch (e) { /* siguiente combinación */ }
  }
  throw new Error("ninguna combinación de key_parts validó (filemoon)");
}

/* ════════════════════════════════════════════════════════════════
   VERIFICACIÓN de que un vídeo es REPRODUCIBLE (de verdad)
   · m3u8/txt HLS  → GET y mirar #EXTM3U
   · mp4           → Range: bytes=0-999 y mirar 206 + tamaño
   Devuelve {ok, http, kind, head} — head=primera tajada de bytes.
   ════════════════════════════════════════════════════════════════ */
async function verifyVideo(url, referer) {
  try {
    const isHls = /\.(m3u8|txt)(\?|$)/i.test(url) || /\.urlset\//i.test(url);
    /* intento con y sin referer: unos CDN exigen el referer de la web
       (filemoon) y otros lo PROHÍBEN por hotlink (mp4upload → 403) */
    const attempt = async (ref) => {
      const headers = {
        "user-agent": UA_DESK_WIN,
        "range": isHls ? undefined : "bytes=0-1023",
        "accept": isHls ? "*/*" : "video/webm,video/ogg,video/*;q=0.9,*/*;q=0.5"
      };
      if (ref) headers["referer"] = ref;
      return await rawGet(url, 14000, headers);
    };
    let r = await attempt(referer);
    if (!r.ok && referer) r = await attempt("");
    if (!r.ok) return { ok: false, http: r.status };
    const buf = Buffer.from(await r.buf());
    if (!buf || !buf.length) return { ok: false, http: r.status, why: "vacío" };
    if (isHls) {
      const head = buf.slice(0, 512).toString("latin1");
      if (head.indexOf("#EXTM3U") >= 0) return { ok: true, http: r.status, kind: "hls", head };
      return { ok: false, http: r.status, why: "sin #EXTM3U" };
    }
    // mp4/webm: cabecera de archivo de vídeo — si el GET devuelve HTML
    // (página intermedia tipo fireload), NO es un vídeo: se rechaza
    const head = buf.slice(0, 64).toString("latin1");
    const looksVideo = head.startsWith("ftyp") || head.slice(4, 8) === "ftyp" || buf[0] === 0x1A || buf[0] === 0x00;
    const isHtml = /<html|<!doctype/i.test(head) || (r.headers.get("content-type") || "").includes("text/html");
    if (r.status === 200 || r.status === 206) {
      const len = parseInt((r.headers.get("content-range") || r.headers.get("content-length") || "0").split("/").pop(), 10);
      if (!looksVideo || isHtml) return { ok: false, http: r.status, why: "HTML/no-vídeo" };
      return { ok: true, http: r.status, kind: "mp4", head, size: len || buf.length };
    }
    return { ok: false, http: r.status };
  } catch (e) {
    return { ok: false, why: String(e && e.message || e).slice(0, 60) };
  }
}

/* ════════════════════════════════════════════════════════════════
   EXTRACTORES DE REPRODUCTORES EMBEBIDOS
   Cada uno recibe la URL del embed y devuelve {src, quals[], host}.
   Devuelven SOLO URLs verificables (el llamador verifica aparte).
   ════════════════════════════════════════════════════════════════ */

/* -- unpacker eval(p,a,c,k,e,d) — el truco de streamwish/voe/etc.
   v6: TRES variantes que se ven en la red:
   1) clásico: }('payload',A,C,'k1|k2')
   2) nuevo swhoi/voe: }('payload',A,C,'k1|k2'.split('|'))
   3) mismo con comillas dobles -- */
function unpackJs(html) {
  let m = html.match(/return p\}\(\x27([\s\S]*?)\x27,(\d+),(\d+),\x27([\s\S]*?)\x27\.split\(\x27\|\x27\)/);
  if (!m) m = html.match(/\}\(\x27((?:[^\x27\\]|\\.)+)\x27,(\d+),(\d+),\x27([^\x27]*)\x27/);
  if (!m) m = html.match(/\}\("((?:[^"\\]|\\.)+)",(\d+),(\d+),"([^"]*)"/);
  if (!m) return null;
  let p = m[1];
  const a = parseInt(m[2], 10), c0 = parseInt(m[3], 10);
  const k = m[4].split("|");
  let c = c0;
  while (c--) if (k[c]) p = p.replace(new RegExp("\\b" + c.toString(a) + "\\b", "g"), k[c]);
  return p;
}

/* -- MP4UPLOAD: el mp4 sale directo en el HTML del embed -- */
async function extractMp4Upload(embedUrl) {
  const r = await httpGet(embedUrl, 12000, { "user-agent": UA_DESK });
  if (!r.ok) throw new Error("mp4upload HTTP " + r.status);
  const m = r.text.match(/https?:\/\/[a-z0-9.-]+mp4upload\.com:\d+\/d\/[a-z0-9]+\/video\.mp4/i)
    || r.text.match(/https?:\/\/[a-z0-9.-]+mp4upload\.com[^"'\s<>]+?\.mp4[^"'\s<>]*/i);
  if (!m) throw new Error("mp4upload sin vídeo");
  return { src: m[0], quals: [{ label: "MP4", url: m[0] }], host: "mp4upload" };
}

/* -- DOOD (doodstream y clones): pass_md5 + token -- */
async function extractDood(embedUrl) {
  let r = await httpGet(embedUrl, 12000, { "user-agent": UA_DESK });
  if (!r.ok) throw new Error("dood HTTP " + r.status);
  if (/[?&]c=[^&]*f="/.test(r.text.slice(0, 400))) { }
  // si saltó a otro dominio (my3cloud.com etc.) ya lo siguió fetch
  const m = r.text.match(/\$\.\get\('([^']*pass_md5[^']*)'/) || r.text.match(/["'](\/pass_md5\/[^"']+)["']/);
  const tokM = r.text.match(/token=([a-z0-9]{20,})/i);
  if (!m || !tokM) throw new Error("dood sin pass_md5");
  const pm = absolutize(m[1], r.url);
  const token = tokM[1];
  const rp = await httpGet(pm, 12000, { "user-agent": UA_DESK, "referer": r.url });
  if (!rp.ok || !rp.text.startsWith("http")) throw new Error("dood pass_md5 HTTP " + rp.status);
  // makePlay(): 10 chars aleatorios + ?token=…&expiry=now
  let rnd = "";
  for (let i = 0; i < 10; i++) rnd += "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789"[Math.floor(Math.random() * 62)];
  const finalUrl = rp.text.trim() + rnd + "?token=" + token + "&expiry=" + Date.now();
  return { src: finalUrl, quals: [{ label: "MP4", url: finalUrl }], host: "dood" };
}

/* -- STREAMWISH (streamwish/swhoi/voe-family jwplayer): unpack → links.hls* -- */
async function extractStreamwish(embedUrl) {
  const UA_D = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
  // streamwish.to sirve una página "Loading...": el player real vive en el
  // espejo swhoi.com con el mismo código de vídeo → probar ambos
  const urls = [embedUrl];
  const m = embedUrl.match(/\/e\/([a-z0-9]+)/i);
  if (m && !/swhoi\.com/i.test(embedUrl)) urls.push("https://swhoi.com/e/" + m[1]);
  let js = null, rurl = embedUrl;
  for (const u of urls) {
    try {
      const r = await httpGet(u, 12000, { "user-agent": UA_D });
      if (!r.ok) continue;
      let html = r.text;
      if (html.indexOf("main.js") >= 0 && html.indexOf("eval") < 0) {
        await sleep(700);
        const r2 = await httpGet(u, 15000, { "user-agent": UA_D, "referer": u });
        if (r2.ok) html = r2.text;
      }
      if (html.indexOf("eval") >= 0 || /var\s+links/.test(html)) { js = unpackJs(html) || html; rurl = r.url || u; break; }
    } catch (e) { }
  }
  if (!js) throw new Error("streamwish sin player (embed y espejo vacíos)");
  const linksM = js.match(/var\s+links\s*=\s*\{([\s\S]*?)\};/);
  let candidates = [];
  if (linksM) {
    const pairs = linksM[1].match(/"(hls\d?)"\s*:\s*"([^"]+)"/g) || [];
    for (const p of pairs) {
      const mm = p.match(/"(hls\d?)"\s*:\s*"([^"]+)"/);
      let u2 = mm[2].replace(/\\\//g, "/");
      if (u2.startsWith("/")) u2 = absolutize(u2, rurl);
      candidates.push({ key: mm[1], url: u2 });
    }
  }
  if (!candidates.length) {
    const seen = new Set();
    for (const mm of js.matchAll(/https?:\/\/[^"'\s\\]+?(?:\.m3u8|\.urlset\/master\.txt)[^"'\s\\]*/gi)) {
      const u2 = mm[0].replace(/\\\//g, "/");
      if (!seen.has(u2)) { seen.add(u2); candidates.push({ key: "hls", url: u2 }); }
    }
  }
  if (!candidates.length) throw new Error("streamwish sin links");
  const order = { hls2: 0, hls4: 1, hls3: 2, hls: 3 };
  candidates.sort((a, b) => (order[a.key] ?? 9) - (order[b.key] ?? 9));
  return { src: candidates[0].url, quals: candidates.map(c => ({ label: c.key.toUpperCase(), url: c.url })), host: hostOf(embedUrl) };
}

/* -- FILEMOON (y clones "Byse frontend"): PoW + AES-GCM -- */
async function extractFilemoon(embedUrl, depth) {
  const code = (embedUrl.match(/\/e\/([a-z0-9]+)/i) || [])[1];
  if (!code) throw new Error("filemoon sin código");
  const origin = new URL(embedUrl).origin;
  const page = await httpGet(embedUrl, 12000, { "user-agent": UA_DESK });
  if (!page.ok) throw new Error("filemoon HTTP " + page.status);
  const embedParent = "https://latanime.org/"; // referer habitual del embed
  const base = {
    "user-agent": UA_DESK_WIN,
    "referer": origin + "/e/" + code,
    "origin": origin,
    "x-embed-origin": hostOf(embedParent)
  };
  // 1) captcha challenge
  const cap = await postJson(origin + "/api/videos/" + code + "/embed/captcha", {}, 12000, base);
  if (!cap.ok) throw new Error("filemoon captcha HTTP " + cap.status);
  const capJ = JSON.parse(cap.text);
  if (!capJ.pow_nonce) throw new Error("filemoon sin challenge");
  // 2) resolver PoW (hash custom, ~2-8 s según dificultad)
  const sol = await fmSolvePow(capJ.pow_nonce, capJ.pow_difficulty || 16, 25000);
  if (sol == null) throw new Error("PoW sin solución a tiempo");
  // 3) verificar → token
  const ver = await postJson(origin + "/api/videos/" + code + "/embed/captcha/verify",
    { pow_token: capJ.pow_token, solution: sol }, 12000, base);
  if (!ver.ok) throw new Error("filemoon verify HTTP " + ver.status);
  const verJ = JSON.parse(ver.text);
  if (verJ.status !== "ok" || !verJ.token) throw new Error("filemoon captcha rechazado: " + (verJ.reason || "?"));
  // 4) playback (POST, body {"fingerprint":{}} — el server lo exige)
  const pb = await fetch(origin + "/api/videos/" + code + "/embed/playback", {
    method: "POST", redirect: "follow",
    headers: Object.assign({ "content-type": "application/json", accept: "application/json, text/plain, */*", "x-captcha-token": verJ.token }, base),
    body: JSON.stringify({ fingerprint: {} })
  });
  const pbText = await pb.text();
  if (!pb.ok) throw new Error("filemoon playback HTTP " + pb.status);
  const pbJ = JSON.parse(pbText);
  if (!pbJ.playback) throw new Error("filemoon playback vacío");
  // 5) descifrar AES-GCM → sources
  const info = fmDecryptPlayback(pbJ.playback);
  const srcs = (info.sources || []).filter(s => s && s.url);
  if (!srcs.length) throw new Error("filemoon sin sources");
  srcs.sort((a, b) => (b.height || 0) - (a.height || 0));
  return { src: srcs[0].url, quals: srcs.map(s => ({ label: s.label || s.quality || "HLS", url: s.url })), host: hostOf(embedUrl) };
}

/* -- VOE: eval-packed con config en base64.
   v6: voe.sx sirve primero una página "Redirecting..." que manda por JS a
   un dominio espejo aleatorio (allisonargueworker.com etc.) — se sigue ese
   salto antes de buscar el player. -- */
async function extractVoe(embedUrl) {
  let r = await httpGet(embedUrl, 12000, { "user-agent": UA_DESK });
  if (!r.ok) throw new Error("voe HTTP " + r.status);
  let html = r.text;
  // salto JS a espejo: window.location.href = 'https://mirror/e/code'
  for (let hop = 0; hop < 2; hop++) {
    const lm = html.match(/window\.location\.href\s*=\s*['"]([^'"]+)['"]/);
    if (!lm || !/^https?:\/\//i.test(lm[1])) break;
    r = await httpGet(lm[1], 12000, { "user-agent": UA_DESK, "referer": embedUrl });
    html = r.text;
    if (r.ok && !/Redirecting\.\.\./i.test(html)) break;
  }
  const js = unpackJs(html) || html;
  // voe guarda sources en JSON escondido: "[{...file:...}]" tras atob o directo
  const m = js.match(/"(?:hls|mp4|source|file)"\s*:\s*"(https?:\/\/[^"]+)"/i) ||
    js.match(/'(?:hls|mp4|source|file)'\s*:\s*'(https?:\/\/[^']+)'/i) ||
    js.match(/(https?:\/\/[^"'\s\\]+\.m3u8[^"'\s\\]*)/) ||
    js.match(/(https?:\/\/[^"'\s\\]+\.mp4[^"'\s\\]*)/);
  if (!m) throw new Error("voe sin sources");
  const u = m[1].replace(/\\\//g, "/");
  return { src: u, quals: [{ label: /\.m3u8/i.test(u) ? "HLS" : "MP4", url: u }], host: "voe" };
}

/* -- VIMEOS (xvideosharing family): página "Loading video" con form
   POST (op=embed&file_code=…&pg_challenge=…) → player con sources -- */
async function extractVimeos(embedUrl) {
  const r = await httpGet(embedUrl, 12000, { "user-agent": UA_DESK, "referer": "https://" + hostOf(embedUrl) + "/" });
  if (!r.ok) throw new Error("vimeos HTTP " + r.status);
  let html = r.text;
  // form de challenge → POST con los hidden inputs (el CDN exige el header
  // cookie aunque vaya vacío y el referer del propio embed)
  const fields = {};
  for (const mm of html.matchAll(/<input[^>]*type="hidden"[^>]*name="([^"]+)"[^>]*value="([^"]*)"/g)) fields[mm[1]] = mm[2];
  if (fields.op) {
    const body = Object.entries(fields).map(([k, v]) => encodeURIComponent(k) + "=" + encodeURIComponent(v)).join("&");
    const r2 = await rawPost(r.url || embedUrl, body, 15000, {
      "user-agent": UA_DESK, "content-type": "application/x-www-form-urlencoded",
      "referer": embedUrl, "origin": "https://" + hostOf(embedUrl), "cookie": ""
    });
    if (r2.ok) html = r2.text;
  }
  // el HTML crudo puede traer el m3u8 directo; unpackJs SOLO si el crudo
  // no tiene nada (el unpacker a veces revienta el string del player)
  let js = html;
  const quals = [];
  const seen = new Set();
  const collect = (txt) => {
    for (const mm of txt.matchAll(/(https?:\/\/[^"'\s\\]+(?:\.m3u8|\.mp4)[^"'\s\\]*)/gi)) {
      const u = mm[1].replace(/\\\//g, "/");
      if (!seen.has(u)) { seen.add(u); quals.push({ label: /\.m3u8/i.test(u) ? "HLS" : "MP4", url: u }); }
    }
  };
  collect(js);
  if (!quals.length) {
    const up = unpackJs(js);
    if (up) collect(up);
  }
  if (!quals.length) throw new Error("vimeos sin sources");
  // los m3u8 de vimeos van firmados por "xvs-playback-guard" (JS del lado
  // del navegador): NO se pueden servir desde el server. Se devuelven como
  // PLAYER EMBED (mode:"embed") — la app carga el embed en un iframe y el
  // guard firma desde el navegador del usuario. Duración medida del HTML
  // (formato empaquetado "|5806|duration|" o JSON "duration":5806).
  const durMatch = html.match(/\|(\d{3,6})\|duration\|/i) || html.match(/"duration"\s*:\s*"?(\d{3,6})/i) || html.match(/duration[=:]\s*"?(\d{3,6})/i);
  return { src: quals[0].url, quals: quals.slice(0, 4), host: hostOf(embedUrl), mode: "embed", embedUrl, durationSec: durMatch ? parseInt(durMatch[1], 10) : null };
}

/* -- V6 · EXTRACTOR GENÉRICO "player desconocido": muchos embeds pequeños
   (listeamed, streamsb, vidmoly…) usan el mismo esquema: página
   "Loading..." con window.location.replace(URL?token) que hay que seguir
   CON la cookie de sesión, y luego el HTML del player trae el m3u8/mp4
   a cielo abierto o dentro de un eval-packer. -- */
async function extractGenericPlayer(embedUrl) {
  const host = hostOf(embedUrl);
  let r = await httpGet(embedUrl, 12000, { "user-agent": UA_DESK, "referer": "https://" + host + "/" });
  if (!r.ok && r.status !== 403) throw new Error("generic HTTP " + r.status);
  let html = r.text;
  // hasta 2 saltos de window.location.replace / location.href
  for (let hop = 0; hop < 2; hop++) {
    const lm = html.match(/window\.location\.replace\(['"]([^'"]+)['"]\)/) || html.match(/location\.href\s*=\s*['"]([^'"]+)['"]/);
    if (!lm) break;
    const nu = absolutize(lm[1].replace(/&amp;/g, "&"), r.url || embedUrl);
    if (!nu || nu === embedUrl) break;
    r = await httpGet(nu, 12000, { "user-agent": UA_DESK, "referer": embedUrl });
    html = r.text;
    if (r.ok && html.length > 2000) break;
  }
  if (!html) throw new Error("generic sin HTML");
  // vídeos a cielo abierto o tras unpacker
  const quals = [];
  const seen = new Set();
  const collect = txt => {
    for (const mm of txt.matchAll(/(https?:\/\/[^"'\s\\]+(?:\.m3u8|\.mp4)[^"'\s\\]*)/gi)) {
      const u = mm[1].replace(/\\\//g, "/");
      if (!seen.has(u)) { seen.add(u); quals.push({ label: /\.m3u8/i.test(u) ? "HLS" : "MP4", url: u }); }
    }
    // player sources JSON: {"file":"https://...","label":"720p"}
    for (const mm of txt.matchAll(/"file"\s*:\s*"(https?:\/\/[^"]+)"/g)) {
      const u = mm[1].replace(/\\\//g, "/");
      if (/\.m3u8|\.mp4/i.test(u) && !seen.has(u)) { seen.add(u); quals.push({ label: "HLS", url: u }); }
    }
  };
  collect(html);
  const up = unpackJs(html);
  if (up) collect(up);
  if (!quals.length) throw new Error("generic sin sources");
  return { src: quals[0].url, quals: quals.slice(0, 4), host: hostOf(embedUrl) };
}

/* -- v6 · NUPLOAD (nupload.my / nupload.me): jwplayer con URL partida en
   base64-ofuscado. Los nombres de variables ROTAN en cada carga, así que
   se detecta el patrón: var X = ""; ARR.forEach(v => X += String.from-
   CharCode(parseInt(atob(v).replace(/\D/g,'')) - K)) y el array ARR se
   localiza por su declaración (con comillas simples o dobles). -- */
async function extractNupload(embedUrl) {
  const r = await httpGet(embedUrl, 12000, { "user-agent": UA_DESK, "referer": "https://" + hostOf(embedUrl) + "/" });
  if (!r.ok) throw new Error("nupload HTTP " + r.status);
  const html = r.text;
  // 1) localizar el bucle forEach con fromCharCode + atob (en ese orden real)
  let loopM = html.match(/(\w+)\.forEach\(function\s*\w*\s*\(\s*\w+\s*\)\s*\{[^{}]*fromCharCode[^{}]*atob[^{}]*\}/);
  // v6.1: variante map(): ARR.map(v => String.fromCharCode(...)) — misma ofuscación
  if (!loopM) loopM = html.match(/(\w+)\.map\(function\s*\w*\s*\(\s*\w+\s*\)\s*\{[^{}]*fromCharCode[^{}]*atob[^{}]*\}/);
  // v6.1: bucle for clásico: for(i=0;i<ARR.length;i++)
  if (!loopM) loopM = html.match(/for\s*\([^)]*\bw?\s*<\s*(\w+)\.length[^)]*\)\s*\{[^{}]*fromCharCode[^{}]*atob/);
  if (loopM) {
    // v6.2: el array a veces va con nombre distinto al del bucle — buscar
    // CUALQUIER array de strings base64 del doc y decodificarlos todos
  }
  // 2) recolectar TODOS los arrays de strings del HTML y decodificar los
  //    que produzcan una URL http (tolerante a rotación de nombres)
  const kM = html.match(/-\s*(\d{6,8})\s*\)/);
  const K = kM ? parseInt(kM[1], 10) : null;
  const seszM = html.match(/sesz\s*=\s*"([A-Za-z0-9]{15,80})"/);
  let url = "";
  const tryDecode = (parts) => {
    let u = "";
    for (const p of parts) {
      const b64 = p.slice(1, -1);
      try {
        const num = parseInt(Buffer.from(b64, "base64").toString("utf8").replace(/\D/g, ""), 10);
        if (!isFinite(num)) continue;
        const code = num - (K != null ? K : 5248223);
        if (code > 31 && code < 0x2fff) u += String.fromCharCode(code);
      } catch (e) { }
    }
    return /^https?:\/\//i.test(u) ? u : null;
  };
  for (const declM of html.matchAll(/=\s*\[\s*(['"][^'"]{3,80}['"](?:\s*,\s*['"][^'"]{3,80}['"])+)\s*\]/g)) {
    const parts = declM[1].match(/(['"])([^'"]{3,80})\1/g) || [];
    if (parts.length < 10) continue;   // el array del player es largo (URLs ~60 chars)
    const u = tryDecode(parts);
    if (u) { url = u; break; }
  }
  if (!url && loopM) {
    // último recurso: array por nombre (bucle forEach clásico)
    const arrName = loopM[1];
    const declM2 = html.match(new RegExp("(?:var\\s+)?" + arrName + "\\s*=\\s*\\[\\s*([\\s\\S]{10,4000}?)\\]"));
    if (declM2) {
      const parts = declM2[1].match(/(['"])([^'"]{3,80})\1/g) || [];
      url = tryDecode(parts) || "";
    }
  }
  if (!url) throw new Error("nupload sin array ofuscado");
  if (seszM) url += (url.includes("?") ? "&" : "?") + "s=" + seszM[1];
  return { src: url, quals: [{ label: /\.m3u8/i.test(url) ? "HLS" : "MP4", url }], host: hostOf(embedUrl) };
}

/* -- v6 · EMBED69 (embed69.org / red cuevana): los enlaces van CIFRADOS
   en dataLink (AES-256-CBC, IV = primeros 16 bytes) y la clave es
   SHA-256(LINK_CHALLENGE + LINK_SALT) — ambos VAN EN EL PROPIO HTML.
   Devuelve los embeds por idioma (LAT优先). -- */
async function extractEmbed69(pageUrl) {
  // ojo: /vidurl/ es quisquilloso — con el set completo de sec-fetch de
  // navegador responde 444; con UA simple + referer correcto va fino
  const r = await httpGet(pageUrl, 15000, {
    "user-agent": UA_DESK,
    "accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "accept-language": "es,es;q=0.9",
    "sec-fetch-dest": "iframe",
    "sec-fetch-mode": "navigate",
    "sec-fetch-site": "same-origin",
    "referer": "https://" + hostOf(pageUrl) + "/"
  });
  if (!r.ok) throw new Error("embed69 HTTP " + r.status);
  const html = r.text;
  const chM = html.match(/LINK_CHALLENGE\s*=\s*['"]([a-f0-9]+)['"]/);
  const saM = html.match(/LINK_SALT\s*=\s*['"]([a-f0-9]+)['"]/);
  const dlM = html.match(/let\s+dataLink\s*=\s*(\[[\s\S]*?\]);\s*\n/);
  if (!chM || !saM || !dlM) throw new Error("embed69 sin dataLink/challenge");
  const key = crypto.createHash("sha256").update(chM[1] + saM[1]).digest();
  let data = null;
  try { data = JSON.parse(dlM[1]); } catch (e) {
    // los escapes pueden venir dobles dentro del HTML
    try { data = JSON.parse(dlM[1].replace(/\\"/g, '"')); } catch (e2) { throw new Error("embed69 json"); }
  }
  const out = [];
  const langOrder = { LAT: 0, ESP: 1, SUB: 2, VOSE: 2, JAP: 3, KOR: 4 };
  const entries = [];
  for (const lang of data) {
    for (const emb of (lang.sortedEmbeds || [])) entries.push({ lang: lang.video_language, emb });
  }
  entries.sort((a, b) => (langOrder[a.lang] ?? 9) - (langOrder[b.lang] ?? 9));
  for (const { lang, emb } of entries) {
    try {
      const raw = Buffer.from(emb.link, "base64");
      const dec = crypto.createDecipheriv("aes-256-cbc", key, raw.slice(0, 16));
      const pt = Buffer.concat([dec.update(raw.slice(16)), dec.final()]).toString("utf8").replace(/`/g, "").trim();
      if (/^https?:\/\//i.test(pt)) out.push({ url: pt, server: emb.servername, lang });
    } catch (e) { /* siguiente */ }
    if (out.length >= 8) break;
  }
  if (!out.length) throw new Error("embed69 sin enlaces descifrables");
  return out;
}

/* registro de extractores por host */
const EXTRACTORS = [
  { re: /nupload\.m[ey]|nuupload/i, fn: extractNupload, name: "nupload" },
  { re: /mp4upload\.com/i, fn: extractMp4Upload, name: "mp4upload" },
  { re: /dood(s|so|stream)?\.|ds2?play|my3cloud|d000d|d000d\.com|doodcdn|do7go|doothost|dood\./i, fn: extractDood, name: "dood" },
  { re: /streamwish|swhoi|swhd|wishfast|streamwish\.|fembed9hd|hsdg|hglink/i, fn: extractStreamwish, name: "streamwish" },
  { re: /filemoon|moon\.sx|kerapoxy|movieshd\.|vadplay|filemoon/i, fn: extractFilemoon, name: "filemoon" },
  { re: /voe\.|voe-|audaciousdefiant|tandisrael|throttlecompetent/i, fn: extractVoe, name: "voe" },
  { re: /uqload/i, fn: extractUqload, name: "uqload" },
  { re: /ok\.ru|odnoklassniki/i, fn: extractOkru, name: "ok.ru" },
  { re: /streamtape|stape\.|tape\.|strcloud|streamta/i, fn: extractStreamtape, name: "streamtape" },
  { re: /mixdrop|mixdr|mdy[0-9]?\./i, fn: extractMixdrop, name: "mixdrop" },
  { re: /streamlare|slwatch|lare/i, fn: extractStreamlare, name: "streamlare" },
  { re: /vidhide|vid\.{0,2}hide|hidev|vidhidepro/i, fn: extractVidhide, name: "vidhide" },
  { re: /filelions|lion|fembed|fe\-?4k|vcloud|mvvid/i, fn: extractFembedLike, name: "fembed" },
  { re: /vimeos|xvideosharing|videobin|looyao|gofile/i, fn: extractVimeos, name: "vimeos" },
  /* v6: los embeds sin extractor dedicado ya NO se descartan — el genérico
     les sigue los redirects JS con cookies y busca el vídeo en el player */
  { re: /listeamed|streamsb|sbplay|vidmoly|streamhub|luluvdo|vidstream|streamplay|playnixes|hgplaycdn|medixiru|peytonee|okkim|videoapp|dailymotion/i, fn: extractGenericPlayer, name: "generico" },
  { re: /.*/, fn: extractGenericPlayer, name: "generico" }
];

/* -- UQLOAD: jwplayer empaquetado (p,a,c,k,e,d) → file: …master.m3u8.
     OJO: el token del m3u8 vive ~1 min → el llamador debe verificar YA -- */
async function extractUqload(embedUrl) {
  const r = await httpGet(embedUrl, 12000, { "user-agent": UA_DESK, "referer": "https://uqload.com/" });
  if (!r.ok) throw new Error("uqload HTTP " + r.status);
  let js = unpackJs(r.text) || r.text;
  const m = js.match(/file\s*:\s*["'](https?:\/\/[^"']+\.m3u8[^"']*)["']/i)
    || js.match(/["'](https?:\/\/[^"']*uqload[^"']*\.m3u8[^"']*)["']/i)
    || js.match(/["'](https?:\/\/[^"']+\.mp4[^"']*)["']/i);
  if (!m) throw new Error("uqload sin file");
  const u = m[1].replace(/\\\//g, "/");
  return { src: u, quals: [{ label: /\.m3u8/i.test(u) ? "HLS" : "MP4", url: u }], host: "uqload", fast: true };
}

/* -- OK.RU: POST /dk cmd=videoPlayerMetadata → videos[] mp4 + hlsManifestUrl -- */
async function extractOkru(embedUrl) {
  const vid = (embedUrl.match(/videoembed\/(\d+)/) || embedUrl.match(/[?&](?:id|mid)=(\d+)/) || [])[1];
  if (!vid) throw new Error("ok.ru sin id");
  const body = "cmd=videoPlayerMetadata&mid=" + vid;
  const r = await httpGet("https://ok.ru/dk", 14000, {
    "user-agent": UA_DESK, "content-type": "application/x-www-form-urlencoded",
    "referer": "https://ok.ru/videoembed/" + vid, "origin": "https://ok.ru"
  });
  // httpGet es GET; ok.ru también acepta el cmd por query
  let text = r.text;
  let d = null;
  try { d = JSON.parse(text); } catch (e) {
    const r2 = await rawPost("https://ok.ru/dk", body, 14000, {
      "user-agent": UA_DESK, "content-type": "application/x-www-form-urlencoded",
      "referer": "https://ok.ru/videoembed/" + vid
    });
    if (!r2.ok) throw new Error("ok.ru HTTP " + r2.status);
    text = r2.text; d = JSON.parse(text);
  }
  if (d && d.error) throw new Error("ok.ru: " + d.error);
  const quals = [];
  if (d.hlsManifestUrl) quals.push({ label: "HLS", url: d.hlsManifestUrl });
  for (const v of (d.videos || [])) if (v.url) quals.push({ label: v.name || "MP4", url: v.url });
  if (!quals.length) throw new Error("ok.ru sin vídeos");
  // mp4 "mobile" primero: responden mejor que el manifiesto HLS
  const mp4 = quals.find(q => /\.mp4/i.test(q.url));
  return { src: (mp4 || quals[0]).url, quals, host: "ok.ru" };
}

/* -- STREAMTAPE: <span id="robotlink">'parte1' + 'parte2' → get_video -- */
async function extractStreamtape(embedUrl) {
  const r = await httpGet(embedUrl, 12000, { "user-agent": UA_DESK, "referer": embedUrl });
  if (!r.ok) throw new Error("streamtape HTTP " + r.status);
  // robotlink: 'xxxxx' + 'yyyyy' donde xxxx es el sufijo del host
  let m = r.text.match(/robotlink[^>]*>.*?'([^']{4,20})'\s*\+\s*'([^']*stream[^']*)'/is)
    || r.text.match(/\.innerHTML\s*=\s*'([^']{4,20})'\s*\+\s*'([^']+)'/);
  if (!m) {
    // variante nueva: getElementById('robotlink').innerHTML = 'a'+'b' con directo get_video
    m = r.text.match(/'([^']{4,20})'\s*\+\s*'(\/?get_video[^']*)'/);
    if (!m) throw new Error("streamtape sin robotlink");
  }
  let path = (m[1] + m[2]).replace(/\\\//g, "/");
  const u = absolutize(path, r.url || embedUrl);
  if (!u) throw new Error("streamtape url no válida");
  return { src: u, quals: [{ label: "MP4", url: u }], host: "streamtape" };
}

/* -- MIXDROP: MDCore.wurl="…" (eval-packer) → mp4 -- */
async function extractMixdrop(embedUrl) {
  const r = await httpGet(embedUrl, 12000, { "user-agent": UA_DESK, "referer": embedUrl });
  if (!r.ok) throw new Error("mixdrop HTTP " + r.status);
  let js = unpackJs(r.text) || r.text;
  let m = js.match(/wurl\s*=\s*"([^"]+)"/) || js.match(/wurl\s*=\s*'([^']+)'/);
  if (m) {
    let u = m[1].replace(/\\\//g, "/");
    if (!/^https?:/i.test(u)) u = absolutize(u, "https://" + hostOf(embedUrl));
    return { src: u, quals: [{ label: "MP4", url: u }], host: "mixdrop" };
  }
  m = js.match(/(https?:\/\/[^"'\s<>]+\.mp4[^"'\s<>]*)/i);
  if (!m) throw new Error("mixdrop sin wurl");
  return { src: m[1], quals: [{ label: "MP4", url: m[1] }], host: "mixdrop" };
}

/* -- STREAMLARE: API POST /api/video/stream/get {id} -- */
async function extractStreamlare(embedUrl) {
  const id = (embedUrl.match(/\/e\/([a-z0-9]+)/i) || [])[1];
  if (!id) throw new Error("streamlare sin id");
  const r = await rawPost("https://streamlare.com/api/video/stream/get",
    JSON.stringify({ id }), 14000,
    { "user-agent": UA_DESK, "content-type": "application/json", "referer": embedUrl, "origin": "https://streamlare.com" });
  if (!r.ok) throw new Error("streamlare HTTP " + r.status);
  const d = JSON.parse(r.text);
  const quals = [];
  for (const [label, file] of Object.entries((d && d.result && d.result.file) || {})) {
    if (file) quals.push({ label: label.toUpperCase(), url: file });
  }
  // fallback: id inválido →{"status":"error"}
  if (!quals.length) {
    const single = d && d.result && (d.result.file || d.result.url);
    if (!single) throw new Error("streamlare: " + ((d && d.message) || "sin file"));
    quals.push({ label: "MP4", url: single });
  }
  return { src: quals[0].url, quals, host: "streamlare" };
}

/* -- VIDHIDE: igual que streamwish (jwplayer + eval packer) -- */
async function extractVidhide(embedUrl) {
  const r = await httpGet(embedUrl, 12000, { "user-agent": UA_DESK, "referer": embedUrl });
  if (!r.ok) throw new Error("vidhide HTTP " + r.status);
  const js = unpackJs(r.text) || r.text;
  const m = js.match(/(https?:\/\/[^"'\s\\]+\.m3u8[^"'\s\\]*)/i) || js.match(/(https?:\/\/[^"'\s\\]+\.mp4[^"'\s\\]*)/i);
  if (!m) throw new Error("vidhide sin source");
  return { src: m[1], quals: [{ label: "HLS", url: m[1] }], host: "vidhide" };
}

/* -- FEMBED-LIKE (filelions/fembed/vcloud): API /api/source/{id} → JSON -- */
async function extractFembedLike(embedUrl) {
  const id = (embedUrl.match(/\/(?:v|e)\/([a-z0-9-]{6,})/i) || [])[1];
  if (!id) throw new Error("fembed sin id");
  const base = "https://" + hostOf(embedUrl).replace(/^www\./, "");
  const r = await rawPost(base + "/api/source/" + id, "", 14000,
    { "user-agent": UA_DESK, "referer": embedUrl, "content-type": "application/x-www-form-urlencoded" });
  if (!r.ok) throw new Error("fembed HTTP " + r.status);
  let d = null;
  try { d = JSON.parse(r.text); } catch (e) { throw new Error("fembed json"); }
  const files = (d && d.files) || (d && d.result) || [];
  const quals = [];
  for (const f of files) {
    if (f && f.file && f.file.startsWith("http")) quals.push({ label: f.label || "MP4", url: f.file });
  }
  if (!quals.length) throw new Error("fembed: " + ((d && d.message) || "sin files"));
  // el último suele ser la calidad más alta
  return { src: quals[quals.length - 1].url, quals, host: hostOf(embedUrl) };
}
function extractorFor(u) {
  for (const e of EXTRACTORS) if (e.re.test(u)) return e;
  return null;
}

/* ════════════════════════════════════════════════════════════════
   BUSCADORES — multi-engine con failover automático
   ════════════════════════════════════════════════════════════════ */
/* v6 · hosts basura ampliados: resultados de buscador que NUNCA tienen el
   vídeo (guías TV, fichas de crítica, tiendas, plataformas de pago) —
   abrirlos solo quema el presupuesto de tiempo del resolve */
const BAD_HOSTS = /(reddit|youtube|wikipedia|facebook|tiktok|instagram|twitter|x\.com|amazon|myanimelist|anilist|jikan|imdb|rotten|mubi|letterboxd|crunchyroll|netflix|primevideo|hbo|disneyplus|filmaffinity|pinterest|quora|stackexchange|justwatch|tvtropes|fandom|wikia|duckduckgo|google|bing|yahoo|searx|fulltv|formulatv|apple\.com|tv\.apple|primevideo|paramount|peacocktv|hulu|starplus|movistar|rakuten|vodafone|orange|mitele|atresplayer|rtve|dailymotion\.com\/video|metacritic|sensacine|tomatazos|cinesa|ycinema|butaca|elseptimarte|cineol|decine21|fotogramas|elperiodico|elmundo|elpais|gaceta|abc\.es|larazon|20minutos|mundofree|tomatic|tviso|trakt|simkl|kitsu|aniflix|hianime|zoro|animeflv\.net|jkanime|plusdeer|flvto|savefrom|ssyoutube|y2mate|snaptik|mediavida|vandal|meristation|3djuegos|europapress|reuters|bbc|cnn|eldiario|publico\.es|lavanguardia|superliga|flashscore|sofascore|tiempo\.com|eltiempo|weather|espn|marca|as\.com|sport\.es|mundo deportivo)/i;

async function searxSearch(q, limit) {
  for (const base of CFG.searx) {
    try {
      const r = await httpGet(base.replace(/\/+$/, "") + "/search?q=" + encodeURIComponent(q) + "&format=json", 12000, { "user-agent": UA_DESK });
      if (!r.ok || !r.text.startsWith("{")) continue;
      const d = JSON.parse(r.text);
      const out = [];
      for (const res of (d.results || [])) {
        const u = res.url || "";
        if (!/^https?:\/\//i.test(u)) continue;
        const host = hostOf(u);
        if (!host || BAD_HOSTS.test(host)) continue;
        out.push({ u, t: cleanTitle(stripTags(res.title || "")).slice(0, 90), p: "", l: isLatino(u, res.title) ? 1 : 0, at: Date.now(), src: "searx" });
        if (out.length >= (limit || 12)) break;
      }
      if (out.length) return out;
    } catch (e) { /* siguiente instancia */ }
  }
  return [];
}

async function ddgSearch(q, limit) {
  try {
    const r = await httpGet(CFG.ddgUrl + encodeURIComponent(q), 12000, { "user-agent": UA_DESK });
    if (!r.ok || r.text.indexOf("anomaly") >= 0) return [];
    const out = [];
    const re = /<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
    let m;
    while ((m = re.exec(r.text)) !== null) {
      let href = m[1];
      const uddg = href.match(/uddg=([^&"']+)/);
      if (uddg) { try { href = decodeURIComponent(uddg[1]); } catch (e) { continue; } }
      if (!/^https?:\/\//i.test(href)) continue;
      const host = hostOf(href);
      if (!host || BAD_HOSTS.test(host)) continue;
      const t = cleanTitle(stripTags(m[2])).slice(0, 90);
      if (!t || t.length < 2) continue;
      out.push({ u: href, t, p: "", l: isLatino(href, t) ? 1 : 0, at: Date.now(), src: "ddg" });
      if (out.length >= (limit || 12)) break;
    }
    return out;
  } catch (e) { return []; }
}

async function bingSearch(q, limit) {
  try {
    const r = await httpGet(CFG.bingUrl + encodeURIComponent(q), 12000, { "user-agent": UA_DESK });
    if (!r.ok) return [];
    const out = [];
    const re = /<item><title>([^<]*)<\/title><link>([^<]+)<\/link>/gi;
    let m;
    while ((m = re.exec(r.text)) !== null) {
      const u = m[2];
      const host = hostOf(u);
      if (!host || BAD_HOSTS.test(host)) continue;
      const t = cleanTitle(stripTags(m[1])).slice(0, 90);
      if (!t || t.length < 2) continue;
      out.push({ u, t, p: "", l: isLatino(u, t) ? 1 : 0, at: Date.now(), src: "bing" });
      if (out.length >= (limit || 12)) break;
    }
    return out;
  } catch (e) { return []; }
}

/* multi-buscador: todos a la vez, suma y SIN dedupe entre buscadores
   (los duplicados se quedan: más candidatos = más probabilidad de vídeo) */
async function webSearchAll(q, limit) {
  const res = await Promise.allSettled([searxSearch(q, limit), ddgSearch(q, limit), bingSearch(q, limit)]);
  let all = [];
  for (const r of res) if (r.status === "fulfilled") all = all.concat(r.value || []);
  const seen = new Map();
  for (const it of all) seen.set(it.u.split("#")[0], (seen.get(it.u.split("#")[0]) || 0) + 1);
  all.sort((a, b) => (b.l - a.l) || ((seen.get(b.u.split("#")[0]) || 0) - (seen.get(a.u.split("#")[0]) || 0)));
  return all.slice(0, limit || 24);
}

/* ════════════════════════════════════════════════════════════════
   FUENTES LATINAS INTEGRADAS (verificadas 18-12-2026)
   ════════════════════════════════════════════════════════════════ */
const BUILTIN_SITES = [
  {
    name: "Latanime", base: "https://latanime.org",
    search: "/animes?q={q}", latino: true, kind: "anime",
    _verificado: "18-12-2026: 500 eps Naruto Shippuden latino, 7 reproductores/cap, filemoon+dood+mp4upload OK"
  },
  {
    name: "PelisPlus", base: "https://ww6.pelisplushd.to", search: "/search?s={q}",
    latino: true, deep: true, kind: "*",
    _verificado: "18-12-2026: películas y series latino, embeds streamwish"
  },
  { name: "PelisPlus2", base: "https://pelisplus2.ai", search: "/?s={q}", latino: true, kind: "*", _verificado: "18-12-2026: 200" },
  { name: "PelisFlix2", base: "https://pelisflix2.my", search: "/?s={q}", latino: true, kind: "*", _verificado: "18-12-2026: 200" },
  { name: "PlayFy", base: "https://playfy.org", search: "/?s={q}", latino: true, kind: "*", _verificado: "18-12-2026: 200" },
  { name: "Cuevana8", base: "https://cuevana8.com", search: "/?s={q}", latino: true, kind: "*", _verificado: "18-12-2026: 200" }
];
function activeSites() { return (CFG.sites && CFG.sites.length) ? CFG.sites : BUILTIN_SITES; }

/* ════════════════════════════════════════════════════════════════
   AUTO-DESCUBRIMIENTO DE WEBS — el servidor crece SOLO
   ────────────────────────────────────────────────────────────────
   1. Busca "películas latino online" / "anime latino" en el multi-
      buscador y recoge hosts desconocidos (no spam, no redes).
   2. Para cada host candidato: descubre la HOME, detecta si es web
      de streaming (reproductores embeds conocidos) y prueba rutas
      de búsqueda comunes hasta encontrar resultados con enlaces a
      fichas (pelicula/serie/anime/ver/detalle).
   3. Guarda la web con su patrón de búsqueda en discovered-sites.json
      (persistente) con puntuación: +1 si una resolución suya da
      vídeo VERIFICADO, -1 si falla; las malas se jubilan solas.
   El motor corre en background al arrancar y cada N horas; el
   endpoint /v1/discover lo dispara a mano y muestra el estado.
   ════════════════════════════════════════════════════════════════ */
const DISC_FILE = path.join(__dirname, "discovered-sites.json");
const DISC = {
  sites: {},          // host → {base, search, kind, latino, score, found, ok, fail, lastSeen}
  running: false,
  lastRun: 0
};
function discLoad() {
  try {
    const d = JSON.parse(fs.readFileSync(DISC_FILE, "utf-8"));
    if (d && d.sites) DISC.sites = d.sites;
  } catch (e) { /* primera vez */ }
}
function discSave() {
  try { fs.writeFileSync(DISC_FILE, JSON.stringify({ saved: new Date().toISOString(), sites: DISC.sites }, null, 1)); } catch (e) { }
}
function discGet(host) { return DISC.sites[host] || null; }
function discScore(host, ok) {
  const s = DISC.sites[host];
  if (!s) return;
  if (ok) { s.score += 1; s.ok = (s.ok || 0) + 1; } else { s.score -= 1; s.fail = (s.fail || 0) + 1; }
  s.lastSeen = Date.now();
  // jubilación: 3 fallos netos → desactivada (score <= -3)
  if (s.score <= -3) s.retired = true;
  discSave();
}
function discSites(activeOnly) {
  const out = [];
  for (const [host, s] of Object.entries(DISC.sites)) {
    if (activeOnly && (s.retired || !s.search)) continue;
    out.push({ host, base: s.base, search: s.search, kind: s.kind, latino: !!s.latino, score: s.score, ok: s.ok || 0, fail: s.fail || 0, retired: !!s.retired, discovered: s.found });
  }
  return out.sort((a, b) => b.score - a.score);
}

/* hosts que nunca descubrimos (basura/redes/CDN) */
const BAD_DISC = /(\.png|\.jpg|\.gif|\.webp|\.css|\.js)$/i;
const SPAM_RE = /(blogspot|wordpress|tumblr|medium|blogger|\.edu|\.gov|\.mil|wiki|forum|foro|noticias|news|diario|periodico|reddit|quora|pinterest|facebook|twitter|x\.com|tiktok|instagram|youtube|whatsapp|telegram|discord|amazon|mercadolibre|wikipedia|fandom| imdb|rotten|metacritic|filmaffinity|sensacine|tomatazos|letterboxd|themoviedb|trakt|simkl|myanimelist|anilist|kitsu|jikan|crunchyroll|netflix|hulu|primevideo|disneyplus|hbo|max\.com|appletv|paramount|stremio|cinemeta|archive\.org|pastebin|github|gitlab|sourceforge|example|test|localhost|\.local|\.dev\/|\.io\/docs)/i;

/* ¿la página parece una web de streaming con fichas y reproductores? */
async function probeSite(host, kindHint) {
  const base = "https://" + host;
  let home = null;
  try {
    const r = await httpGet(base + "/", 10000);
    if (!r.ok) return null;
    home = { text: r.text, url: r.url };
  } catch (e) { return null; }
  const html = home.text || "";
  // señales de web de streaming: reproductores embeds EN LA HOME o en una ficha
  // de muestra, o señales de catálogo latino (menús, títulos de pelis/series)
  const hasEmbeds = /(streamwish|filemoon|doodstream|dood\.|voe\.|uqload|mp4upload|streamtape|mixdrop|streamlare|ok\.ru\/videoembed|vidhide|filelions|fembed|jwplayer|hlsplayer)/i.test(html);
  const hasCatalog = /(peliculas?|películas?|series?|animes?|episodios?|capitulos?|temporadas?|latino|castellano|subtitulado|estrenos|cuevana|pelisplus|ver online)/i.test(html);
  if (!hasEmbeds && !hasCatalog) return null;
  // probar rutas de búsqueda comunes con una palabra de prueba
  const probe = kindHint === "anime" ? "naruto" : "dragon";
  const SEARCH_PATHS = [
    "/search?s={q}", "/?s={q}", "/buscar?q={q}", "/search?q={q}", "/?q={q}",
    "/busquedas?q={q}", "/search.html?q={q}", "/index.php?q={q}", "/buscar/{q}", "/search/{q}"
  ];
  for (const sp of SEARCH_PATHS) {
    const u = base + sp.replace("{q}", encodeURIComponent(probe));
    try {
      const r = await httpGet(u, 10000);
      if (!r.ok) continue;
      const items = cardsFromHtml(r.text, r.url, host, false);
      // pista extra: fichas aunque no tengan póster (cardsFromHtml exige <img>;
      // aquí contamos también enlaces a /pelicula|serie|anime|ver- con texto)
      let extra = 0;
      const seenU = new Set(items.map(i => i.u));
      for (const mm of r.text.matchAll(/<a\b[^>]*href="([^"]*\/(?:pelicula|serie|anime|ver-|dorama|peliculas\/|series\/)[^"]*)"[^>]*>([^<]{3,60})<\/a>/gi)) {
        const abs = absolutize(mm[1], r.url);
        if (!abs || seenU.has(abs)) continue;
        const t = cleanTitle(mm[2]);
        if (t && t.length > 2 && !/^(peliculas|series|animes|estrenos|tendencias|genero)$/i.test(t)) { seenU.add(abs); extra++; }
      }
      if (items.length + extra >= 2) {
        return {
          host, base, search: sp, kind: kindHint || "*",
          latino: isLatino(html.slice(0, 4000), base) ? true : /latino|es-419/i.test(html.slice(0, 6000)),
          score: 0, found: new Date().toISOString()
        };
      }
    } catch (e) { /* siguiente ruta */ }
  }
  return null;
}

/* ronda de descubrimiento: 4 canales — multi-buscador (queries rotativas),
   enlaces mutuos, semillas Kino y enlaces desde webs DESCUBIERTAS */
const DISC_QUERIES = [
  "ver películas online español latino gratis", "películas latino online cuevana pelisplus",
  "anime latino online ver capitulos", "series online español latino",
  "cuevana alternativa 2026", "pelisplus alternativa ver películas",
  "ver anime sub latino online gratis", "películas estrenos 2026 latino online",
  "doramas en español latino online", "ver películas 4k latino online gratis",
  "anime clásico latino online", "series turcas en español latino",
  "ver novelas latino online", "peliculas accion latino online gratis",
  "anime español latino doblaje completo", "repelis alternativa latino",
  "ver películas gratis sin registro latino", "gnula alternativa 2026",
  "ver series completas latino online", "animeito anime latino online"
];
let discQueryIdx = 0;

/* hosts que NO son webs de catálogo (CDN, reproductores, infraestructura) */
const PLAYER_INFRA = /(uqload|streamwish|filemoon|dood|voe|streamtape|mixdrop|streamlare|vidhide|filelions|fembed|vimeos|mp4upload|ok\.ru|cloudflare|jsdelivr|googleapis|gstatic|facebook|twitter|disqus|recaptcha|gravatar|doubleclick|adservice|analytics|cdn\.|\.cdn|fastly|akamai|amazonaws|cloudfront|recaptcha|whatsapp|telegram|dcdn|thumbs|imgur|imgbb|postimg|katfile|gofile|mega\.nz|1fichier|mediafire|rapidgator|wetransfer)/i;

async function discoverRound(kinds) {
  if (DISC.running) return { running: true, added: 0 };
  DISC.running = true;
  const added = [];
  try {
    // queries rotativas: 4 distintas por ronda (la maratón va girando el pool)
    const queries = [];
    for (let i = 0; i < 4; i++) queries.push(DISC_QUERIES[(discQueryIdx + i) % DISC_QUERIES.length]);
    discQueryIdx = (discQueryIdx + 4) % DISC_QUERIES.length;

    const seen = new Set(Object.keys(DISC.sites));
    for (const b of BUILTIN_SITES) seen.add(hostOf(b.base));
    const probed = DISC.probed || {};      // memoria: hosts ya sondados (aunque fallen)
    const candidates = new Map();
    const addCand = (host, info) => {
      if (!host || seen.has(host) || candidates.has(host)) return;
      if (BAD_DISC.test(host) || SPAM_RE.test(host) || PLAYER_INFRA.test(host)) return;
      if (!/\.(to|com|net|org|io|ai|is|li|sx|mx|co|es|pe|ar|cl|lat|vip|tv|app|life|live|world|zone|shop|site|online|tube|video|watch|play|hd|film|cine|anime|latino)$/i.test(host)) return;
      candidates.set(host, info);
    };
    // canal A: multi-buscador (queries rotativas)
    for (const qq of queries) {
      const res = await webSearchAll(qq, 20).catch(() => []);
      for (const r of res) {
        const host = hostOf(r.u);
        if (!host) continue;
        if (BAD_DISC.test(r.u) || SPAM_RE.test(r.u)) continue;
        addCand(host, { host, u: r.u, l: r.l || 0, latinoHint: isLatino(r.u, r.t) });
      }
      if (candidates.size >= 30) break;
    }
    // canal B: enlaces mutuos desde las webs ya conocidas (HOME + búsqueda)
    for (const site of activeSites().slice(0, 4)) {
      for (const pageUrl of [site.base + "/", site.base + (site.search || "/?s={q}").replace("{q}", "dragon")]) {
        try {
          const r = await httpGet(pageUrl, 10000);
          if (!r.ok) continue;
          for (const mm of r.text.matchAll(/href="https?:\/\/([a-z0-9.-]+\.[a-z]{2,12})[^"]*"/gi)) {
            addCand(mm[1].replace(/^www\./, ""), { host: mm[1], u: "https://" + mm[1] + "/", l: 0, latinoHint: true });
          }
        } catch (e) { /* siguiente página */ }
      }
    }
    // canal B2: enlaces desde las webs DESCUBIERTAS (la red se expande en anillos)
    for (const s of discSites(true).slice(0, 4)) {
      try {
        const r = await httpGet(s.base + "/", 10000);
        if (!r.ok) continue;
        for (const mm of r.text.matchAll(/href="https?:\/\/([a-z0-9.-]+\.[a-z]{2,12})[^"]*"/gi)) {
          addCand(mm[1].replace(/^www\./, ""), { host: mm[1], u: "https://" + mm[1] + "/", l: 0, latinoHint: true });
        }
      } catch (e) { /* siguiente */ }
    }
    // canal C: semillas del ecosistema (KINO_SOURCES)
    for (const k of KINO_SOURCES) {
      if (!k.host || k.embed) continue;
      if (seen.has(k.host) || SPAM_RE.test(k.host) || PLAYER_INFRA.test(k.host)) continue;
      addCand(k.host, { host: k.host, u: "https://" + k.host + "/", l: 0, latinoHint: k.cat !== "series", kindHint: k.cat });
    }
    // sondas: las NUNCA sondadas primero (memoria evita repetir fallos)
    const fresh = [], old = [];
    for (const c of candidates.values()) (probed[c.host] ? old : fresh).push(c);
    const order = [...fresh, ...old].sort((a, b) => (b.latinoHint ? 1 : 0) - (a.latinoHint ? 1 : 0));
    for (const c of order.slice(0, 14)) {
      const kind = c.kindHint || (/anime/i.test(c.u) ? "anime" : (/(pelicula|pelis|cine|movie)/i.test(c.u) ? "movie" : "*"));
      console.log("[discover] sondando", c.host, probed[c.host] ? "(reintento)" : "");
      const s = await probeSite(c.host, kind);
      probed[c.host] = { at: Date.now(), ok: !!s };
      if (s) {
        DISC.sites[c.host] = s;
        seen.add(c.host);
        added.push(s);
        discSave();
        console.log("[discover] ✓ NUEVA WEB:", c.host, "búsqueda", s.search);
      }
      await sleep(400);
    }
    DISC.probed = probed;
    discSave();
  } finally {
    DISC.running = false;
    DISC.lastRun = Date.now();
  }
  return { running: false, added: added.map(s => ({ host: s.host, search: s.search, latino: s.latino })) };
}

/* arranca el motor: ronda al inicio y luego cada 6 h */
function discStart() {
  discLoad();
  const run = async () => {
    try { const r = await discoverRound(); if (r.added.length) console.log("[discover] +" + r.added.length + " webs: " + r.added.map(s => s.host).join(", ")); }
    catch (e) { console.warn("[discover]", e.message); }
  };
  setTimeout(run, 4000);                 // primera ronda 4 s tras arrancar
  setInterval(run, 2 * 3600 * 1000);     // luego cada 2 h (crecimiento continuo)
}

/* ═══════════════════════════════════════════════════════════════════
   V5 · NÚCLEO UNIVERSAL: patrones slug, guard anti-tráiler, doblaje,
   fan-out paralelo y caché rápido. Cada fuente (integrada o descubierta)
   registra CÓMO se construye su URL de ficha/episodio, y el resolve
   dispara TODAS en paralelo para dar el link reproducible en segundos.
   ═══════════════════════════════════════════════════════════════════ */

/* slug universal: minúsculas, sin acentos, palabras unidas por guion */
function slugify(t) {
  return String(t || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s-]/g, " ").trim().replace(/\s+/g, "-").replace(/-{2,}/g, "-");
}

/* FUENTES con PATRÓN SLUG DIRECTO (auditadas 19-12-2026 — v6):
   · fan: cómo construir la URL de EPISODIO/PELICULA desde el slug
   · page: cómo construir la URL de FICCHA (series/anime) desde el slug
   · search: su buscador interno (para descubrir slugs desconocidos)
   · kind: qué tipo de contenido cubre mejor
   v6: pelisflix2.my aparcada y pelisplus2.ai/cinemitas tras CF → fuera;
   entra seriesflixhd.homes (series, temporada→episodio resolvible) */
const SLUG_SOURCES = [
  { name: "Latanime", base: "https://latanime.org", kind: "anime", latino: true,
    fan: s => "https://latanime.org/ver/" + s + "-latino-episodio-{EP}",
    page: s => "https://latanime.org/anime/" + s,
    search: "/animes?q={q}" },
  { name: "HenaoJara", base: "https://henaojara.org", kind: "anime", latino: true,
    fan: s => "https://henaojara.org/ver/" + s + "-espanol-latino-hd/episodio-{EP}",
    page: s => "https://henaojara.org/anime/" + s + "-espanol-latino-hd",
    search: "/?s={q}" },
  { name: "OtakusTV", base: "https://otakustv.net", kind: "anime", latino: true,
    fan: s => "https://otakustv.net/anime/" + s + "/episodio/{EP}",
    page: s => "https://otakustv.net/anime/" + s,
    search: "/?s={q}" },
  { name: "CineCalidad", base: "https://cinecalidad.vg", kind: "movie", latino: true,
    fan: s => "https://cinecalidad.vg/pelicula/" + s + "/",
    search: "/?s={q}" },
  { name: "CuevanaPro", base: "https://cuevanapro.org", kind: "*", latino: true,
    fan: s => "https://cuevanapro.org/pelicula/" + s,
    page: s => "https://cuevanapro.org/serie/" + s,
    search: "/search?s={q}" },
  { name: "Gnula", base: "https://gnula.life", kind: "movie", latino: true,
    fan: s => "https://gnula.life/pelicula/" + s + "/",
    page: s => "https://gnula.life/series/" + s,
    search: "/?s={q}" },
  { name: "Repelis24", base: "https://repelis24.life", kind: "*", latino: true,
    fan: s => "https://repelis24.life/peliculas/" + s,
    page: s => "https://repelis24.life/series/" + s,
    search: "/search?q={q}" },
  { name: "Repelis28", base: "https://repelis28.org", kind: "*", latino: true,
    fan: s => "https://repelis28.org/peliculas/" + s,
    page: s => "https://repelis28.org/series/" + s,
    search: "/search?s={q}" },
  { name: "SeriesFlixHD", base: "https://seriesflixhd.homes", kind: "series", latino: true,
    page: s => "https://seriesflixhd.homes/serie/" + s,
    search: "/?s={q}" },
  { name: "SeriesMetro", base: "https://seriesmetro.net", kind: "series", latino: true,
    fan: s => "https://seriesmetro.net/serie/" + s + "/temporada-1/episodio-{EP}",
    page: s => "https://seriesmetro.net/serie/" + s,
    search: "/?s={q}" },
  { name: "KdramasLat", base: "https://kdramas.lat", kind: "anime", latino: true,
    page: s => "https://kdramas.lat/dorama/" + s,
    search: "/?s={q}" },
  { name: "Doramasia", base: "https://doramasia.com", kind: "anime", latino: true,
    page: s => "https://doramasia.com/dorama/" + s,
    search: "/?s={q}" },
  { name: "AnimeFlvMx", base: "https://animeflv.com.mx", kind: "anime", latino: true,
    page: s => "https://animeflv.com.mx/anime/" + s,
    search: "/?s={q}" },
  { name: "Cuevana8", base: "https://cuevana8.com", kind: "*", latino: true,
    fan: s => "https://cuevana8.com/pelicula/" + s,
    page: s => "https://cuevana8.com/serie/" + s,
    search: "/?s={q}" },
  { name: "PlayFy", base: "https://playfy.org", kind: "*", latino: true,
    fan: s => "https://playfy.org/pelicula/" + s,
    page: s => "https://playfy.org/serie/" + s,
    search: "/?s={q}" },
  { name: "PelisPlus", base: "https://ww6.pelisplushd.to", kind: "*", latino: true,
    fan: s => "https://ww6.pelisplushd.to/pelicula/" + s,
    page: s => "https://ww6.pelisplushd.to/serie/" + s,
    search: "/?s={q}" }
];

/* DUB_DB: qué animes TIENEN doblaje latino (curado — el resolve prioriza
   audio latino y la app muestra el badge). "sub_only" = solo subtitulado */
const DUB_DB = {
  // Shōnen clásicos — doblados en Latinoamérica
  "dragon ball": "latino", "dragon ball z": "latino", "dragon ball gt": "latino", "dragon ball super": "latino",
  "naruto": "latino", "naruto shippuden": "latino", "boruto": "latino",
  "one piece": "latino", "bleach": "latino", "hunter x hunter": "latino",
  "yu gi oh": "latino", "yu-gi-oh": "latino", "sailor moon": "latino", "saint seiya": "latino",
  "los caballeros del zodiaco": "latino", "caballeros del zodiaco": "latino",
  "samurai x": "latino", "rurouni kenshin": "latino", "inuyasha": "latino",
  "shaman king": "latino", "sakura card captor": "latino", "cardcaptor sakura": "latino",
  "detective conan": "latino", "case closed": "latino",
  "doraemon": "latino", "shin chan": "latino", "crayon shin chan": "latino",
  "pokemon": "latino", "pocket monsters": "latino",
  "digimon": "latino", "beyblade": "latino", "medabots": "latino",
  "tsubasa chronicle": "latino", "fullmetal alchemist": "latino",
  "gintama": "latino", "fairy tail": "latino", "black clover": "latino",
  "my hero academia": "latino", "boku no hero academia": "latino",
  "demon slayer": "latino", "kimetsu no yaiba": "latino",
  "jujutsu kaisen": "latino", "tokyo revengers": "latino",
  "dr stone": "latino", "fire force": "latino",
  "sword art online": "latino", "steins gate": "latino", "re zero": "latino",
  "the god of high school": "latino", "god of high school": "latino",
  "haikyu": "latino", "haikyuu": "latino", "kuroko no basket": "latino",
  "blue lock": "latino", "free": "latino",
  "banana fish": "latino", "vinland saga": "latino",
  "mob psycho 100": "latino", "one punch man": "latino",
  "cyberpunk edgerunners": "latino", "akame ga kill": "latino",
  "assassination classroom": "latino", "ansatsu kyoushitsu": "latino",
  "blue exorcist": "latino", "ao no exorcist": "latino",
  "erased": "latino", "boku dake ga inai machi": "latino",
  "charlotte": "latino", "clannad": "sub_only",
  "toradora": "latino", "golden time": "sub_only",
  "your lie in april": "sub_only", "shigatsu wa kimi no uso": "sub_only",
  "anohana": "sub_only", "violet evergarden": "sub_only",
  "a silent voice": "latino", "koe no katachi": "latino",
  "weathering with you": "latino", "tenki no ko": "latino",
  "your name": "latino", "kimi no na wa": "latino",
  "suzume": "latino", "suzume no tojimari": "latino",
  "the boy and the heron": "sub_only", "kimitachi wa dou ikiru ka": "sub_only",
  "attack on titan": "latino", "shingeki no kyojin": "latino",
  "the promised neverland": "latino", "yakusoku no neverland": "latino",
  "drifting dragons": "sub_only", "somali and the forest spirit": "sub_only",
  "akira": "latino", "ghost in the shell": "latino",
  "neon genesis evangelion": "latino", "evangelion": "latino",
  "cowboy bebop": "latino", "trigun": "latino", "samurai champloo": "latino",
  "death note": "latino", "code geass": "latino",
  "steins gate 0": "latino", "chihayafuru": "sub_only",
  "kaguya sama": "latino", "kaguya sama wa kokurasetai": "latino",
  "horimiya": "latino", "komi san": "latino", "komi cannot communicate": "latino",
  "spy x family": "latino", "chainsaw man": "latino",
  "bocchi the rock": "sub_only", "lycoris recoil": "sub_only",
  "frieren": "sub_only", "sousou no frieren": "sub_only",
  "oshi no ko": "latino", "bleach thousand year blood war": "latino",
  "solo leveling": "latino", "ore dake level up": "latino",
  "gachiakuta": "sub_only", "dandadan": "latino", "kaiju no 8": "latino"
};
function dubStatus(q) {
  const n = normTitle(q);
  // coincidencia exacta primero, luego la más larga contenida
  if (DUB_DB[n]) return DUB_DB[n];
  let best = null;
  for (const k of Object.keys(DUB_DB)) {
    if ((n.includes(k) || k.includes(n)) && k.length >= 4) {
      if (!best || k.length > best.length) best = k;
    }
  }
  return best ? DUB_DB[best] : "desconocido";
}

/* GUARD ANTI-TRÁILER: mide la DURACIÓN REAL del vídeo.
   · HLS (.m3u8): suma los EXTINF del playlist (y sigue variant.master)
   · MP4: busca el átomo mvhd (timescale × duration)
   Película < 55 min o capítulo < 12 min = NO es contenido completo. */
async function probeDurationSec(url, referer) {
  // 3 intentos con pausa (el rate-limit de algunos CDN devuelve un body
  // corto sin #EXTM3U; esperar un momento lo desbloquea)
  for (let i = 0; i < 3; i++) {
    if (i) await sleep(1200);
    const d = await probeDurationOnce(url, referer).catch(() => null);
    if (d !== null) return d;
  }
  return null;
}
async function probeDurationOnce(url, referer) {
  try {
    const isHls = /\.m3u8(\?|$)/i.test(url) || /\.urlset\//i.test(url);
    const headers = { "user-agent": UA_DESK_WIN, "accept": "*/*" };
    if (referer) headers["referer"] = referer;
    if (isHls) {
      let r = await rawGet(url, 15000, headers);
      // body sospechosamente corto (¿bloqueado por el referer?) → sin referer
      let txt = r.ok ? (await r.buf()).toString("latin1") : "";
      if (!r.ok || txt.length < 100) {
        const r2 = await rawGet(url, 15000, { "user-agent": UA_DESK_WIN, "accept": "*/*" });
        if (r2.ok) {
          const t2 = (await r2.buf()).toString("latin1");
          if (t2.length > txt.length) { r = r2; txt = t2; }
        }
      }
      // master playlist → coge la primera variante y la resuelve relativa
      if (/#EXT-X-STREAM-INF/i.test(txt) && !/#EXTINF:/i.test(txt)) {
        const varLine = txt.split("\n").find(l => l.trim() && !l.startsWith("#"));
        if (varLine) {
          const vu = new URL(varLine.trim(), url).href;
          const r3 = await rawGet(vu, 15000, { "user-agent": UA_DESK_WIN, "accept": "*/*" });
          if (r3.ok) txt = (await r3.buf()).toString("latin1");
        }
      }
      // VOD: suma EXTINF; LIVE: sin EXT-X-ENDLIST → null (dejar pasar)
      if (!/#EXT-X-ENDLIST/i.test(txt)) return null;
      let total = 0;
      for (const m of txt.matchAll(/#EXTINF:([\d.]+)/g)) total += parseFloat(m[1]);
      return total > 0 ? Math.round(total) : null;
    }
    // MP4: mvhd — pedir los primeros 64 KB basta para el átomo moov inicial;
    // si el moov está al final (raro en CDNs de streaming), range más grande
    for (const range of ["bytes=0-65535", "bytes=0-1048575"]) {
      const r = await rawGet(url, 10000, Object.assign({ range }, headers));
      if (!r.ok) continue;
      const b = Buffer.from(await r.buf());
      // busca 'mvhd' y lee timescale(desp. de versión 0: +12) y duration(+4)
      for (let i = 0; i < 8 && b.indexOf("mvhd", i) >= 0; i++) {
        const p = b.indexOf("mvhd", i);
        if (p < 0) break;
        const ver = b[p + 4];
        let ts, dur;
        if (ver === 1) { ts = b.readUInt32BE(p + 24); dur = Number(b.readBigUInt64BE(p + 28)); }
        else { ts = b.readUInt32BE(p + 16); dur = b.readUInt32BE(p + 20); }
        if (ts > 0 && dur > 0) return Math.round(dur / ts);
        i = p;
      }
    }
    return null;
  } catch (e) { return null; }
}
const MIN_DURATION = { movie: 55 * 60, series: 12 * 60, anime: 12 * 60 };

/* v6 · CACHÉ RÁPIDO DE RESOLVES: los enlaces de dood/streamwish/uqload van
   FIRMADOS y caducan en ~1 h → TTL de 40 min (antes 3 h: servía enlaces
   muertos). Si al servir el cacheado ya es viejo, se re-verifica rápido. */
const RCACHE = new Map();
const RCACHE_TTL = 40 * 60 * 1000;
function rcacheKey(q, kind, ep) { return normTitle(q) + "|" + (kind || "*") + "|" + (ep || "1"); }
function rcacheGet(k) {
  const e = RCACHE.get(k);
  if (!e) return null;
  if (Date.now() - e.at > RCACHE_TTL) { RCACHE.delete(k); return null; }
  return e.v;
}
function rcachePut(k, v) {
  RCACHE.set(k, { at: Date.now(), v });
  try {
    const f = path.join(__dirname, "resolve-cache.json");
    let all = {};
    try { all = JSON.parse(fs.readFileSync(f, "utf-8")) || {}; } catch (e) { }
    all[k] = { at: Date.now(), v };
    const keys = Object.keys(all).sort((a, b) => all[a].at - all[b].at);
    if (keys.length > 400) for (const kk of keys.slice(0, keys.length - 400)) delete all[kk];
    fs.writeFileSync(f, JSON.stringify(all));
  } catch (e) { }
}
function rcacheLoad() {
  try {
    const f = path.join(__dirname, "resolve-cache.json");
    const all = JSON.parse(fs.readFileSync(f, "utf-8")) || {};
    for (const [k, e] of Object.entries(all)) {
      if (Date.now() - e.at <= RCACHE_TTL) RCACHE.set(k, e);
    }
    console.log("[cache]", RCACHE.size, "resolves cacheados cargados");
  } catch (e) { }
}

/* FAN-OUT SLUG UNIVERSAL: construye las URLs candidatas de TODAS las
   fuentes en paralelo (por patrón + por buscador interno de cada web).
   Devuelve [{u, why, site, latinoHint}] sin duplicados. */
/* variantes de slug: los catálogos latinos traducen/reordenan títulos
   ("Pokemon Yo Te Elijo" ↔ "pokemon-te-elijo-a-ti"). Se generan hasta 8. */
/* traducciones EN→ES de títulos que los catálogos latinos renombran
   (las películas de anime suelen estar con el título latino) */
function translateTitle(q) {
  // se normaliza SIN acentos para que "Pokémon" matchee "pokemon"
  const n = String(q).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  let out = q;
  const tests = [
    [/^pokemon[\s\S]*i choose you/, "Pokemon Te Elijo a Ti"],
    [/^pokemon[\s\S]*(the power of (us|all)|power of us|everyone.?s story)/, "Pokemon El Poder de Todos"],
    [/^pokemon[\s\S]*mewtwo strikes back/, "Pokemon Mewtwo Contraataca"],
    [/^pokemon[\s\S]*(detective pikachu)/, "Pokemon Detective Pikachu"],
    [/^pokemon[\s\S]*secrets of the jungle/, "Pokemon Los Secretos de la Selva"],
    [/^pokemon[\s\S]*arceus/, "Pokemon Las Cronicas de Arceus"],
    [/^pokemon[\s\S]*(20th|twentieth|23rd)/, "Pokemon"],
    [/^my hero academia[\s\S]*(two heroes)/, "Boku no Hero Academia the Movie"],
    [/^demon slayer[\s\S]*(mugen train|infinity train)/, "Kimetsu no Yaiba el Tren Infinito"],
    [/^jujutsu kaisen[\s\S]*(^0| 0$|zero)/, "Jujutsu Kaisen 0"],
    [/^one piece[\s\S]*(stampede|film|red|gold|strong world)/, "One Piece the Movie"],
    [/^attack on titan[\s\S]*chronicles/, "Shingeki no Kyojin"],
    [/^your name/, "Kimi no Na wa"],
    [/^weathering with you/, "Tenki no Ko"],
    [/^a silent voice/, "Koe no Katachi"],
    [/^the boy and the (heron|beast)/, "El Niño y la Garza"],
    [/^suzume/, "Suzume no Tojimari"]
  ];
  for (const [re, es] of tests) if (re.test(n)) { out = es; break; }
  return out;
}
/* v6 · SINÓNIMOS de títulos anime EN→JP: los catálogos latinos listan
   muchos animes con su título japonés/romaji ("Sousou no Frieren" en vez
   de "Frieren"). El fan-out lanza una pasada EXTRA con cada sinónimo. */
const TITLE_SYNONYMS = [
  [/^frieren/, "Sousou no Frieren"],
  [/^attack on titan/, "Shingeki no Kyojin"],
  [/^demon slayer/, "Kimetsu no Yaiba"],
  [/^my hero academia/, "Boku no Hero Academia"],
  [/^one punch man/, "Wanpanman"],
  [/^doctor stone|^dr stone/, "Dr Stone"],
  [/^hunter x hunter/, "Hunter x Hunter 2011"],
  [/^the promised neverland/, "Yakusoku no Neverland"],
  [/^spy x family/, "Spy x Family"],
  [/^erased/, "Boku dake ga Inai Machi"],
  [/^your lie in april/, "Shigatsu wa Kimi no Uso"],
  [/^a silent voice/, "Koe no Katachi"],
  [/^anohana/, "Ano Hi Mita Hana"],
  [/^steins.?gate/, "Steins Gate"],
  [/^re.?zero/, "Re Zero kara Hajimeru"],
  [/^kaguyaama|^kaguya-sama/, "Kaguya-sama wa Kokurasetai"],
  [/^chainsaw man/, "Chainsaw Man"],
  [/^jujutsu kaisen/, "Jujutsu Kaisen"],
  [/^blue lock/, "Blue Lock"],
  [/^vinland saga/, "Vinland Saga"],
  [/^tokyo revengers/, "Tokyo Revengers"],
  [/^solo leveling/, "Ore dake Level Up"],
  [/^dandadan/, "Dandadan"],
  [/^kaiju no 8/, "Kaiju No 8"],
  [/^oshino ko|^oshi no ko/, "Oshi no Ko"]
];
function titleSynonyms(q) {
  const n = String(q).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
  const out = [];
  for (const [re, alt] of TITLE_SYNONYMS) if (re.test(n)) { out.push(alt); break; }
  return out;
}
function slugVariants(q) {
  const base = slugify(q);
  const out = [base];
  const words = base.split("-").filter(Boolean);
  if (words.length >= 3) {
    // quitar la primera palabra ("the", artículo, marca…)
    out.push(words.slice(1).join("-"));
    // reordenar: mover la 2ª palabra al final ("yo te elijo" → "te elijo yo")
    if (words.length >= 3) out.push([...words.slice(1), words[0]].join("-"));
    // reordenar: las dos últimas intercambiadas
    out.push([...words.slice(0, -2), words[words.length - 1], words[words.length - 2]].join("-"));
  }
  // sufijos/decoradores comunes de los catálogos latinos
  if (!/(latino|espanol|es|hd|pelicula)$/.test(base)) out.push(base + "-latino", base + "-espanol-latino");
  return [...new Set(out.filter(s => s.length >= 3))].slice(0, 8);
}
async function slugFanout(q, kind, ep) {
  const E = parseInt(ep, 10) || 1;
  const wanted = kind || "*";
  const cands = [];
  const seen = new Set();
  const add = (u, why, site, lat) => {
    if (!u || seen.has(u)) return;
    seen.add(u);
    cands.push({ u, why, site, lat: !!lat });
  };
  // 1) URLs por patrón directo con VARIANTES de slug (0 requests extra)
  //    v6 kind-aware: series/películas occidentales NO se buscan en webs
  //    de anime puro (latanime devolvía fichas sin relación con la serie)
  for (const s of SLUG_SOURCES) {
    if (wanted !== "*" && s.kind !== "*" && s.kind !== wanted) continue;
    if (wanted === "series" && s.kind === "anime") continue;
    if (wanted === "movie" && s.kind === "anime" && !/pokemon|digimon|dragon ball|naruto|one piece|bleach|demon slayer|jujutsu|my hero|kimetsu|shinkai|miyazaki|ghibli/i.test(q || "")) continue;
    for (const sl of slugVariants(q)) {
      if (s.fan) add(s.fan(sl).replace("{EP}", String(E)), "slug:" + s.name, s.name, s.latino);
      if (s.page && wanted !== "movie") add(s.page(sl).replace("{EP}", String(E)), "ficha:" + s.name, s.name, s.latino);
    }
  }
  // 2) buscador interno de cada web en paralelo (descubre slugs raros):
  //    se busca el título COMPLETO y también la PALABRA CLAVE principal
  //    (los buscadores internos fallan con títulos largos "Pokemon Yo Te
  //    Elijo" pero aciertan con "pokemon")
  // v6: sin slice(0,10) — seriesflixhd y otras fuentes al final de la lista
  // quedaban FUERA de la búsqueda interna y nunca se sondeaban
  const searchJobs = SLUG_SOURCES.filter(s => wanted === "*" || s.kind === "*" || s.kind === wanted).map(async s => {
    try {
      const words = slugify(q).split("-").filter(w => w.length > 2);
      // palabra clave: la más larga que no sea genérica
      const generic = new Set(["online", "latino", "espanol", "pelicula", "peliculas", "capitulo", "espanol", "movie", "series", "anime", "ver", "hd"]);
      const kw = words.filter(w => !generic.has(w)).sort((a, b) => b.length - a.length)[0] || words[0] || q;
      const queries = [...new Set([q, kw])].slice(0, 2);
      for (const qq of queries) {
        const su = s.base + (s.search || "/?s={q}").replace("{q}", encodeURIComponent(qq));
        const r = await httpGet(su, 8000);
        if (!r.ok) continue;
        const host = s.base.replace(/^https?:\/\//, "");
        let capturadas = 0;
        for (const m of r.text.matchAll(new RegExp("href=\"(https?://[^\"]*?" + host.replace(/\./g, "\\.") + "[^\"]*?/(?:pelicula|serie|anime|ver|dorama|doramas|movies)/([a-z0-9-]+)[^\"]*)\"", "gi"))) {
          // la ficha debe PARECERSE al título pedido: el slug contiene
          // las palabras clave del título (evita abrir "pokemon-arceus"
          // cuando se pidió "pokemon te elijo a ti")
          const slugFicha = m[2] || "";
          const palabras = slugify(q).split("-").filter(w => w.length > 2 && !generic.has(w));
          if (palabras.length >= 2) {
            // con ≥2 palabras clave se exigen TODAS (evita confundir
            // "Pokemon Te Elijo a Ti" con "Pokemon El Poder de Todos")
            if (!palabras.every(w => slugFicha.includes(w))) continue;
          } else if (palabras.length === 1) {
            if (!slugFicha.includes(palabras[0])) continue;
          }
          add(m[1], "busqueda:" + s.name, s.name, s.latino);
          capturadas++;
          if (capturadas >= 8) break;   // máx 8 fichas POR WEB (no global)
        }
        console.log("[fanout-dbg]", s.name, "q=" + JSON.stringify(qq), "→ capturadas:", capturadas, "| total cands:", cands.length);
      }
    } catch (e) { /* siguiente web */ }
  });
  await Promise.race([Promise.all(searchJobs), sleep(9000)]);
  // orden: slugs directos primero, luego búsquedas; latinos primero
  cands.sort((a, b) => (a.why.startsWith("slug:") ? 0 : 1) - (b.why.startsWith("slug:") ? 0 : 1) || (b.lat - a.lat));
  return cands;
}

/* webs activas para BUSCAR: integradas + descubiertas no jubiladas */
function allSearchableSites(kind) {
  const out = [...activeSites()];
  for (const s of discSites(true)) {
    if (s.retired || !s.search) continue;
    if (kind && s.kind && s.kind !== "*" && s.kind !== kind) continue;
    out.push({ name: s.host, base: s.base, search: s.search, latino: s.latino, kind: s.kind || "*", _discovered: true });
  }
  return out;
}

function posterTitle(raw, dataTitle) {
  let t = cleanTitle(String(dataTitle || raw || ""));
  t = cleanTitle(t.replace(/^ver\s+/i, "").replace(/\s+online\s*(gratis\s*)?(hd|latino)?\s*$/i, "").trim());
  return t;
}

/* tarjetas <a><img></a> de catálogos de plantilla */
function cardsFromHtml(html, pageUrl, host, forceLatino) {
  const out = new Map();
  const re = /<a\b([^>]*?)href="([^"]+)"([^>]*?)>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    const href = m[2], inner = m[4];
    const abs = absolutize(href, pageUrl);
    if (!abs) continue;
    if (hostOf(abs) !== host) continue;
    if (/[?&](page|p)=|\/(page|pagina|buscar|search|login|registro|genero|genre|tag|category|year|estrenos|populares|recientes|nuevos|tendencias|top)\//i.test(abs)) continue;
    let base = abs.split("#")[0].replace(/\/(\d{1,4})$/, "").replace(/\/+$/, "");
    if (!base || base === pageUrl.replace(/\/(\d{1,4})$/, "").replace(/\/+$/, "")) continue;
    if (!/\/(detail|anime|series?|peliculas?|doramas?|ver-)[\/-]/i.test(base) && !/\/(pelicula|serie|anime)\//i.test(base)) continue;
    const img = inner.match(/<img\b[^>]*>/i);
    let poster = "", alt = "";
    if (img) {
      const im = img[0];
      alt = stripTags((im.match(/alt="([^"]*)"/i) || [])[1] || "");
      poster = (im.match(/data-src="([^"]+)"/i) || im.match(/data-original="([^"]+)"/i) || im.match(/data-lazy-src="([^"]+)"/i) || im.match(/src="([^"]+)"/i) || [])[1] || "";
      if (poster) poster = absolutize(poster, abs) || "";
    }
    const dt = ((m[1] || "") + (m[3] || "")).match(/data-title="([^"]*)"/i);
    let title = posterTitle(alt, dt && dt[1]) || cleanTitle(stripTags(inner));
    // cards sin <img> (overlay <span>): el título vive en el texto del enlace
    // o en un <span> interno — cinecalidad y plantillas Tailwind
    if ((!title || title.length < 2) && /class="[^"]*sr-only[^"]*"/i.test(inner)) {
      title = cleanTitle(stripTags((inner.match(/<span[^>]*class="[^"]*sr-only[^"]*"[^>]*>([^<]+)<\/span>/i) || [])[1] || ""));
    }
    if (!title || title.length < 2) continue;
    const latino = forceLatino || isLatino(alt, stripTags(inner) + " " + abs) ? 1 : 0;
    const prev = out.get(base);
    if (!prev || (!prev.p && poster)) out.set(base, { u: base, t: title.slice(0, 90), p: poster, l: latino, at: Date.now() });
  }
  return [...out.values()];
}

/* desglose por temporadas (plantilla pelisplus) */
function seasonsFromHtml(html, seriesUrl) {
  const root = String(seriesUrl).replace(/\/+$/, "");
  const per = new Map();
  const re = /href="([^"]*\/temporada\/(\d{1,2})\/capitulo\/(\d{1,4})\/?)"/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    const t = parseInt(m[2], 10), ep = parseInt(m[3], 10);
    const abs = absolutize(m[1], root);
    if (!abs || abs.indexOf(root + "/temporada/") !== 0) continue;
    per.set(t, Math.max(per.get(t) || 0, ep));
  }
  return per;
}

/* búsqueda en las webs de plantilla (integradas + DESCUBIERTAS) */
async function searchSiteResults(q, kind) {
  const all = [];
  const jobs = [];
  for (const site of allSearchableSites(kind)) {
    if (!site || !site.base) continue;
    // kind: las webs de anime también sirven para series y viceversa (los
    // catálogos latinos mezclan); solo se excluyen para "movie" estricto
    if (site.kind && site.kind !== "*" && kind && site.kind !== kind) {
      if (!(site.kind === "anime" && kind === "series") && !(site.kind !== "anime" && kind === "anime")) continue;
    }
    jobs.push((async () => {
      try {
        if (site.siteSearch) {
          const found = await searxSearch(site.siteSearch + " " + q, 8);
          for (const f of found) {
            if (hostOf(f.u) !== hostOf(site.base)) continue;
            all.push({ u: f.u.split("?")[0], t: f.t.replace(/\s*[—-]\s*Latanime\s*$/i, ""), p: "", l: 1, at: Date.now(), src: site.name, totalEps: null });
          }
          return;
        }
        const u = site.base.replace(/\/+$/, "") + site.search.replace("{q}", encodeURIComponent(q));
        const r = await httpGet(u, 12000);
        if (!r.ok || !r.text) return;
        const items = cardsFromHtml(r.text, r.url, hostOf(r.url), !!site.latino);
        for (const it of items.slice(0, 6)) {
          if (!site.deep) { it.src = site.name || hostOf(site.base); all.push(it); continue; }
          let expanded = false;
          try {
            const sp = await httpGet(it.u, 12000);
            if (sp.ok && sp.text) {
              const per = seasonsFromHtml(sp.text, it.u);
              if (per.size) {
                [...per.entries()].sort((a, b) => a[0] - b[0]).forEach(([t, last]) => {
                  all.push({
                    u: it.u.replace(/\/+$/, "") + "/temporada/" + t + "/capitulo/1",
                    t: it.t + (per.size > 1 ? (t === 0 ? " — OVA/Especiales" : " — Temporada " + t) : ""),
                    p: it.p, l: site.latino ? 1 : it.l, at: Date.now(),
                    totalEps: last, src: site.name || hostOf(site.base)
                  });
                });
                expanded = true;
              }
            }
          } catch (e) { }
          if (!expanded) { it.src = site.name || hostOf(site.base); all.push(it); }
        }
      } catch (e) { console.warn("site " + site.name + ":", e.message); }
    })());
  }
  await Promise.allSettled(jobs);
  return all;
}

/* ════════════════════════════════════════════════════════════════
   RESOLVE — abrir una página de capítulo/película y SACAR EL VÍDEO
   ════════════════════════════════════════════════════════════════ */
const VID_RE = /https?:\/\/[^"'\s<>\\]+?\.(m3u8|mp4|webm)(\?[^"'\s<>\\]*)?/gi;

function findVideos(html) {
  const norm = String(html).replace(/\\\//g, "/");
  const out = [];
  let m;
  VID_RE.lastIndex = 0;
  while ((m = VID_RE.exec(norm)) !== null) {
    const u = m[0];
    if (!/[\u0100-\uffff]/.test(u) && !out.includes(u)) out.push(u);
  }
  return out;
}

/* reproductores embebidos que SABEMOS resolver + genéricos de iframe */
const PLAYER_HOSTS = /(streamwish|swhoi|streamtape|voe\.|waaw\.|filelions|vidhide|dood|streamsb|mp4upload|filemoon|ok\.ru|jwplayer|hlsplayer|playnixes|hgplaycdn|medixiru|luluvdo|listeamed|mixdrop|fembed|peytonee|okkim|vidmoly|streamhub|dailymotion|vimeos|videoapp|videobin|uqload|mxdrop|do7go)/i;
function embedsFromHtml(html, pageUrl) {
  const out = [], seen = new Set();
  const push = u => { if (!seen.has(u)) { seen.add(u); out.push(u); } };
  // v6 · des-envolver WRAPPERS: nupload.my/iframe/?url=<embed real>,
  // player.php?url=…, embed?url=… — el embed de verdad va en el ?url=
  const unwrap = u => {
    try {
      const uu = new URL(u);
      const inner = uu.searchParams.get("url") || uu.searchParams.get("v") || uu.searchParams.get("id") || "";
      return /^https?:\/\//i.test(inner) && PLAYER_HOSTS.test(inner) ? inner : u;
    } catch (e) { return u; }
  };
  // data-player / data-url / data-video / data-src = "base64" (latanime, cinecalidad…):
  // si decodifica a https:// es embed directo; si es /links/ se maneja aparte
  for (const attr of ["data-player", "data-url", "data-video", "data-src"]) {
    for (const mm of html.matchAll(new RegExp(attr + '="([A-Za-z0-9+/=]{12,})"', "g"))) {
      try {
        const dec = Buffer.from(mm[1], "base64").toString("utf-8");
        if (/^https?:\/\//i.test(dec) && !/\/links?\//i.test(dec)) push(unwrap(dec));
      } catch (e) { }
    }
  }
  // url= / data-url= / data-video= / <iframe src> directos (https:// a la vista)
  const re = /(?:url|data-url|data-video|data-src|src)\s*=\s*"(https?:\/\/[^"]+)"|<iframe[^>]*src="(https?:\/\/[^"]+)"/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    const u = unwrap(m[1] || m[2]);
    if (!PLAYER_HOSTS.test(u)) continue;
    push(u);
  }
  return out.slice(0, 12);
}

/* páginas de links intermedias (cinecalidad: data-video="base64(/links/…)") */
function linkPagesFromHtml(html) {
  const out = [], seen = new Set();
  for (const attr of ["data-video", "data-player", "data-url"]) {
    for (const mm of html.matchAll(new RegExp(attr + '="([A-Za-z0-9+/=]{12,})"', "g"))) {
      try {
        const dec = Buffer.from(mm[1], "base64").toString("utf-8");
        if (/^https?:\/\//i.test(dec) && /\/links?\/|\/players?\/|\/server\//i.test(dec) && !seen.has(dec)) { seen.add(dec); out.push(dec); }
      } catch (e) { }
    }
  }
  return out.slice(0, 6);
}

/* metadatos de una página de capítulo/película (título, póster, eps) */
function metaFromHtml(html, pageUrl) {
  const info = { pageUrl, title: null, poster: null, totalEps: null, epNums: [], seasons: null, movie: false };
  const nm = html.match(/<(?:h1|div|span)[^>]+class=["'][^"']*name[^"']*["'][^>]*>([\s\S]{2,120}?)<\/(?:h1|div|span)>/i);
  if (nm) info.title = cleanTitle(stripTags(nm[1]).slice(0, 90));
  if (!info.title) {
    const og = html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)/i) || html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:title["']/i);
    if (og) info.title = cleanTitle(stripTags(unescapeHtml(og[1])).slice(0, 90));
  }
  if (!info.title) {
    const tt = html.match(/<title[^>]*>([\s\S]{2,200}?)<\/title>/i);
    if (tt) info.title = cleanTitle(stripTags(tt[1]).split(/[—|]/)[0].slice(0, 90));
  }
  for (const meta of ["og:image", "twitter:image"]) {
    const mm = html.match(new RegExp("<meta[^>]+(?:property|name)=[\"']" + meta + "[\"'][^>]+content=[\"']([^\"']+)", "i")) ||
      html.match(new RegExp("<meta[^>]+content=[\"']([^\"']+)['\"][^>]+(?:property|name)=[\"']" + meta + "[\"']", "i"));
    if (mm) { info.poster = absolutize(unescapeHtml(mm[1]), pageUrl); break; }
  }
  // episodios de la misma serie enlazados en la página
  const nums = new Set();
  let base = pageUrl.split("#")[0].replace(/\/(\d{1,4})\/?$/, "/");
  const are = /<a\b[^>]*href="([^"]+)"[^>]*>([^<]{1,10})<\/a>/gi;
  let am;
  while ((am = are.exec(html)) !== null) {
    const t = stripTags(am[2]);
    const mm = am[1].match(/\/(\d{1,4})\/?$/);
    if (mm && t === mm[1]) {
      const abs = absolutize(am[1], pageUrl);
      if (abs && abs.startsWith(base)) nums.add(parseInt(mm[1], 10));
    }
  }
  if (nums.size) {
    const arr = [...nums].sort((a, b) => a - b);
    info.totalEps = arr[arr.length - 1];
    info.epNums = arr;
  }
  if (/\/0\/?["'<\s]/.test(html.replace(pageUrl, "")) || /\/0\/?$/.test(pageUrl)) {
    info.movie = true;
    if (!info.totalEps || info.totalEps < 1) { info.totalEps = 1; info.epNums = [1]; }
  }
  return info;
}

/* resolve de UNA página: metadatos + vídeos directos + TODOS los embeds,
   cada embed resuelto por su extractor y VERIFICADO antes de aceptarse */
async function resolvePage(url, opts) {
  const o = opts || {};
  const r = await httpGet(url, 15000);
  if (!r.ok) throw new Error("HTTP " + r.status);
  const info = metaFromHtml(r.text, url);
  const vids = findVideos(r.text);
  const m3u8 = vids.filter(u => /\.m3u8/i.test(u));
  if (m3u8.length) info.src = m3u8[m3u8.length - 1];
  else if (vids.length) info.src = vids[vids.length - 1];
  info.quals = [];
  for (const u of vids) if (info.quals.length < 6) info.quals.push({ label: /\.m3u8/i.test(u) ? "HLS" : "MP4", url: u });

  const embeds = embedsFromHtml(r.text, url);
  info.embeds = embeds;
  // v6 · EMBED69 (red cuevana): iframe interno /vidurl/… → página con los
  // enlaces CIFRADOS (AES-CBC, clave en el propio HTML). Se descifran y
  // se añaden como embeds normales, con su idioma (LAT primero).
  if (!o.skipEmbeds) {
    const vidUrls = [...new Set([...r.text.matchAll(/(?:src|href|data-src)="([^"]*\/vidurl\/[^"]+)"/g)].map(m => absolutize(m[1], url)))].filter(Boolean).slice(0, 2);
    for (const vu of vidUrls) {
      try {
        const links = await extractEmbed69(vu);
        for (const l of links) {
          if (!embeds.includes(l.url)) embeds.push(l.url);
        }
        info._embed69 = links.map(l => ({ server: l.server, lang: l.lang }));
      } catch (e) { /* sin links cifrados */ }
    }
    // v6 · CUEVANAPRO API: la ficha lista episodios como anclas #s1-e1 y
    // el player se pide a /api/episodio/{type}/{slug}/{season}/{episode}
    // que devuelve HTML con el iframe /vidurl/. Si hay data-slug, probar.
    const slugM = r.text.match(/data-slug="([^"]+)"/);
    const epAnchor = (String(url).match(/#s(\d+)-e(\d+)/) || []);
    const wantEp = o.ep ? String(parseInt(o.ep, 10) || 1) : (epAnchor[2] || "1");
    const wantSeason = epAnchor[1] || "1";
    if (slugM && !vidUrls.length) {
      try {
        const type = /\/anime\//i.test(url) ? "anime" : (/\/serie\//i.test(url) ? "serie" : "pelicula");
        if (type !== "pelicula") {
          const api = "https://" + hostOf(url) + "/api/episodio/" + type + "/" + encodeURIComponent(slugM[1]) + "/" + wantSeason + "/" + wantEp;
          const ar = await httpGet(api, 12000, { "accept": "application/json", "referer": url });
          if (ar.ok) {
            const d = JSON.parse(ar.text);
            if (d && d.html) {
              const vu2 = (d.html.match(/(?:src|href)="([^"]*\/vidurl\/[^"]+)"/) || [])[1];
              if (vu2) {
                const abs = absolutize(vu2, url);
                const links = await extractEmbed69(abs);
                for (const l of links) if (!embeds.includes(l.url)) embeds.push(l.url);
                info._embed69 = links.map(l => ({ server: l.server, lang: l.lang }));
              }
            }
          }
        }
      } catch (e) { /* sin API de episodio */ }
    }
  }
  // enlaces a EPISODIOS/CAPÍTULOS de la misma serie (página de serie → episodio 1):
  // latanime /ver/…-episodio-N, plantillas /temporada/N/capitulo/N, /episodio/N…
  // v6: también /temporada/<slug>-N/ (seriesflixhd) y /episodio/<slug>-TxN/
  info.epLinks = [];
  info.seasonLinks = [];
  {
    const seenEp = new Set();
    for (const mm of r.text.matchAll(/href="([^"]*)"[^>]*>/gi)) {
      const abs = absolutize(mm[1], url);
      if (!abs || abs === url || seenEp.has(abs)) continue;
      if (hostOf(abs) !== hostOf(url)) continue;
      const isSeason = /\/temporada\/[a-z0-9-]+-\d+\/?$/i.test(abs);
      if (isSeason) { info.seasonLinks.push(abs); continue; }
      const isEp = /\/ver\/[^"]*episodio-\d+/i.test(abs) || /\/temporada\/\d+\/capitulo\/\d+/i.test(abs) || /\/episodio\/\d+/i.test(abs) || /\/capitulo[-/]\d+/i.test(abs) || /\/episodio\/[a-z0-9-]+-\d+x\d+\/?$/i.test(abs);
      if (isEp) { seenEp.add(abs); if (info.epLinks.length < 6) info.epLinks.push(abs); }
    }
    // si piden un episodio concreto, priorizarlo (1x1, 2x5, episodio-N…)
    if (o.ep && info.epLinks.length) {
      const E = String(parseInt(o.ep, 10) || 1);
      const want = info.epLinks.find(l => l.includes("episodio-" + E) || l.includes("/" + E + "/") || l.includes("capitulo/" + E) || new RegExp("-\\d+x" + E + "/?$").test(l));
      if (want) info.epLinks = [want, ...info.epLinks.filter(l => l !== want)];
    } else if (info.epLinks.length) {
      const first = info.epLinks.find(l => /episodio-1\b|capitulo\/1\b|-\d+x1\/?$|\/1\/?$/.test(l)) || info.epLinks[0];
      info.epLinks = [first, ...info.epLinks.filter(l => l !== first)];
    }
  }
  // páginas de links intermedias (cinecalidad): abrirlas y sacar sus embeds
  if (!o.skipEmbeds) {
    for (const lp of linkPagesFromHtml(r.text)) {
      try {
        const lr = await httpGet(lp, 10000);
        if (!lr.ok) continue;
        for (const e2 of embedsFromHtml(lr.text, lp)) {
          if (!embeds.includes(e2) && embeds.length < 10) embeds.push(e2);
        }
        // también vídeos directos en la página de links
        for (const v2 of findVideos(lr.text)) {
          if (!info.quals.some(x => x.url === v2) && info.quals.length < 8) info.quals.push({ label: /\.m3u8/i.test(v2) ? "HLS" : "MP4", url: v2 });
        }
        await sleep(250);
      } catch (e) { /* siguiente */ }
    }
  }
  info.servers = [];          // [{host, src|error, ok}]
  // latanime lleva el nombre del servidor junto al data-player
  const nameMap = [];
  for (const mm of r.text.matchAll(/data-player="([A-Za-z0-9+/=]{8,})"\s*>([^<]{1,20})</g)) {
    try {
      const dec = Buffer.from(mm[1], "base64").toString("utf-8");
      if (/^https?:\/\//i.test(dec)) nameMap.push([dec, stripTags(mm[2]).toLowerCase()]);
    } catch (e) { }
  }
  if (embeds.length && !o.skipEmbeds) {
    // resuelve los embeds EN PARALELO (máx. 4 a la vez para no fundir el free tier)
    const chunks = [];
    for (let i = 0; i < Math.min(embeds.length, 8); i += 4) chunks.push(embeds.slice(i, i + 4));
    for (const chunk of chunks) {
      const results = await Promise.allSettled(chunk.map(async emb => {
        const ex = extractorFor(emb);
        if (!ex) return { host: hostOf(emb), error: "sin extractor", name: nameOf(emb), embedUrl: emb };
        const out = await ex.fn(emb);
        const label = nameOf(emb) || ex.name;
        return { host: hostOf(emb), name: label, src: out.src, quals: out.quals, extractor: ex.name, embedUrl: emb, mode: out.mode || null, durationSec: out.durationSec || null };
      }));
      for (const rr of results) {
        if (rr.status !== "fulfilled") { info.servers.push({ error: String(rr.reason && rr.reason.message || rr.reason).slice(0, 80) }); continue; }
        info.servers.push(rr.value);
        if (rr.value.src && !info.src) info.src = rr.value.src;
        if (rr.value.quals) for (const q of rr.value.quals) if (!info.quals.some(x => x.url === q.url)) info.quals.push(q);
      }
      if (info.src && !o.allServers) break;   // con UNO reproducible basta para la app
    }
  }
  function nameOf(emb) { for (const [u, n] of nameMap) if (u === emb) return n; return null; }
  return info;
}

/* ════════════════════════════════════════════════════════════════
   MASTER RESOLVE INFINITO — «pase lo que pase»
   1. Resuelve la URL pedida.
   2. Si no hay vídeo VERIFICADO: busca MÁS páginas del mismo título
      (webs integradas + multi-buscador, SIN límite de dedupe: los
      duplicados también se prueban) y las abre una por una.
   3. Cada vídeo candidato se VERIFICA (Range/EXTM3U). El primero que
      responde es EL vídeo. Se prueban hasta 30 páginas / 60 s.
   ════════════════════════════════════════════════════════════════ */
async function masterResolve(url, q, kind, ep) {
  const t0 = Date.now();
  const trace = [];
  const tried = [];
  const dub = q ? dubStatus(q) : null;
  const slug = q ? slugify(q) : null;

  /* v8.1 · CANAL GT2: si la URL es una FICHA del ecosistema (las 9 webs),
     se resuelve por el canal directo .translate.goog — más rápido y fiable
     que abrir la página: JSON puro de la ficha + m3u8 verificados */
  try {
    if (url && /(solo-latino\.com|flixlat\.com|playspelis\.com|peliculaplay\.com|dramasfree\.com|123pelicula\.com|321moviesfree\.com|123flmsfree\.com|cuevana4br\.com)/i.test(url)) {
      const pid = GT2.parseIdent(url);
      if (pid && pid.seg) {
        const d = await GT2.detail(pid.seg, pid.tipo, parseInt(ep, 10) || pid.ep || 1, { verify: true });
        if (d && d.ok && d.media && d.media.length) {
          const best = d.media.find(m => m.verified) || d.media[0];
          if (best && best.url) {
            return Object.assign({}, {
              title: d.title, src: best.url, poster: d.poster || "", year: d.year,
              kind: "hls", totalEps: d.totalEps || 1,
              referer: "https://" + GT2.FLAGSHIP + "/",
              from: url, tried: 1, ms: Date.now() - t0,
              verified: "gt2/canal-directo" + (best.verified ? "+hls" : ""),
              ficha: { id: d.id, numericId: d.numericId, urlNumerica: d.urlNumerica, seasons: d.seasons, dubs: d.dubbingList, media: d.media },
              dub, slugDirecto: slug,
              trace: [{ page: url, why: "canal directo .goog (gt2): ficha + m3u8 sin abrir la página" }]
            });
          }
        }
      }
    }
  } catch (e) { /* sigue el flujo normal */ }

  /* guard anti-tráiler: tras verificar el vídeo, mide su DURACIÓN REAL;
     si es corta de más no es contenido completo → sigue buscando */
  async function acceptVideo(info, u, v, why) {
    const min = MIN_DURATION[kind] || 12 * 60;
    if (v.kind === "tunel") {
      // túnel (vimeos & co.): medir duración pasando por la tubería
      const dur = await probeDurationSec(info.src, info.referer).catch(() => null);
      const durMin = dur === null ? null : Math.round(dur / 60);
      return Object.assign(info, { from: u, tried: tried.length, ms: Date.now() - t0,
        verified: "tunel/" + (info._srv || "embed"), duracionSec: dur, duracionMin: durMin,
        dub, slugDirecto: slug, trace });
    }
    const dur = await probeDurationSec(info.src, info.referer || u);
    const durOk = dur === null || dur >= min;   // null = no medible (live/manifest raro): pasa
    const durMin = dur === null ? null : Math.round(dur / 60);
    if (!durOk) {
      trace.push({ page: u, why, note: "descartado: dura " + durMin + " min (¿tráiler?), mín " + Math.round(min / 60) + " min" });
      return null;
    }
    return Object.assign(info, { from: u, tried: tried.length, ms: Date.now() - t0,
      verified: v.kind + (info._srv ? "/" + info._srv : ""), duracionSec: dur, duracionMin: durMin,
      dub, slugDirecto: slug, trace });
  }

  async function tryPage(u, why) {
    tried.push(u);
    try {
      const info = await resolvePage(u, { ep });
      // VALIDACIÓN DE TÍTULO: la página debe corresponder a lo pedido (evita
      // entregar "B: The Beginning" cuando se pidió "Dragon Ball"). Se mira
      // el título de la ficha contra el pedido (y su traducción ES).
      if (q && info.title) {
        // se limpian muletillas de las webs ("Ver o Descargar X Online")
        const stripWeb = t => normTitle(String(t)
          .replace(/^ver\s+(o\s+)?(descargar|pelicula|peliculas|serie|anime)\s*/i, "")
          .replace(/\s+online(\s+gratis)?(\s*[-–|].*)?$/i, "")
          .replace(/\s+[-–|]\s*(cinecalidad|cuevana|pelisplus|gnula|repelis|cinemitas|playfy|latanime|henaojara|otakustv)[^]*$/i, ""));
        const want = [normTitle(q)];
        const qEs = translateTitle(q);
        if (qEs !== q) want.push(normTitle(qEs));
        const got = stripWeb(info.title);
        const matchTitle = want.some(w => {
          if (!w || !got) return true;    // sin datos: no bloquear
          if (got === w || got.includes(w) || w.includes(got)) return true;
          // ≥60% de palabras clave compartidas
          const w1 = new Set(w.split(" ").filter(x => x.length > 2));
          const w2 = new Set(got.split(" ").filter(x => x.length > 2));
          if (!w1.size || !w2.size) return true;
          let inter = 0; for (const x of w1) if (w2.has(x)) inter++;
          return inter / Math.min(w1.size, w2.size) >= 0.6;
        });
        if (!matchTitle) {
          trace.push({ page: u, why, note: "descartada: es «" + String(info.title).slice(0, 40) + "» y se pidió «" + q.slice(0, 40) + "»" });
          return null;
        }
      }
      trace.push({ page: u, why, servers: (info.servers || []).map(s => ({ host: s.host || "?", name: s.name || null, ok: !!s.src, error: s.error || null })) });
      // candidato directo del HTML
      if (info.src) {
        const v = await verifyVideo(info.src, u);
        trace[trace.length - 1].check = { http: v.http, kind: v.kind, ok: v.ok };
        if (v.ok) { const hit = await acceptVideo(info, u, v, why); if (hit) return hit; }
      }
      // candidatos de los extractores (ya traen src; verificar también)
      for (const s of (info.servers || [])) {
        if (!s || !s.src) continue;
        // MODE EMBED (vimeos & co.): el CDN firma desde el navegador
        // (xvs-playback-guard). El server devuelve el EMBED como playerUrl
        // y la app lo carga en iframe — duración medida del propio embed.
        if (s.mode === "embed") {
          const dur = s.durationSec || null;
          const min = MIN_DURATION[kind] || 12 * 60;
          if (dur !== null && dur < min) {
            trace.push({ page: u, why, note: "descartado embed: dura " + Math.round(dur / 60) + " min (¿tráiler?), mín " + Math.round(min / 60) + " min" });
            continue;
          }
          info.src = s.src;
          info.playerUrl = s.embedUrl || u;
          info.mode = "embed";
          info._srv = s.name || s.extractor || "embed";
          info.referer = u;
          return Object.assign(info, { from: u, tried: tried.length, ms: Date.now() - t0,
            verified: "embed/" + info._srv, duracionSec: dur, duracionMin: dur === null ? null : Math.round(dur / 60),
            dub, slugDirecto: slug, trace });
        }
        const v = await verifyVideo(s.src, s.embedUrl || u);
        if (v.ok) {
          info.src = s.src;
          info.referer = s.embedUrl ? "https://" + hostOf(s.embedUrl) + "/" : u;
          info._srv = s.name || s.extractor || "embed";
          const hit = await acceptVideo(info, u, v, why);
          if (hit) return hit;
          info.src = null; info._srv = null;   // era tráiler: probar siguiente server
        }
      }
      // sin vídeo: si la página lista capítulos, ABRIR el episodio pedido
      if ((info.epLinks || []).length) {
        trace[trace.length - 1].note = "serie sin vídeo directo → abro episodio";
        for (const epu of info.epLinks.slice(0, 2)) {
          const hitEp = await tryPage(epu, "episodio desde serie");
          if (hitEp) return hitEp;
        }
      }
      // v6: sin epLinks pero con TEMPORADAS (seriesflixhd): abrir la
      // temporada 1 (o la indicada por ep/season) y seguir la cadena
      if (!(info.epLinks || []).length && (info.seasonLinks || []).length) {
        trace[trace.length - 1].note = "serie sin episodios → abro temporada";
        const wanted = (ep && String(parseInt(String(ep).split(/[xX]/)[0], 10) || 1)) || "1";
        const sea = info.seasonLinks.find(l => l.endsWith("-" + wanted + "/") || l.endsWith("-" + wanted)) || info.seasonLinks[0];
        const hitSea = await tryPage(sea, "temporada desde serie");
        if (hitSea) return hitSea;
      }
      if ((info.totalEps || 0) > 0 || (info.epNums || []).length) {
        trace[trace.length - 1].note = "sin vídeo reproducible, pero capítulos listados";
      }
    } catch (e) {
      trace.push({ page: u, why, error: String(e && e.message || e).slice(0, 90) });
    }
    return null;
  }

  /* v6 · POOL DE CONCURRENCIA: en vez de probar páginas UNA A UNA (19 en
     75 s), se lanzan en tandas de N a la vez y la primera que dé vídeo
     verificado GANA y cancela el resto. N=3: los CDN de dood/filemoon
     limitan por IP — con 6 en paralelo empiezan a devolver error_wrong_ip
     y 404; con 3 se mantiene el ritmo sin disparar el anti-abuso. */
  async function tryPagesParallel(urls, why, concurrency, deadlineMs) {
    const t0p = Date.now();
    let idx = 0;
    let winner = null;
    const worker = async () => {
      while (!winner && idx < urls.length) {
        if (deadlineMs && Date.now() - t0p > deadlineMs) return;
        const i = idx++;
        try {
          const hit = await tryPage(urls[i].u, urls[i].why || why);
          if (hit) { winner = hit; return; }
        } catch (e) { /* siguiente */ }
      }
    };
    const n = Math.max(1, Math.min(concurrency || 6, urls.length));
    await Promise.race([
      Promise.all(Array.from({ length: n }, worker)),
      new Promise(r => setTimeout(r, deadlineMs || 75000))
    ]);
    return winner;
  }

  // 0) la propia URL (si llegó vacía — solo ?q= — se salta directo al fan-out)
  if (/^https?:\/\//i.test(url)) {
    let hit = await tryPage(url, "pedido");
    if (hit) return hit;
  }

  if (q) {
    // 1) FAN-OUT SLUG UNIVERSAL: buscadores internos de las webs PRIMERO
    //    (dan el slug REAL del catálogo), patrones directos después.
    //    Intercalado: 1º las 6 mejores búsquedas, luego slugs, luego resto.
    //    Si el título viene EN INGLÉS y los catálogos latinos lo tienen
    //    traducido, también se lanza el fan-out con la traducción ES.
    const qEs = translateTitle(q);
    const fanJobs = [slugFanout(q, kind, ep).catch(() => [])];
    if (qEs !== q) fanJobs.push(slugFanout(qEs, kind, ep).catch(() => []));
    // v6: sinónimos JP/romaji — muchos catálogos listan "Sousou no Frieren"
    for (const syn of titleSynonyms(q)) fanJobs.push(slugFanout(syn, kind, ep).catch(() => []));
    const fans = await Promise.all(fanJobs);
    const fan = [...fans[0], ...(fans[1] || []).map(c => Object.assign({}, c, { why: "ES:" + c.why }))];
    const synFan = fans.slice(2).flat();
    for (const c of synFan) fan.push(Object.assign({}, c, { why: "SYN:" + c.why }));
    const busq = fan.filter(c => c.why.includes("busqueda:"));
    const slugs = fan.filter(c => !c.why.includes("busqueda:"));
    /* v6 · ROUND-ROBIN por web: antes slugs.slice(0,8) se quedaba SOLO con
       las 8 primeras (todas de la misma web) y las fuentes de abajo de la
       lista (seriesflixhd…) nunca entraban. Ahora: 1ª candidata de CADA web,
       luego la 2ª de cada web, etc. — todas las fuentes tienen su turno. */
    const bySite = new Map();
    for (const c of slugs) {
      const site = (c.why.split(":")[1] || "").split(" ")[0];
      if (!bySite.has(site)) bySite.set(site, []);
      bySite.get(site).push(c);
    }
    const rr = [];
    let added = true;
    for (let round = 0; added; round++) {
      added = false;
      for (const list of bySite.values()) {
        if (list[round]) { rr.push(list[round]); added = true; }
      }
    }
    const ordenados = [...busq.slice(0, 4), ...rr.slice(0, 12), ...busq.slice(4), ...rr.slice(12)];
    /* v6: fan-out PARALELO — antes 22 páginas una a una; ahora tandas de
       6 en paralelo con las 40 candidatas del fan-out */
    {
      const hit = await tryPagesParallel(ordenados.slice(0, 40).map(c => ({ u: c.u, why: c.why })), "fanout", 3, 55000);
      if (hit) {
        const h = hostOf(hit.from);
        if (h && discGet(h)) discScore(h, true);
        return hit;
      }
    }
    // 2) más páginas del MISMO título: webs + multi-buscador (fallback)
    const suffix = kind === "movie" ? " película" : (ep ? " capítulo " + ep : " capítulo 1");
    const siteRes = await searchSiteResults(q, kind).catch(() => []);
    const webRes = await webSearchAll(q + " latino" + suffix + " online", 24).catch(() => []);
    const cands = [];
    const seen = new Set();
    for (const c of siteRes.concat(webRes)) {
      if (!c || !c.u || !/^https?:\/\//i.test(c.u)) continue;
      const k = c.u.split("#")[0];
      if (seen.has(k)) continue;
      seen.add(k);
      if (tried.includes(k)) continue;
      cands.push(c);
    }
    // latinos primero (ranking 100% latino con score), después todo
    cands.forEach(c => { c._ls = latinoScore(c.u, c.t); });
    cands.sort((a, b) => (b._ls - a._ls) || ((b.l || 0) - (a.l || 0)));
    // 3) abrir páginas hasta dar con el vídeo (v6: PARALELO, 45 páginas en
    //    tandas de 6, 80 s de techo — antes 30 secuenciales en 75 s)
    {
      const hit = await tryPagesParallel(
        cands.slice(0, 45).map(c => ({ u: c.u, why: (c.src || c.src0 || "web") + (c._ls > 0 ? " ·latino" : "") })),
        "web", 3, 80000
      );
      if (hit) {
        const h = hostOf(hit.from);
        if (h && discGet(h)) discScore(h, true);
        return hit;
      }
      for (const c of cands.slice(0, 45)) {
        const h2 = hostOf(c.u);
        if (h2 && discGet(h2)) discScore(h2, false);
      }
    }
    // 4) sin vídeo completo: se reporta HONESTAMENTE (solo-tráiler si se vio)
    const sawTrailer = trace.some(t => /tráiler/.test(t.note || ""));
    return Object.assign({ error: sawTrailer ? "solo se encontraron tráilers/promos, no el contenido completo" : "sin vídeo reproducible tras " + tried.length + " páginas",
      from: url, tried: tried.length, ms: Date.now() - t0, dub, slugDirecto: slug, soloTrailer: sawTrailer, trace, pageUrl: url });
  }
  return Object.assign({ error: "sin vídeo reproducible tras " + tried.length + " páginas", from: url, tried: tried.length, ms: Date.now() - t0, dub, slugDirecto: slug, trace, pageUrl: url });
}

/* ════════════════════════════════════════════════════════════════
   METADATOS (AniList / Cinemeta / Jikan) — gratis, sin clave
   ════════════════════════════════════════════════════════════════ */
const ANILIST_Q = "query($n:Int){ Page(perPage:$n){ media(type:ANIME, sort:TRENDING_DESC){ id title{romaji english} episodes coverImage{large} } } }";

async function anilistTrending(n) {
  const r = await postJson("https://graphql.anilist.co", { query: ANILIST_Q, variables: { n } }, 12000);
  if (!r.ok) throw new Error("anilist HTTP " + r.status);
  const data = JSON.parse(r.text);
  const arr = (((data.data || {}).Page || {}).media) || [];
  if (!arr.length) throw new Error("anilist vacío");
  return arr.map(m => ({
    q: (m.title && (m.title.romaji || m.title.english)) || "",
    t: (m.title && (m.title.romaji || m.title.english)) || "",
    p: (m.coverImage && m.coverImage.large) || "",
    e: m.episodes || null
  })).filter(x => x.t);
}
async function jikanTop(n) {
  const r = await httpGet("https://api.jikan.moe/v4/top/anime?limit=" + Math.min(n, 25), 12000);
  if (!r.ok) throw new Error("jikan HTTP " + r.status);
  const data = JSON.parse(r.text);
  const arr = (data.data || []).slice(0, n);
  return arr.map(m => ({ q: m.title || m.title_english || "", t: m.title || m.title_english || "", p: (m.images && m.images.jpg && m.images.jpg.large_image_url) || "", e: m.episodes || null }))
    .filter(x => x.t);
}
async function trendingItems(n) {
  if (CFG.metadataUrl) {
    const r = await httpGet(CFG.metadataUrl, 12000);
    const data = JSON.parse(r.text);
    if (Array.isArray(data.items) && data.items.length) return data.items.slice(0, n);
  }
  try { return await anilistTrending(n); } catch (e) { console.warn("anilist:", e.message); }
  return await jikanTop(n);
}

async function cinemetaJson(part, ms) {
  const r = await httpGet(CFG.cinemetaUrl + part, ms || 12000);
  if (!r.ok || !r.text) throw new Error("cinemeta HTTP " + r.status);
  return JSON.parse(r.text);
}
function cinemetaCard(m, kind) {
  return {
    t: (m.name || "").slice(0, 90), y: String(m.releaseInfo || "").slice(0, 9),
    p: (m.poster || "").replace("/small/", "/medium/"), kind,
    imdb: m.id || m.imdb_id || null, r: m.imdbRating || null
  };
}
async function cinemetaTop(kind, limit) {
  const d = await cinemetaJson("/catalog/" + kind + "/top/skip=0.json");
  return (d.metas || []).slice(0, limit).map(m => cinemetaCard(m, kind));
}
async function cinemetaSearch(kind, q) {
  const d = await cinemetaJson("/catalog/" + kind + "/top/search=" + encodeURIComponent(q) + ".json");
  return (d.metas || []).slice(0, 12).map(m => cinemetaCard(m, kind));
}
async function anilistSearchAnime(q, limit) {
  const QL = "query($q:String,$n:Int){ Page(perPage:$n,page:1){ media(search:$q,type:ANIME){ title{romaji english} startDate{year} coverImage{large} } } }";
  const r = await postJson("https://graphql.anilist.co", { query: QL, variables: { q, n: limit || 10 } }, 12000);
  if (!r.ok) throw new Error("anilist HTTP " + r.status);
  const data = JSON.parse(r.text);
  const arr = (((data.data || {}).Page || {}).media) || [];
  return arr.map(a => ({
    t: (a.title && (a.title.romaji || a.title.english)) || "",
    y: a.startDate && a.startDate.year ? String(a.startDate.year) : "",
    p: (a.coverImage && a.coverImage.large) || "", kind: "anime"
  })).filter(x => x.t);
}

/* ════════════════════════════════════════════════════════════════
   ÍNDICE DE LA RED — el plugin maestro fusiona TODO:
   · 118 plugins del ecosistema Kino/ZUPER (addons.zupertv.online)
   · hosts de reproductores con su extractor propio
   · webs de plantilla integradas
   ════════════════════════════════════════════════════════════════ */
const KINO_SOURCES = [
  { name: "PelisPlus", host: "pelisplushd.to", cat: "movies" },
  { name: "PelisPlus", host: "pelisplushd.la", cat: "movies" },
  { name: "CineCalidad", host: "cinecalidad.vg", cat: "movies" },
  { name: "LaMovie", host: "lamovie.org", cat: "movies" },
  { name: "HackStore", host: "hackstore2.com", cat: "movies" },
  { name: "SeriesMetro", host: "seriesmetro.net", cat: "series" },
  { name: "Seriesflix", host: "seriesflixhd.homes", cat: "series" },
  { name: "Embed69", host: "embed69.org", cat: "movies", embed: true },
  { name: "Zoowomaniacos", host: "zoowomaniacos.org", cat: "movies" },
  { name: "OK.ru", host: "ok.ru", cat: "movies", embed: true },
  { name: "StreamWish", host: "streamwish.com", cat: "*", embed: true, extractor: "streamwish" },
  { name: "StreamWish", host: "streamwish.to", cat: "*", embed: true, extractor: "streamwish" },
  { name: "Voe", host: "voe.sx", cat: "*", embed: true, extractor: "voe" },
  { name: "FileLions", host: "filelions.com", cat: "*", embed: true },
  { name: "Vimeos", host: "vimeos.net", cat: "*", embed: true },
  { name: "Filemoon", host: "filemoon.sx", cat: "*", embed: true, extractor: "filemoon (PoW+AES)" },
  { name: "Dood", host: "doodstream.com", cat: "*", embed: true, extractor: "dood" },
  { name: "MP4Upload", host: "mp4upload.com", cat: "*", embed: true, extractor: "mp4upload" },
  { name: "Mixdrop", host: "mixdrop.is", cat: "*", embed: true },
  { name: "Lulu", host: "luluvdo.com", cat: "*", embed: true }
];

let KINO_INDEX = null;
function kinoIndex() {
  if (KINO_INDEX === null) {
    KINO_INDEX = { plugins: [] };
    for (const f of [path.join(__dirname, "kino-index.json"), path.join(process.cwd(), "kino-index.json")]) {
      try { KINO_INDEX = JSON.parse(fs.readFileSync(f, "utf-8")); break; } catch (e) { }
    }
  }
  return KINO_INDEX;
}

/* ---------- MASTER SEARCH: TODO en una sola tarjeta ---------- */
async function masterSearch(q, kind, limit) {
  const kinds = kind && ["movie", "series", "anime"].includes(kind) ? [kind] : ["movie", "series", "anime"];
  const suffix = kinds.length === 1 && kinds[0] === "movie" ? "latino película online" : "latino capítulo 1";
  const jobs = [];
  if (kinds.includes("movie")) jobs.push(cinemetaSearch("movie", q).then(x => x, () => []));
  if (kinds.includes("series")) jobs.push(cinemetaSearch("series", q).then(x => x, () => []));
  if (kinds.includes("anime")) jobs.push(anilistSearchAnime(q, 10).then(x => x, () => []));
  // páginas fuente: webs integradas + multi-buscador (más resultados para latinos)
  jobs.push(searchSiteResults(q, kinds[0]).then(x => ({ pages: x }), () => ({ pages: [] })));
  jobs.push(webSearchAll(q + " " + suffix, 24).then(x => ({ pages: x }), () => ({ pages: [] })));

  const settled = await Promise.all(jobs);
  const cards = [];
  const pages = [];
  for (const s of settled) {
    if (!s) continue;
    if (Array.isArray(s)) { cards.push(...s); continue; }
    if (Array.isArray(s.pages)) { pages.push(...s.pages); continue; }
  }

  /* v8.1 · CANAL GT2: fichas del ecosistema como FUENTES instantáneas.
     1) catálogo cosechado (0 ms, con alias en español);
     2) si no está → SERP VIVA (DDG/Bing vía proxy de Google) que APRENDE
        la ficha → la próxima vez sale al instante.        */
  let gt2Via = null;
  try {
    let fichas = [];
    const cat = GT2.searchCatalog(q, 5);
    if (cat && cat.length) {
      gt2Via = "catalogo";
      fichas = cat.map(e => GT2.catToItem(e, 1));
    } else {
      const live = await GT2.findLive(q, 1, { maxFichas: 2, maxItems: 4, serpMs: 12000 });
      if (live && live.ok && live.items && live.items.length) { gt2Via = "serp-viva"; fichas = live.items; }
    }
    for (const f of fichas) {
      if (!f || !f.url) continue;
      pages.unshift({ t: f.title || q, u: f.url, l: f.dub === "latino" ? 1 : 0, src: "solo-latino(" + (gt2Via || "?") + ")", totalEps: f.eps || null });
    }
  } catch (e) { /* sin GT2 → flujo normal */ }
  // fichas deduplicadas por (tipo+título) — solo las FICHAS se deduplican,
  // las páginas NO: cada una es una fuente distinta aunque el título repita
  const byKey = new Map();
  for (const c of cards) {
    const k = c.kind + "|" + normTitle(c.t);
    const prev = byKey.get(k);
    // quédate con la que tenga póster; acumula el año si falta
    if (!prev || (!prev.p && c.p)) byKey.set(k, Object.assign(prev || {}, c));
    else if (prev && !prev.y && c.y) prev.y = c.y;
  }
  const out = [...byKey.values()].map(c => Object.assign(c, { sources: [] }));
  const nq = normTitle(q);
  // casar páginas con fichas por similitud de título (estricto: la ficha debe
  // contener el título buscado o viceversa, y la página debe parecer la MISMA obra)
  const loose = [];
  const nqLen = nq.split(" ").filter(Boolean).length;
  for (const pg of pages) {
    const nt = normTitle(pg.t);
    let best = null, bestScore = 0;
    for (const c of out) {
      const ct = normTitle(c.t);
      if (!ct || !nt) continue;
      let sc = 0;
      if (ct === nt || ct === nq) sc = 100;
      else if (ct.includes(nt) || nt.includes(ct)) {
        // inclusión laxa: vale solo si los títulos comparten >=60% de palabras
        const w1 = new Set(ct.split(" ").filter(Boolean));
        const w2 = new Set(nt.split(" ").filter(Boolean));
        let inter = 0;
        for (const w of w2) if (w1.has(w)) inter++;
        const ratio = inter / Math.max(1, Math.min(w1.size, w2.size));
        sc = ratio >= 0.6 ? 60 + Math.round(ratio * 10) : 0;
      }
      if (sc > bestScore) { bestScore = sc; best = c; }
    }
    const source = { host: hostOf(pg.u), u: pg.u, l: pg.l || 0, name: pg.src || (KINO_SOURCES.find(s => s.host === hostOf(pg.u)) || {}).name || hostOf(pg.u), totalEps: pg.totalEps || null };
    if (best && bestScore >= 60) {
      if (!best.sources.some(s => s.u === source.u)) best.sources.push(source);
    } else {
      const kk = "page|" + normTitle(pg.t) + "|" + source.host;
      const ex = loose.find(x => x._k === kk);
      if (ex) ex.sources.push(source);
      else loose.push(Object.assign({ _k: kk, t: pg.t, kind: "page", p: pg.p || "", l: pg.l || 0, y: "" }, { sources: [source] }));
    }
  }
  for (const c of out) {
    c.l = c.sources.length && c.sources.every(s => s.l) ? 1 : 0;
    // un anime ficha NO se marca latino salvo que una fuente lo diga (nunca sub)
    if (c.kind === "anime" && !c.sources.some(s => s.l)) c.l = 0;
  }
  const items = out
    .sort((a, b) => (Math.min(b.sources.length, 1) - Math.min(a.sources.length, 1))
      || ((normTitle(b.t) === nq ? 1 : 0) - (normTitle(a.t) === nq ? 1 : 0))
      || ((b.l || 0) - (a.l || 0)))
    .concat(loose)
    .slice(0, limit || 14);
  return { q, kind: kinds.join("+"), items, deduped: { cards: cards.length, kept: out.length, pages: pages.length }, via: { searx: CFG.searx.length, sites: activeSites().map(s => s.name) } };
}

/* ════════════════════════════════════════════════════════════════
   SERVIDOR HTTP
   ════════════════════════════════════════════════════════════════ */
function cors(res, extra) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type,Range,Referer");
  if (extra) Object.entries(extra).forEach(([k, v]) => res.setHeader(k, v));
}
function sendJson(res, code, obj) {
  cors(res);
  res.writeHead(code, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(obj));
}

/* lectura del body (para el PUENTE: POST /v1/ultra/parse-search) */
function readBody(req, limitBytes) {
  return new Promise(resolve => {
    const chunks = [];
    let n = 0;
    req.on("data", c => {
      n += c.length;
      if (n > (limitBytes || 6 * 1024 * 1024)) { req.destroy(); resolve(""); return; }
      chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf-8")));
    req.on("error", () => resolve(""));
  });
}

/* ════════════════════════════════════════════════════════════════
   ULTRAPLUGIN v1.0 — las 9 webs del ecosistema /es/detail/{tipo}/{ID}
   (SoloLatino, PlaySpelis, FlixLat, 123FlmsFree, PeliculaPlay,
   321MoviesFree, 123Pelicula, Cuevana4BR, DramasFree) unidas en un
   plugin con ficha por ID universal + resolve por extractores del
   propio servidor + red MÓVIL (UA Android/WebView + cookie-jar).
   Rutas: /v1/ultra/ids · /v1/ultra/detail · /v1/ultra/resolve
          /v1/ultra/search · /v1/ultra/latest · /v1/ultra/health
   v6.2: respaldo con navegador REAL (Chromium) en modo celular contra
   el WAF de Cloudflare + anime nuevo (/v1/ultra/latest).
   ════════════════════════════════════════════════════════════════ */
let ULTRA = null;
try {
  ULTRA = require("./plugins/ultraplugin");
  ULTRA.initServerCtx({
    // el servidor comparte su jar de cookies con el plugin (rawGet: 1 intento —
    // los reintentos los cuenta el propio plugin con su _tries por operación)
    httpGet: async (url, ms, extra) => {
      const r = await rawGet(url, ms, extra);
      return { status: r.status, body: r.text ? await r.text() : "" };
    },
    extractorFor: u => extractorFor(u),
    verifyVideo: verifyVideo,
    hostOf: hostOf
  });
  console.log("UltraPlugin ON: " + ULTRA.sites.length + " webs del ecosistema /es/detail/{tipo}/{ID}");
} catch (e) {
  console.warn("UltraPlugin no se pudo cargar (el resto del servidor sigue):", e.message);
}

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, "http://x");
  let p = u.pathname;
  if (req.method === "OPTIONS") { cors(res); res.writeHead(204); res.end(); return; }

  /* token (nube): sin RX_TOKEN todo abierto (uso local) */
  let authOk = !CFG.token;
  if (CFG.token) {
    const seg = p.split("/")[1];
    if (u.searchParams.get("token") === CFG.token) authOk = true;
    else if (seg && seg === CFG.token) { authOk = true; p = "/" + p.slice(seg.length + 2); }
  }
  const OPEN = ["/", "/index.html", "/v1/health"];
  if (!authOk && !OPEN.includes(p)) {
    sendJson(res, 401, { error: "token requerido", hint: "usa ?token=… o https://TU-SERVICIO.onrender.com/TOKEN/v1/…" });
    return;
  }

  /* ═══ PUENTE (v6.2.2): la app trae el HTML de la página de búsqueda ═══
     (su IP móvil pasa el WAF de Cloudflare) y el servidor le devuelve
     las URLs EXACTAS /es/detail/{tipo}/{ID}/{ep} para las 9 webs.     */
  if (p === "/v1/ultra/parse-search" && (req.method === "POST" || req.method === "PUT")) {
    if (!ULTRA) { sendJson(res, 503, { error: "UltraPlugin no cargado" }); return; }
    const raw = await readBody(req, 6 * 1024 * 1024);
    let payload = {};
    if (/json/i.test(String(req.headers["content-type"] || ""))) {
      try { payload = JSON.parse(raw || "{}"); } catch (e) { sendJson(res, 400, { error: "JSON no válido: " + e.message }); return; }
    } else {
      /* HTML crudo en el body: host/q/ep pueden venir en la query */
      payload = { html: raw };
    }
    for (const k of ["q", "host", "ep", "limit"]) {
      const qp = u.searchParams.get(k);
      if (qp != null && payload[k] == null) payload[k] = qp;
    }
    const out = await ULTRA.parseSearch(payload);
    sendJson(res, out.ok ? 200 : 400, out);
    return;
  }

  if (req.method !== "GET") { sendJson(res, 405, { error: "solo GET (la excepción es POST /v1/ultra/parse-search)" }); return; }

  try {
    /* ---- motor de auto-descubrimiento ---- */
    if (p === "/v1/discover") {
      const r = await discoverRound();
      sendJson(res, 200, Object.assign({ ok: true, total: discSites().length, activas: discSites(true).length }, r));
      return;
    }
    if (p === "/v1/discover/status") {
      sendJson(res, 200, {
        ok: true, running: DISC.running, lastRun: DISC.lastRun ? new Date(DISC.lastRun).toISOString() : null,
        total: discSites().length, activas: discSites(true).length,
        sites: discSites()
      });
      return;
    }

    /* ---- health ---- */
    if (p === "/v1/health") {
      sendJson(res, 200, {
        ok: true, v: VERSION, app: "rx-server", mega: true,
        uptime: Math.round((Date.now() - START) / 1000),
        traductor: { v: 1, activo: true, nota: "fichas del ecosistema vía proxy de Google Translate (pasa el WAF desde Render)" },
        animeDb: animeDb().length,
        extractores: EXTRACTORS.map(e => e.name),
        buscadores: { searx: CFG.searx.length, ddg: !!CFG.ddgUrl, bing: !!CFG.bingUrl },
        ultra: ULTRA ? { v: ULTRA.VERSION, sites: ULTRA.sites.length, sitesUp: ULTRA.sites.map(s => s.name) } : { cargado: false },
        sites: activeSites().map(s => s.name),
        token: !!CFG.token
      });
      return;
    }

    /* ---- trending (anime) ---- */
    if (p === "/v1/trending") {
      const limit = Math.min(40, Math.max(1, parseInt(u.searchParams.get("limit") || "16", 10) || 16));
      const k = "trending:" + limit;
      let items = cacheGet(k, CFG.cache.trendingMin * 60000);
      const hit = items != null;
      if (!hit) { items = await trendingItems(limit); cachePut(k, items); }
      sendJson(res, 200, { items, cache: hit });
      return;
    }

    /* ---- search clásico (webs + buscador) ---- */
    if (p === "/v1/search") {
      const q = (u.searchParams.get("q") || "").trim().slice(0, 90);
      if (!q) { sendJson(res, 400, { error: "falta ?q=" }); return; }
      const limit = Math.min(24, Math.max(1, parseInt(u.searchParams.get("limit") || "10", 10) || 10));
      const k = "search:" + q.toLowerCase();
      let out = cacheGet(k, CFG.cache.searchMin * 60000);
      const hit = out != null;
      if (!hit) {
        const [siteRes, webRes] = await Promise.allSettled([searchSiteResults(q), webSearchAll(q + " latino capítulo 1", 16)]);
        let items = [];
        if (siteRes.status === "fulfilled") items = items.concat(siteRes.value);
        if (webRes.status === "fulfilled") items = items.concat(webRes.value);
        out = { items: items.slice(0, limit), via: { sites: activeSites().map(s => s.name) } };
        cachePut(k, out);
      }
      sendJson(res, 200, Object.assign({ q, cache: hit }, out));
      return;
    }

    /* ---- plugin maestro: tendencias ---- */
    if (p === "/v1/master/trending") {
      const kind = ["movie", "series", "anime"].includes(u.searchParams.get("kind")) ? u.searchParams.get("kind") : "movie";
      const limit = Math.min(40, Math.max(1, parseInt(u.searchParams.get("limit") || "16", 10) || 16));
      const k = "mtrend:" + kind + ":" + limit;
      let items = cacheGet(k, CFG.cache.trendingMin * 60000);
      const hit = items != null;
      if (!hit) {
        items = kind === "anime"
          ? (await trendingItems(limit)).map(x => ({ t: x.t, p: x.p, y: x.y || "anime", kind: "anime", q: x.q || x.t }))
          : await cinemetaTop(kind, limit);
        cachePut(k, items);
      }
      sendJson(res, 200, { kind, items, cache: hit });
      return;
    }

    /* ---- plugin maestro: búsqueda TODO (fichas + todas las fuentes) ---- */
    if (p === "/v1/master/search") {
      const q = (u.searchParams.get("q") || "").trim().slice(0, 90);
      if (!q) { sendJson(res, 400, { error: "falta ?q=" }); return; }
      const kind = u.searchParams.get("kind") || "";
      const limit = Math.min(24, Math.max(1, parseInt(u.searchParams.get("limit") || "14", 10) || 14));
      const k = "msearch:" + kind + ":" + q.toLowerCase();
      let out = cacheGet(k, CFG.cache.searchMin * 60000);
      const hit = out != null;
      if (!hit) { out = await masterSearch(q, kind, limit); cachePut(k, out); }
      sendJson(res, 200, Object.assign({ cache: hit }, out));
      return;
    }

    /* ---- plugin maestro: RESOLVE INFINITO ---- */
    if (p === "/v1/master/resolve") {
      const url = u.searchParams.get("url") || "";
      const q = (u.searchParams.get("q") || "").trim().slice(0, 90);
      const kind = u.searchParams.get("kind") || "";
      const ep = (u.searchParams.get("ep") || "").trim().slice(0, 5);
      if (!/^https?:\/\//i.test(url) && !q) { sendJson(res, 400, { error: "falta ?url= o ?q=" }); return; }
      // CACHÉ RÁPIDO por título (la 2ª vez responde en ms) — v6: si la
      // entrada tiene >25 min se RE-VERIFICA el enlace antes de servirla
      // (los HLS firmados mueren a la hora; nunca se sirve un link muerto)
      const ck = rcacheKey(q || url, kind, ep);
      let cached = q ? rcacheGet(ck) : null;
      if (cached && cached.src && (Date.now() - (cached._at || 0)) > 25 * 60 * 1000) {
        const v = await verifyVideo(cached.src, cached.referer || "").catch(() => ({ ok: false }));
        if (!v.ok) { cached = null; RCACHE.delete(ck); }
        else cached._at = Date.now();
      } else if (cached) cached._at = cached._at || Date.now();
      if (cached) { sendJson(res, 200, Object.assign({ cache: true, ms: 1 }, cached)); return; }
      const t0 = Date.now();
      const info = await masterResolve(url, q, kind, ep);
      // solo se cachean los ACIERTOS (con vídeo verificado)
      if (info && info.src && q) { info._at = Date.now(); rcachePut(ck, info); }
      sendJson(res, 200, Object.assign({ cache: false, resolveMs: Date.now() - t0, from: url }, info));
      return;
    }

    /* ---- ¿tiene DOBLAJE LATINO? (consulta directa para la app) ---- */
    if (p === "/v1/dub") {
      const q = (u.searchParams.get("q") || "").trim();
      if (!q) { sendJson(res, 400, { error: "falta ?q=" }); return; }
      const st = dubStatus(q);
      sendJson(res, 200, { q, dub: st, latino: st === "latino", confianza: st === "desconocido" ? "baja (no está en la base curada; verifícalo resolviendo)" : "alta (base curada)" });
      return;
    }

    /* ---- registro de FUENTES (integradas desde el inicio + descubiertas) ---- */
    if (p === "/v1/sources") {
      const disc = discSites(true);
      sendJson(res, 200, {
        ok: true,
        integradas: SLUG_SOURCES.map(s => ({ name: s.name, base: s.base, kind: s.kind, latino: !!s.latino, slugDirecto: !!s.fan || !!s.page })),
        descubiertas: disc.map(s => ({ host: s.host, search: s.search, kind: s.kind, latino: s.latino, score: s.score })),
        total: SLUG_SOURCES.length + disc.length,
        nota: "las integradas traen patrón slug directo; las descubiertas se calibran al sondearse y crecen solas cada 2 h"
      });
      return;
    }

    /* ---- plugin maestro: índice de la red ---- */
    if (p === "/v1/master/sources") {
      const ki = kinoIndex();
      sendJson(res, 200, {
        total: (ki.plugins || []).length + KINO_SOURCES.length + activeSites().length + EXTRACTORS.length,
        kinoPlugins: (ki.plugins || []).length,
        plugins: (ki.plugins || []).slice(0, 40),
        hostsConExtractor: KINO_SOURCES,
        extractores: EXTRACTORS.map(e => ({ name: e.name, hosts: e.re.source.slice(0, 60) })),
        sites: activeSites().map(s => ({ name: s.name, base: s.base, latino: !!s.latino, verificado: s._verificado || null })),
        buscadores: { searx: CFG.searx, ddg: hostOf(CFG.ddgUrl), bing: "bing.com/rss" },
        nota: "Índice fusionado: 118 plugins Kino/ZUPER (addons.zupertv.online) + reproductores resueltos en servidor + webs latinas verificadas."
      });
      return;
    }

    /* ---- resolve clásico (ahora con extractores embebidos) ---- */
    if (p === "/v1/resolve") {
      const url = u.searchParams.get("url") || "";
      if (!/^https?:\/\//i.test(url)) { sendJson(res, 400, { error: "falta ?url=" }); return; }
      const k = "resolve:" + url;
      let info = cacheGet(k, CFG.cache.resolveMin * 60000);
      const hit = info != null;
      if (!hit) { info = await resolvePage(url); cachePut(k, info); }
      sendJson(res, 200, Object.assign({ cache: hit }, info));
      return;
    }

    /* ---- proxy CORS: texto Y binario con Range (HLS/MP4) ---- */
    if (p === "/v1/proxy" || p === "/v1/stream") {
      const url = u.searchParams.get("url") || "";
      if (!/^https?:\/\//i.test(url)) { sendJson(res, 400, { error: "falta ?url=" }); return; }
      /* v6.2.3 · GUARD SSRF: nunca releer la red interna ni el bloque de
         metadatos de la nube (169.254.169.254) aunque vengan por DNS */
      let ssrfHost = "";
      try { ssrfHost = new URL(url).hostname; } catch (e) { }
      let ipBlocked = !ssrfHost
        || /^(localhost|127\.|0\.0\.0\.0|10\.|192\.168\.|169\.254\.)/i.test(ssrfHost)
        || ssrfHost === "[::1]" || ssrfHost === "::1"
        || /^172\.(1[6-9]|2\d|3[01])\./.test(ssrfHost);
      if (!ipBlocked && !/^(\d{1,3}\.){3}\d{1,3}$/.test(ssrfHost)) {
        try {
          const dns = require("dns").promises;
          const addrs = await dns.lookup(ssrfHost, { all: true });
          ipBlocked = addrs.some(a => /^(10\.|127\.|0\.0\.0\.0|169\.254\.|192\.168\.)/.test(a.address)
            || a.address === "::1" || /^172\.(1[6-9]|2\d|3[01])\./.test(a.address));
        } catch (e) { /* DNS caído: que lo intente el fetch normal */ }
      }
      if (ipBlocked) { sendJson(res, 403, { error: "guard SSRF: IPs internas y de metadatos no permitidas" }); return; }
      const range = req.headers["range"] || "";
      const refParam = u.searchParams.get("referer") || "";
      // timeout solo de CONEXIÓN: los vídeos largos fluyen sin cortes
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 15000);
      let connected = false;
      try {
        // intentos: (1) tal cual + referer dado, (2) referer = propio host del
        // CDN (anti-hotlink de fireload & co.), (3) sin referer
        const intentos = [];
        const baseH = { "user-agent": UA_DESK_WIN, "accept-language": "es,es-419;q=0.9,en;q=0.6" };
        if (range) baseH["range"] = range;
        if (refParam) intentos.push(Object.assign({ referer: refParam }, baseH));
        intentos.push(Object.assign({ referer: "https://" + hostOf(url) + "/" }, baseH));
        intentos.push(baseH);
        let r = null;
        for (const h of intentos) {
          try {
            const rr = await fetch(url, { signal: ctrl.signal, redirect: "follow", headers: h });
            if (rr.ok || rr.status === 206) { r = rr; connected = true; break; }
            // 4xx: probar siguiente combinación de headers
            if (rr.status >= 400) { try { await rr.body.cancel(); } catch (e) { } continue; }
            r = rr; connected = true; break;
          } catch (e) { /* siguiente intento */ }
        }
        if (!r) { sendJson(res, 502, { error: "el CDN rechazó la descarga (403) tras " + intentos.length + " intentos" }); return; }
        clearTimeout(t);   // conectado: el flujo puede durar lo que dure el vídeo
        const ct = r.headers.get("content-type") || (/\.m3u8|\.ts(\?|$)/i.test(url) ? "application/vnd.apple.mpegurl" : /\.mp4(\?|$)/i.test(url) ? "video/mp4" : "application/octet-stream");
        const passthrough = { "content-type": ct };
        for (const h of ["content-range", "accept-ranges", "content-length"]) {
          const v = r.headers.get(h);
          if (v) passthrough[h] = v;
        }
        cors(res, Object.entries(passthrough));
        res.writeHead(r.status, passthrough);
        if (r.body) {
          const reader = r.body.getReader();
          let sent = 0;
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            sent += value.byteLength;
            if (p === "/v1/proxy" && sent > CFG.proxyMaxBytes) { res.end(); return; }
            res.write(Buffer.from(value));
          }
        }
        res.end();
      } finally { if (!connected) clearTimeout(t); }
      return;
    }

    /* ════════ v8.4 · SEEKEE: VÍDEO DIRECTO EN ESPAÑOL ═════════════════
       /v1/seekee/v/<detailPath>/<ep>.mp4?se=N
       La app (RxPro) ve esta URL como un «stream» de episodios (prefix +
       número + .mp4) y reproduce cada capítulo SIN extraer páginas: al
       pedir el N, el servidor resuelve el MP4 firmado en español (doblaje
       latino con preferencia) y:
         · por defecto → 302 a /v1/proxy (el vídeo fluye POR ESTE servidor:
           a prueba de firmas ligadas a IP y de Referers del CDN)
         · &direct=1   → 302 directo al CDN (más rápido, sin pasar por aquí)
       Cada llamada firma fresca: no caduca nunca para el usuario. */
    if (p.startsWith("/v1/seekee/v/")) {
      const m = p.match(/^\/v1\/seekee\/v\/([a-z0-9-]{3,80})\/(\d{1,4})\.mp4$/i);
      if (!m) { sendJson(res, 404, { error: "ruta no válida: /v1/seekee/v/<detailPath>/<ep>.mp4?se=N" }); return; }
      const seQ = Math.max(0, parseInt(u.searchParams.get("se") || "1", 10) || 0);
      const epQ = Math.max(1, parseInt(m[2], 10) || 1);
      const t0 = Date.now();
      const r = await SK.resolveSpanish(m[1], seQ, epQ);
      if (!r || !r.url) { sendJson(res, 502, { error: "sin streams para ese capítulo (sin doblaje español o sin recurso)", v: VERSION }); return; }
      const destino = u.searchParams.get("direct") === "1"
        ? r.url
        : "/v1/proxy?referer=" + encodeURIComponent("https://movieboxhd.net/") + "&url=" + encodeURIComponent(r.url);
      res.writeHead(302, { Location: destino, "Cache-Control": "no-store" });
      res.end();
      console.log("[seekee-video] " + m[1] + " se" + seQ + "ep" + epQ + " → " + r.audio + " " +
        (r.streams || []).map(s => s.res + "p").join("/") + " (" + (Date.now() - t0) + " ms)");
      return;
    }

    /* ════════ v7 · ANIME: buscar CUALQUIER título + fichas por traductor ════════ */

    /* buscar en el catálogo (local AniList + AniList vivo en paralelo):
       tarjetas con póster/año/episodios para la hoja «Añadir» de la app.
       v8: primero las tarjetas del CATÁLOGO COSECHADO (pósters y fichas
       REALES de las webs, con id numérico 26766-S para el salto directo) */
    if (p === "/v1/anime/search" || p === "/v1/anime/catalog") {
      const q = (u.searchParams.get("q") || "").trim().slice(0, 90);
      if (!q) { sendJson(res, 400, { error: "falta ?q=" }); return; }
      const limit = Math.min(24, Math.max(1, parseInt(u.searchParams.get("limit") || "12", 10) || 12));
      const k = "asearch:" + q.toLowerCase() + ":" + limit;
      let out = cacheGet(k, CFG.cache.searchMin * 60000);
      const hit = out != null;
      if (!hit) {
        /* v8 · catálogo cosechado: fichas reales de las webs */
        let catCards = [];
        try {
          catCards = GT2.searchCatalog(q, limit).map(e => GT2.catToCard(e));
        } catch (e) { }
        const jobs = [Promise.resolve(dbSearch(q, limit)), anilistSearchAnime(q, limit).then(x => x, () => [])];
        const settled = await Promise.allSettled(jobs);
        const dbCards = settled[0].status === "fulfilled" ? settled[0].value : [];
        let alCards = settled[1].status === "fulfilled" ? settled[1].value : [];
        /* AniList vivo: a formato de tarjeta y quitar duplicados con la db */
        alCards = alCards.map(c => ({
          t: c.t, p: c.p, y: c.y, e: null, f: "anime", g: [], d: "",
          score: normT(c.t) === normT(q) ? 100 : 60, q: c.t
        })).filter(c => c.t);
        const seen = new Set();
        const cards = [];
        for (const c of catCards.concat(dbCards).concat(alCards)) {
          const kk = normT(c.t);
          if (seen.has(kk)) continue;
          seen.add(kk);
          cards.push(c);
        }
        cards.sort((a, b) => (b.score || 0) - (a.score || 0));
        out = {
          ok: true, q, total: cards.length, db: animeDb().length,
          catalogo: GT2.harvestStatus().fichas,
          items: cards.slice(0, limit),
          nota: "catálogo cosechado de las webs (fichas reales, id 26766-S) + catálogo local AniList + búsqueda viva en AniList"
        };
        cachePut(k, out);
      }
      sendJson(res, 200, Object.assign({ cache: hit }, out));
      return;
    }

    /* v8 · CATÁLOGO COMPLETO paginado: TODO LO DE ESAS PÁGINAS, hoja a hoja */
    if (p === "/v1/catalog") {
      const q = (u.searchParams.get("q") || "").trim().slice(0, 90);
      const page = Math.max(1, parseInt(u.searchParams.get("page") || "1", 10) || 1);
      const limit = Math.min(60, Math.max(1, parseInt(u.searchParams.get("limit") || "30", 10) || 30));
      const cat = GT2.loadCatalog();
      let rows = cat.rows;
      if (q) {
        rows = GT2.searchCatalog(q, 500).map(e => e.r);
      } else {
        rows = rows.slice().sort((a, b) => (b.s || 0) - (a.s || 0));
      }
      const slice = rows.slice((page - 1) * limit, page * limit);
      sendJson(res, 200, {
        ok: true, q: q || null, page, limit,
        total: rows.length, pages: Math.ceil(rows.length / limit),
        items: slice.map(r => ({
          id: String(r.i) + "-S", numericId: String(r.i), title: r.n, kind: r.c === 0 ? "movie" : "drama",
          url: GT2.detailUrl(GT2.FLAGSHIP, r.c === 0 ? "movie" : "drama", String(r.i) + "-S", 1),
          poster: r.p || "", year: r.y || null, eps: r.e || null, score: r.s || null, dub: r.dub || "sub"
        })),
        v: VERSION
      });
      return;
    }

    /* v8 · estado del cosechador del catálogo */
    if (p === "/v1/harvest/status" || p === "/v1/anime/harvest") {
      sendJson(res, 200, Object.assign({ ok: true, v: VERSION }, GT2.harvestStatus()));
      return;
    }

    /* LA búsqueda del anime: título → URLs exactas /es/detail/{tipo}/{ID}/{ep}
       · items  → fichas YA conocidas (índice): url lista para abrir en la app
       · cards  → tarjetas del catálogo (AniList) cuando el índice no lo tiene
       · plan   → el plan puente para que la app lo encuentre con SU IP
       v8: 1) catálogo cosechado (26766-S) · 2) salto por ID numérico ·
       3) índice v7/puente como siempre */
    if (p === "/v1/anime/find") {
      const q = (u.searchParams.get("q") || "").trim().slice(0, 120);
      const ep = (u.searchParams.get("ep") || "").trim().slice(0, 5);
      const limit = Math.min(24, Math.max(1, parseInt(u.searchParams.get("limit") || "12", 10) || 12));
      if (!q) { sendJson(res, 400, { error: "falta ?q= (el título del anime, o un ID: 26766 / 26766-S)" }); return; }
      const t0 = Date.now();
      const epN = parseInt(ep, 10) || 1;

      /* v8 · SALTO POR ID NUMÉRICO (el truco de 26766-S, directo) */
      if (/^\d{1,8}(?:[-_.][\w-]*)?$/.test(q)) {
        try {
          const d = await GT2.detail(q, "drama", epN, { verify: false });
          if (d && d.ok) {
            const it = {
              title: d.title, id: String(d.numericId || q) + "-S", kind: d.kind,
              url: d.urlNumerica || d.url, match: true, poster: d.poster,
              year: d.year, eps: d.totalEps, dub: d.dub,
              seasons: d.seasons, dubs: d.dubbingList, source: "id-numerico"
            };
            sendJson(res, 200, {
              ok: true, q, mode: "id-numerico", items: [it], cards: [],
              ms: Date.now() - t0, v: VERSION,
              hint: "salto directo por ID numérico (truco 26766-S): items[0].url lista para la app"
            });
            return;
          }
        } catch (e) { /* sigue con el flujo normal */ }
      }

      /* v8.4 · SEEKEE VÍDEO DIRECTO — EL CANAL PRINCIPAL: búsqueda
         instantánea + MP4 en ESPAÑOL (doblaje latino) resuelto en ~1-2 s,
         sin anuncios y sin extraer páginas. La app recibe items[0].url =
         <este servidor>/v1/seekee/v/<path>/<ep>.mp4?se=N — un «stream» de
         episodios que reproduce directamente: cada capítulo pedido firma
         un MP4 fresco (nunca caduca) y fluye por /v1/proxy de aquí. */
      try {
        const sk = await SK.searchSeekee(q, limit);
        if (sk && sk.length) {
          /* orden de candidatos: primero las tarjetas SIN etiqueta de
             idioma ([English]/[netflix] — variantes cuyo dub-list suele
             no traer esla), y entre ellas la de título exacto */
          const qn = (q || "").toLowerCase().replace(/\[.*?\]/g, " ").replace(/[^a-z0-9]+/g, " ").trim();
          const norm = s => String(s || "").toLowerCase().replace(/\[.*?\]/g, " ").replace(/[^a-z0-9]+/g, " ").trim();
          const rank = c => (/\[(english|netflix)\]/i.test(c.title || "") ? 1 : 0) * 10 + (norm(c.title) === qn ? 0 : 1);
          /* candidatos con título COMPATIBLE con lo buscado: exacto si lo
             hay; si no, variantes por prefijo de palabras (p. ej. «jujutsu
             kaisen» → «Jujutsu Kaisen S1-S3»). Nunca se salta a OTRO
             título («dragon ball» no debe devolver Dragon Ball Super). */
          const compat = c => {
            const n = norm(c.title);
            return n === qn || n.startsWith(qn + " ") || qn.startsWith(n + " ");
          };
          const exactos = sk.filter(c => compat(c) && norm(c.title) === qn);
          const pool = (exactos.length ? exactos : sk.filter(compat));
          const cand = pool.slice().sort((a, b) => rank(a) - rank(b)).slice(0, 3);
          /* hasta 3 intentos: el PRIMERO con doblaje/subtítulos en español
             gana (español latino > castellano > vose); si ninguno tiene
             español, no se fuerza el vídeo y sigue el flujo clásico (la
             familia tendrá el latino) */
          let r = null;
          for (const c of cand) {
            if (!c.detailPath) continue;
            const rr = await SK.resolveSpanish(c.detailPath, 1, epN);
            if (rr && rr.url && /español/i.test(rr.audio || "")) { r = rr; break; }
          }
          if (r && r.url) {
            const proto = String(req.headers["x-forwarded-proto"] || "http").split(",")[0].trim() || "http";
            const base = proto + "://" + (req.headers.host || "localhost:" + CFG.port);
            const esSerie = r.kind === "drama";
            const it = {
              title: r.title, kind: r.kind, match: true,
              url: base + "/v1/seekee/v/" + r.detailPath + "/" + (esSerie ? Math.max(1, epN) : 1) + ".mp4?se=" + (esSerie ? 1 : 0),
              poster: r.poster, year: r.year,
              eps: esSerie ? (r.totalEps || null) : null,
              se: esSerie ? 1 : 0, ep: esSerie ? Math.max(1, epN) : 1,
              audio: r.audio, dub: r.dub, seasons: r.seasons,
              quality: (r.streams || []).map(s => s.res + "p").join("/"),
              source: "seekee-video", es: true
            };
            sendJson(res, 200, {
              ok: true, q, mode: "seekee-video", items: [it], cards: sk.slice(0, limit),
              total: sk.length, ms: Date.now() - t0, v: VERSION,
              hint: "items[0].url = stream .mp4 DIRECTO en " + r.audio + " (la app lo reproduce sin extraer nada); cards[] = más resultados Seekee para tocar"
            });
            return;
          }
          /* sin vídeo español para la mejor tarjeta → sigue el flujo
             clásico (catálogo cosechado → SERP GT2); la rama Seekee de
             abajo añadirá las tarjetas + resolución de la familia */
        }
      } catch (e) { /* Seekee caída → catálogo/SERP de siempre */ }

      /* v8 · CATÁLOGO COSECHADO: miles de fichas indexadas por título.
         v8.3: corta solo si es EXACTA (sc≥1000) — si es aproximada («cars 2»
         ≠ «Cars»), las tarjetas Seekee muestran el título canónico correcto
         y la ficha exacta se resuelve al tocar la tarjeta */
      try {
        const cat = GT2.searchCatalog(q, limit);
        if (cat && cat.length && cat[0].sc >= 1000) {
          /* v8.3 · reordenar por parecido real con lo pedido: los números
             discriminan («cars 2» → «Coches 2» antes que «Cars») */
          const qn = GT2.normKey(q);
          const wq = qn.split(" ").filter(w => w.length > 1 || /^\d$/.test(w));
          const sim = e => {
            const tw = new Set(GT2.normKey(e.r.n).split(" "));
            let s = GT2.normKey(e.r.n) === qn ? 500 : 0;
            for (const w of wq) if (tw.has(w)) s += /^\d+$/.test(w) ? 250 : 100;
            return s;
          };
          cat.sort((a, b) => sim(b) - sim(a));
          const items = cat.map(e => GT2.catToItem(e, epN));
          sendJson(res, 200, {
            ok: true, q, mode: "catalogo", items, cards: [],
            total: items.length,
            ms: Date.now() - t0, v: VERSION,
            hint: "items[].url = ficha exacta /es/detail/{tipo}/{ID}-S/{ep} (ID numérico: el truco 26766-S); toca una y la app reproduce"
          });
          return;
        }
      } catch (e) { /* sin catálogo → SERP viva */ }

      /* v8.3 · CANAL SEEKEE (instantáneo, SIN anuncios): el catálogo de la
         app Seekee/MovieBox (aoneroom) responde en ~300 ms sin token desde
         cualquier servidor. Se usa como capa de DESCUBRIMIENTO: devuelve
         tarjetas con el título canónico en inglés + año + tipo; en paralelo
         el servidor resuelve la ficha jugable por el canal GT2 (SERP viva
         sobre las 9 webs de la familia) y la APRENDE → al tocar la tarjeta
         ya sale del catálogo: 0 ms. Si el SERP está caído, las tarjetas
         Seekee se muestran igual (resultados al instante, sin esperas). */
      try {
        const sk = await SK.searchSeekee(q, limit);
        if (sk && sk.length) {
          const mejor = sk[0];
          const canonico = mejor && mejor.title && GT2.titleMatches(q, mejor.title) ? mejor.title : null;
          if (canonico) {
            /* resolución en paralelo: SERP viva con el TÍTULO CANÓNICO (en
               inglés) que Seekee acaba de dar — mucho mejor acierto que el
               título en español del usuario. Máx 9 s; si tarda, seguimos. */
            const resolve = GT2.findLive(canonico, epN, { maxFichas: 3, maxItems: 3, serpMs: 9000 })
              .then(live => {
                if (live && live.ok && live.items && live.items.length) return live.items;
                return null;
              }).catch(() => null);
            const items = await Promise.race([
              resolve,
              new Promise(r2 => setTimeout(() => r2("lenta"), 9500))
            ]);
            if (Array.isArray(items) && items.length) {
              sendJson(res, 200, {
                ok: true, q, mode: "seekee+resuelta", items, cards: sk,
                via: "seekee→gt2", ms: Date.now() - t0, v: VERSION,
                hint: "Seekee la encontró al instante y la ficha jugable ya está resuelta y aprendida; cards[] = más resultados Seekee (sin anuncios)"
              });
              return;
            }
            /* el SERP va lento o está caído: resolve sigue en background y
               aprenderá la ficha cuando caiga — entrego YA las tarjetas */
            resolve.then(its => { if (Array.isArray(its) && its.length) console.log("[seekee] ficha aprendida en background:", canonico); }).catch(() => { });
            sendJson(res, 200, {
              ok: true, q, mode: "seekee", items: [], cards: sk,
              via: "seekee", ms: Date.now() - t0, v: VERSION,
              hint: "resultados Seekee al instante (sin anuncios); al tocar una tarjeta la app repite /v1/anime/find?q=<título> y el servidor resuelve la ficha (y la aprende)"
            });
            return;
          }
          /* sin coincidencia fuerte: tarjetas de descubrimiento tal cual */
          sendJson(res, 200, {
            ok: true, q, mode: "seekee", items: [], cards: sk,
            via: "seekee", ms: Date.now() - t0, v: VERSION,
            hint: "resultados Seekee al instante (sin anuncios); toca una tarjeta para buscar su ficha"
          });
          return;
        }
      } catch (e) { /* Seekee caído → SERP viva */ }

      /* v8.1 · SERP VIVA (no necesitas saber el ID): el título no está en
         el catálogo → el servidor lo BUSCA en DuckDuckGo (vía el propio
         proxy de Google; DDG indexa las fichas de la web), resuelve la
         ficha por el canal directo, la APRENDE en el catálogo con sus
         alias en español (AniList) y la devuelve. La próxima búsqueda del
         mismo título ya sale del catálogo: INSTANTÁNEA. */
      try {
        const live = await GT2.findLive(q, epN, { maxFichas: 3, maxItems: 3, serpMs: 15000 });
        if (live && live.ok && live.items && live.items.length) {
          sendJson(res, 200, {
            ok: true, q, mode: "serp-viva", items: live.items, cards: [],
            via: live.via, candidatos: live.candidatos,
            ms: Date.now() - t0, v: VERSION,
            hint: "primera vez: la busqué en vivo y la APRENDÍ con sus alias en español → la próxima vez sale al instante del catálogo"
          });
          return;
        }
      } catch (e) { /* sigue el flujo v7 (puente con la IP del móvil) */ }

      if (!ULTRA) { sendJson(res, 503, { error: "UltraPlugin no cargado" }); return; }
      const r = await ULTRA.find(q, { limit, ep: epN });
      /* tarjetas del catálogo para lo que el índice aún no conoce */
      const cards = (r.mode === "index" && r.items && r.items.some(i => i.match)) ? [] : dbSearch(q, limit);
      const out = Object.assign({}, r, {
        cards,
        ms: Date.now() - t0,
        v: VERSION,
        hint: "items[].url = ficha exacta lista para la WebView de la app; si no hay items con match, enseña cards y al tocarla la app repite /v1/anime/find?q=<título de la tarjeta> (o sigue plan del puente)"
      });
      sendJson(res, r.ok ? 200 : 502, out);
      return;
    }

    /* la FICHA COMPLETA de un capítulo: v8 la lee por el CANAL DIRECTO
       .translate.goog (JSON puro, más rápido) y si se satura cae al
       proxy traductor clásico. Devuelve los m3u8 DIRECTOS verificados
       + episodios + temporadas. Acepta: 26766 · 26766-S · websiteParam
       · URL completa (con o sin episodio) */
    if (p === "/v1/anime/detail" || p === "/v1/gt/detail") {
      const id = (u.searchParams.get("id") || u.searchParams.get("url") || "").trim().slice(0, 220);
      const kind = (u.searchParams.get("kind") || u.searchParams.get("type") || "").trim().slice(0, 12);
      const ep = (u.searchParams.get("ep") || "").trim().slice(0, 5);
      const fresh = u.searchParams.get("fresh") === "1";
      const verify = u.searchParams.get("verify") !== "0";
      if (!id) {
        sendJson(res, 400, {
          error: "falta ?id= — ID numérico (26766), 26766-S, websiteParam o URL completa",
          ejemplos: [
            "/v1/anime/detail?id=26766-S&kind=drama&ep=1   (truco del usuario: ID numérico)",
            "/v1/anime/detail?id=FHlVhWt6O4KFZJnoMQejq-Rent-a-Girlfriend&kind=drama&ep=1",
            "/v1/anime/detail?url=https://latino.solo-latino.com/es/detail/drama/26766-S/3"
          ]
        });
        return;
      }
      let out = null;
      try { out = await GT2.detail(id, kind, ep, { fresh, verify }); } catch (e) { out = { ok: false, error: String(e.message || e) }; }
      /* respaldo: proxy traductor clásico (translate.google.com) */
      if (!out || !out.ok) {
        try {
          const out2 = await GT.detail(id, kind, ep, { fresh, verify });
          if (out2 && out2.ok) out = out2;
          else if (out && /saturado|no pude leer/i.test(String(out.error || ""))) out = Object.assign({}, out2, { canalFallback: "traductor clásico" });
        } catch (e) { }
      }
      /* aprende: la ficha existe → el índice del servidor la recuerda */
      if (out.ok && ULTRA) {
        try {
          ULTRA.recordToIndex([{ title: out.title, id: out.id, kind: out.kind, poster: out.poster, host: out.host }]);
        } catch (e) { }
        /* v8: y también alimenta el catálogo local (crece solo) */
        try { GT2.recordLearned(out); } catch (e) { }
      }
      sendJson(res, out.ok ? 200 : 404, out);
      return;
    }

    /* verificación ligera: ¿el m3u8 del capítulo N sigue vivo? */
    if (p === "/v1/anime/verify") {
      const id = (u.searchParams.get("id") || u.searchParams.get("url") || "").trim().slice(0, 220);
      const kind = (u.searchParams.get("kind") || "drama").trim().slice(0, 12);
      const ep = (u.searchParams.get("ep") || "1").trim().slice(0, 5);
      if (!id) { sendJson(res, 400, { error: "falta ?id=" }); return; }
      let d = null;
      try { d = await GT2.detail(id, kind, ep, { verify: false }); } catch (e) { d = null; }
      if (!d || !d.ok) { try { d = await GT.detail(id, kind, ep, { verify: false }); } catch (e) { d = null; } }
      if (!d || !d.ok) { sendJson(res, 404, d || { ok: false, error: "no pude leer la ficha" }); return; }
      let alive = 0;
      for (const mm of (d.media || [])) {
        mm.verified = await GT.verifyHls(mm.url).catch(() => false);
        if (mm.verified) alive++;
      }
      sendJson(res, 200, {
        ok: alive > 0, id: d.id, ep: parseInt(ep, 10) || 1, title: d.title,
        media: d.media, vivos: alive, de: (d.media || []).length
      });
      return;
    }

    /* salud del canal directo v8 + proxy traductor clásico */
    if (p === "/v1/anime/gt-health" || p === "/v1/gt/health") {
      const h2 = await GT2.health().catch(() => ({ ok: false }));
      let h = {};
      try { h = await GT.health(); } catch (e) { }
      sendJson(res, 200, Object.assign({ ok: true, v: VERSION, canalDirecto: h2, traductor: h, ecosistema: GT.ECO_HOSTS }));
      return;
    }

    /* ════════ ULTRAPLUGIN: ecosistema /es/detail/{tipo}/{ID} ════════ */
    if (p === "/v1/ultra/ids") {
      sendJson(res, 200, ULTRA.index());
      return;
    }
    if (p === "/v1/ultra/health") {
      sendJson(res, 200, ULTRA.health());
      return;
    }
    if (p === "/v1/ultra/detail") {
      if (!ULTRA) { sendJson(res, 503, { error: "UltraPlugin no cargado" }); return; }
      const id = (u.searchParams.get("id") || u.searchParams.get("url") || "").trim().slice(0, 160);
      const kind = u.searchParams.get("kind") || u.searchParams.get("type") || "";
      const ep = (u.searchParams.get("ep") || "").trim().slice(0, 5);
      const fresh = u.searchParams.get("fresh") === "1";
      if (!id) {
        sendJson(res, 400, {
          error: "falta ?id= — copia la parte del ID de la URL de la web",
          ejemplos: [
            "/v1/ultra/detail?id=MdpUkP2oMneAfFppRBkY4-One-Piece&kind=drama&ep=1",
            "/v1/ultra/detail?url=https://latino.solo-latino.com/es/detail/drama/MdpUkP2oMneAfFppRBkY4-One-Piece/1"
          ]
        });
        return;
      }
      const t0 = Date.now();
      const out = await ULTRA.detail(id, kind, ep, { fresh });
      sendJson(res, out.ok ? 200 : 404, Object.assign(out, { ms: Date.now() - t0 }));
      return;
    }
    if (p === "/v1/ultra/resolve") {
      if (!ULTRA) { sendJson(res, 503, { error: "UltraPlugin no cargado" }); return; }
      const id = (u.searchParams.get("id") || u.searchParams.get("url") || "").trim().slice(0, 160);
      const kind = u.searchParams.get("kind") || u.searchParams.get("type") || "";
      const ep = (u.searchParams.get("ep") || "").trim().slice(0, 5);
      const embedOnly = u.searchParams.get("embed") === "1";  // solo embeds (WebView de la app)
      const fresh = u.searchParams.get("fresh") === "1";
      if (!id) { sendJson(res, 400, { error: "falta ?id= (o ?url= completa)" }); return; }
      const t0 = Date.now();
      const out = await ULTRA.resolve(id, kind, ep, { embedOnly, fresh });
      sendJson(res, out.ok ? 200 : 404, Object.assign(out, { resolveMs: Date.now() - t0 }));
      return;
    }
    /* FIND (v6.2.1): título → URLs abribles. Busca el título en el
       ecosistema y SIEMPRE responde con algo utilizable: fichas + IDs
       (servidor alcanzable), URLs vía buscadores, o URLs de búsqueda
       interna para que la APP las abra en su WebView con su IP móvil
       (el WAF bloquea la IP del servidor, no la del móvil). */
    if (p === "/v1/ultra/find" || p === "/v1/ultra/urls") {
      if (!ULTRA) { sendJson(res, 503, { error: "UltraPlugin no cargado" }); return; }
      const q = (u.searchParams.get("q") || "").trim().slice(0, 120);
      const ep = (u.searchParams.get("ep") || "").trim().slice(0, 5);
      const limit = Math.min(24, Math.max(1, parseInt(u.searchParams.get("limit") || "12", 10) || 12));
      if (!q) { sendJson(res, 400, { error: "falta ?q= (ej. /v1/ultra/find?q=rent a girlfriend&ep=1)" }); return; }
      const t0 = Date.now();
      const out = await ULTRA.find(q, { limit, ep: parseInt(ep, 10) || 0 });
      sendJson(res, out.ok ? 200 : 502, Object.assign(out, { ms: Date.now() - t0 }));
      return;
    }
    if (p === "/v1/ultra/search") {
      if (!ULTRA) { sendJson(res, 503, { error: "UltraPlugin no cargado" }); return; }
      const q = (u.searchParams.get("q") || "").trim().slice(0, 90);
      const limit = Math.min(24, Math.max(1, parseInt(u.searchParams.get("limit") || "18", 10) || 18));
      if (!q) { sendJson(res, 400, { error: "falta ?q=" }); return; }
      const out = await ULTRA.search(q, { limit });
      sendJson(res, out.ok ? 200 : 502, out);
      return;
    }
    /* anime NUEVO: últimos agregados por navegador real en modo celular
       (alias /v1/ultra/new). site=sololatino|all|<id> · kind=anime|drama|movie */
    if (p === "/v1/ultra/latest" || p === "/v1/ultra/new") {
      if (!ULTRA) { sendJson(res, 503, { error: "UltraPlugin no cargado" }); return; }
      const site = (u.searchParams.get("site") || "sololatino").trim().slice(0, 24);
      const kind = (u.searchParams.get("kind") || "").trim().slice(0, 12);
      const limit = Math.min(48, Math.max(1, parseInt(u.searchParams.get("limit") || "24", 10) || 24));
      const fresh = u.searchParams.get("fresh") === "1";
      const t0 = Date.now();
      const out = await ULTRA.latest({ site, kind, limit, fresh });
      sendJson(res, out.ok ? 200 : 502, Object.assign(out, { ms: Date.now() - t0 }));
      return;
    }

    /* GET de conveniencia: parse-search con el HTML en la query (tests) */
    if (p === "/v1/ultra/parse-search") {
      if (!ULTRA) { sendJson(res, 503, { error: "UltraPlugin no cargado" }); return; }
      const html = u.searchParams.get("html") || "";
      if (!html) {
        sendJson(res, 400, {
          error: "este endpoint espera POST con {q, host, html, ep} en JSON (el HTML de la búsqueda que la app abrió con su IP móvil); el GET solo acepta ?html=… para pruebas"
        });
        return;
      }
      const out = await ULTRA.parseSearch({
        html, q: u.searchParams.get("q") || "", host: u.searchParams.get("host") || "",
        ep: u.searchParams.get("ep") || ""
      });
      sendJson(res, out.ok ? 200 : 400, out);
      return;
    }
    /* estado del índice de títulos (lo que el servidor ya sabe solo) */
    if (p === "/v1/ultra/index") {
      if (!ULTRA) { sendJson(res, 503, { error: "UltraPlugin no cargado" }); return; }
      sendJson(res, 200, ULTRA.indexStats());
      return;
    }

    /* ---- raíz: API pura (SIN interfaz visual — el catálogo y las portadas
       los pone la APP; este servidor SOLO entrega el link reproducible) ---- */
    if (p === "/" || p === "/index.html") {
      sendJson(res, 200, {
        ok: true, app: "rx-server", v: VERSION, mega: true, api: "json",
        rol: "SOLO resolve de vídeo: la app (Rx Pro) gestiona catálogo y portadas",
        v8: "«NUMÉRICO»: el truco del usuario (26766-S) hecho sistema — IDs numéricos, catálogo cosechado y canal directo .translate.goog",
        v81: "«BÚSQUEDA INSTANTÁNEA»: no hace falta saber ningún ID — el título que falta se busca en vivo (SERP DDG vía el proxy de Google), se APRENDE en el catálogo con sus alias en español y la próxima vez sale en 0 ms",
        v7: "proxy traductor de Google (respaldo): fichas + m3u8 del ecosistema aunque el WAF bloquee la IP del servidor",
        catalogoCosechado: GT2.harvestStatus().fichas,
        uptimeMin: Math.round((Date.now() - START) / 60000),
        extractores: EXTRACTORS.map(e => e.name),
        ultra: ULTRA ? { v: ULTRA.VERSION, sites: ULTRA.sites.length, rutas: ["/v1/ultra/ids", "/v1/ultra/detail", "/v1/ultra/resolve", "/v1/ultra/search", "/v1/ultra/find", "/v1/ultra/latest", "/v1/ultra/health"] } : null,
        sites: activeSites().length, descubiertas: discSites(true).length,
        endpoints: {
          health: "/v1/health",
          animeSearch: "/v1/anime/search?q=… (catálogo cosechado + AniList local + búsqueda viva: CUALQUIER título)",
          animeFind: "/v1/anime/find?q=…&ep=N (título o ID 26766-S → items[].url EXACTAS /es/detail/{tipo}/{ID}-S/{ep} + cards + plan puente)",
          animeDetail: "/v1/anime/detail?id=26766-S&kind=drama&ep=N (CANAL DIRECTO .goog: JSON con episodios, temporadas y m3u8 verificados; acepta ID numérico, 26766-S, websiteParam o URL)",
          animeVerify: "/v1/anime/verify?id=…&ep=N (¿el m3u8 del capítulo sigue vivo?)",
          catalog: "/v1/catalog?q=…&page=1&limit=30 (el catálogo COMPLETO cosechado, hoja a hoja)",
          harvest: "/v1/harvest/status (cuántas fichas cosechadas y cómo completarlo TODO desde Termux)",
          gtHealth: "/v1/anime/gt-health (salud del canal directo + del traductor clásico)",
          resolve: "/v1/resolve?url=…",
          masterResolve: "/v1/master/resolve?q=…&kind=movie|series|anime&ep=1 (link + duración + dub + slugDirecto)",
          masterSearch: "/v1/master/search?q=… (opcional, para la app)",
          ultraIds: "/v1/ultra/ids (las 9 webs del ecosistema /es/detail/{tipo}/{ID})",
          ultraDetail: "/v1/ultra/detail?id=…&kind=drama|movie&ep=N (ficha por ID en las 9 webs)",
          ultraResolve: "/v1/ultra/resolve?id=…&ep=N (vídeo reproducible del capítulo)",
          ultraSearch: "/v1/ultra/search?q=… (busca en las 9 webs a la vez)",
          ultraFind: "/v1/ultra/find?q=rent a girlfriend&ep=1 (título → URLs EXACTAS /es/detail/{tipo}/{ID}/{ep}; modos: index | direct | serp | puente)",
          ultraParseSearch: "POST /v1/ultra/parse-search {q, host, html, ep} — la app trae el HTML de la búsqueda (su IP móvil pasa el WAF) y el servidor devuelve las URLs exactas + las graba en su índice",
          ultraIndex: "/v1/ultra/index (títulos que el servidor ya responde solo)",
          ultraLatest: "/v1/ultra/latest?site=sololatino&kind=anime (ANIME NUEVO: últimos agregados, leídos por navegador real en modo celular; alias /v1/ultra/new)",
          dub: "/v1/dub?q=naruto (¿tiene doblaje latino?)",
          sources: "/v1/sources (fuentes integradas + descubiertas)",
          stream: "/v1/stream?url=… (binario con soporte Range)",
          discover: "/v1/discover (ronda manual)",
          discoverStatus: "/v1/discover/status"
        }
      });
      return;
    }

    sendJson(res, 404, { error: "no conozco " + p });
  } catch (e) {
    // si la respuesta ya empezó (p.ej. stream a medias), no se pueden
    // re-enviar headers: se corta la conexión sin tumbar el servidor
    if (res.headersSent) { try { res.end(); } catch (e2) { } return; }
    sendJson(res, 502, { error: String(e && e.message || e) });
  }
});

/* solo escucha cuando se ejecuta DIRECTO (node server.js); si otro módulo
   hace require de este archivo (p. ej. test-ultra.js), obtiene los helpers
   sin arrancar otro puerto */
if (require.main === module) {
server.listen(CFG.port, CFG.host, () => {
  console.log(`Rx Server MEGA ${VERSION} → puerto ${CFG.port}  (host ${CFG.host})`);
  if (process.env.PORT) console.log("PORT del entorno: modo nube ✓");
  if (CFG.token) console.log("Token ACTIVO: ?token=… o /" + CFG.token + "/v1/…");
  console.log(`Extractores en servidor: ${EXTRACTORS.map(e => e.name).join(", ")}`);
  console.log(`Webs integradas: ${activeSites().map(s => s.name).join(" · ")}`);
  console.log(`Fuentes con slug directo: ${SLUG_SOURCES.length} · DUB_DB: ${Object.keys(DUB_DB).length} títulos curados`);
  console.log("Motor de auto-descubrimiento: ON (ronda cada 2 h, /v1/discover a mano)");
  rcacheLoad();
  discStart();
  console.log("La app lo detecta sola si corre en este mismo teléfono (Termux).");
});
}

/* export de helpers para test-ultra.js y módulos que quieran reutilizar
   los extractores sin arrancar el puerto */
module.exports = { httpGet, rawGetRetry, extractorFor, verifyVideo, hostOf, CFG, EXTRACTORS: () => EXTRACTORS, ULTRA: () => ULTRA };
