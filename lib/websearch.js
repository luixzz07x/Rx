/**
 * lib/websearch.js — búsqueda en la web abierta (respaldo de la Opción B).
 * Varias fuentes en paralelo, probadas en orden de fiabilidad:
 *   1. Bing HTML (funciona desde datacenter: verificado 2026-12-21)
 *   2. SearXNG público en JSON (searx.be verificado; otras instancias 429)
 *   3. DuckDuckGo html/lite (bloqueado desde datacenter: se intenta igual y se reporta)
 * En Termux (IP del teléfono) normalmente SÍ funciona DDG.
 * Nunca se afirma "busqué en toda la web": cada respuesta reporta qué motor
 * respondió y cuál falló.
 */
const { fetchUrl } = require('./fetcher');
const db = require('./db');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const BAD_HOSTS = /(reddit|youtube|wikipedia|facebook|tiktok|instagram|twitter|x\.com|amazon|myanimelist|anilist|jikan|imdb|rotten|mubi|letterboxd|crunchyroll|netflix|primevideo|hbo|disneyplus|filmaffinity|pinterest|quora|stackexchange|justwatch|tvtropes|fandom|wikia|duckduckgo|google|bing|yahoo|duck|startpage|ecosia|brave)/i;

// ---------- parsers por motor ----------

/** Bing envuelve las URLs en redirects /ck/a?!...&u=a1<base64url>: desenenvolver */
function unwrapBing(href) {
  if (!/bing\.com\/ck\/a/i.test(href)) return href;
  const m = String(href).match(/u=a1([A-Za-z0-9_\-]+)/);
  if (!m) return null;
  try {
    let b = m[1].replace(/-/g, '+').replace(/_/g, '/');
    while (b.length % 4) b += '=';
    const dec = Buffer.from(b, 'base64').toString('utf8');
    return /^https?:\/\//.test(dec) ? dec : null;
  } catch (_) { return null; }
}

function parseBing(html) {
  const out = [];
  const s = String(html || '');
  const seen = new Set();
  const add = (href, title) => {
    const real = unwrapBing(href);
    if (!real || !/^https?:/.test(real)) return;
    if (/bing\.com|microsoft\.com|go\.micro/i.test(real)) return;
    const key = real.split('?')[0];
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ url: real, title: String(title || '').replace(/<[^>]+>/g, '').trim() });
  };
  // v7: Bing solo envuelve en <h2> ALGUNOS resultados; el resto son
  // <li class="b_algo"> con <h2><a> o <div class="b_title"><a> — se sacan
  // TODOS los <a href> de cada bloque b_algo (verificado: 20 b_algo, 1 h2).
  for (const m of s.matchAll(/<li class="b_algo"[\s\S]*?<a[^>]+href="(https?:\/\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/g)) {
    add(m[1], m[2]);
  }
  // respaldo: clásicos <h2><a href> (por si vuelve la estructura vieja)
  for (const m of s.matchAll(/<h2[^>]*><a[^>]+href="(https?:\/\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/g)) {
    add(m[1], m[2]);
  }
  return out;
}

/** Google HTML: resultados reales en <a href="/url?q=REAL"> o <div><a href="REAL"> */
function parseGoogle(html) {
  const out = [];
  const s = String(html || '');
  for (const m of s.matchAll(/href="(?:\/url\?q=|)(https?:\/\/[^"&]+)["&]/g)) {
    const url = m[1];
    if (!/^https?:/.test(url) || /google\.|gstatic|googleapis|policies/i.test(url)) continue;
    if (BAD_HOSTS.test(url)) continue;
    out.push({ url, title: '' });
  }
  // dedupe preservando el orden
  const seen = new Set();
  return out.filter((r) => { const k = r.url.split('#')[0]; if (seen.has(k)) return false; seen.add(k); return true; });
}

function parseDdg(html) {
  const out = [];
  // html.duckduckgo.com: <a class="result__a" href="URL">
  for (const m of String(html || '').matchAll(/class="result__a"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)) {
    let url = m[1]; const dd = url.match(/uddg=([^&]+)/);
    if (dd) url = decodeURIComponent(dd[1]);
    if (/^https?:/.test(url)) out.push({ url, title: m[2].replace(/<[^>]+>/g, '').trim() });
  }
  // lite.duckduckgo.com: <a class="result-link" href="...">
  if (!out.length) for (const m of String(html || '').matchAll(/class="result-link"[^>]+href="([^"]+)"/g)) {
    let url = m[1]; const dd = url.match(/uddg=([^&]+)/);
    if (dd) url = decodeURIComponent(dd[1]);
    if (/^https?:/.test(url)) out.push({ url, title: '' });
  }
  return out;
}

function parseSearx(json) {
  const out = [];
  try {
    const j = JSON.parse(json);
    for (const r of j.results || []) if (r.url && /^https?:/.test(r.url)) out.push({ url: r.url, title: r.title || '' });
  } catch (_) { }
  return out;
}

/** Mojeek: <a class="ob" href="URL"> y <h2><a href> (parser propio, sin dependencias) */
function parseMojeek(html) {
  const out = [];
  const seen = new Set();
  for (const m of String(html || '').matchAll(/<a[^>]+class="ob"[^>]+href="(https?:\/\/[^"]+)"/g)) {
    if (seen.has(m[1])) continue;
    seen.add(m[1]);
    out.push({ url: m[1], title: '' });
  }
  for (const m of String(html || '').matchAll(/<h2><a[^>]+href="(https?:\/\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/g)) {
    if (seen.has(m[1])) continue;
    seen.add(m[1]);
    out.push({ url: m[1], title: m[2].replace(/<[^>]+>/g, '').trim() });
  }
  return out;
}

/** genérico: cualquier <a href> externo con clase de resultado (startpage y otros) */
function parseGeneric() { return []; }   // startpage necesita POST/JS: se registra para coverage honesta

// ---------- motores ----------

const ENGINES = [
  {
    name: 'bing',
    url: (q) => `https://www.bing.com/search?q=${encodeURIComponent(q)}&count=20&setmkt=es-ES&setlang=es`,
    parse: (body) => parseBing(body),
  },
  {
    name: 'google',
    url: (q) => `https://www.google.com/search?q=${encodeURIComponent(q)}&num=20&hl=es`,
    parse: (body) => parseGoogle(body),
  },
  {
    name: 'searx',
    url: (q) => `https://searx.be/search?q=${encodeURIComponent(q)}&format=json&language=es`,
    parse: (body) => parseSearx(body),
  },
  {
    name: 'duckduckgo',
    url: (q) => `https://html.duckduckgo.com/html/?q=${encodeURIComponent(q)}`,
    parse: (body) => parseDdg(body),
  },
  {
    name: 'mojeek',
    url: (q) => `https://www.mojeek.com/search?q=${encodeURIComponent(q)}`,
    parse: (body) => parseMojeek(body),
  },
  {
    name: 'startpage',
    url: (q) => `https://www.startpage.com/sp/search?query=${encodeURIComponent(q)}`,
    parse: (body) => parseGeneric(),
  },
];

/**
 * Busca en todos los motores en paralelo. Devuelve:
 * { results: [{url,title,engine}], coverage: [{engine, ok, ms, n}] }
 *
 * v7: si undici baja 200 pero el HTML no trae resultados (Bing sirve una
 * página de «no resultados»/consentimiento al fingerprint TLS de Node —
 * verificado con curl en paralelo dando 10 resultados), se reintenta con
 * curl (mobileUa=false) que sí recibe la página real.
 */
async function search(q, { limit = 12, engines } = {}) {
  const use = ENGINES.filter((e) => !engines || engines.includes(e.name));
  const t0 = Date.now();
  const jobs = use.map(async (e) => {
    const t1 = Date.now();
    try {
      let r = await fetchUrl(e.url(q), { timeoutMs: 11000 });
      let results = [];
      if (r.ok) {
        results = e.parse(r.body.toString('utf8')).filter((x) => !BAD_HOSTS.test(x.url));
        // 200 pero sin resultados y sin marcas de «no encontró nada» legítimas
        // → probablemente página de bloqueo/consentimiento: reintenta con curl
        if (results.length === 0 && (e.name === 'bing' || e.name === 'google')) {
          const rc = await fetchUrl(e.url(q), { timeoutMs: 11000, mobileUa: false, noCookies: true, forceCurl: true });
          if (rc.ok) {
            const viaCurl = e.parse(rc.body.toString('utf8')).filter((x) => !BAD_HOSTS.test(x.url));
            if (viaCurl.length > results.length) { r = rc; results = viaCurl; }
          }
        }
      }
      const ms = Date.now() - t1;
      if (!r.ok) { db.recordConnector('search:' + e.name, { ok: false, ms, error: 'http_' + r.status }); return { engine: e.name, ok: false, ms, results: [] }; }
      db.recordConnector('search:' + e.name, { ok: results.length > 0, ms });
      return { engine: e.name, ok: true, ms, results };
    } catch (err) {
      db.recordConnector('search:' + e.name, { ok: false, ms: Date.now() - t1, error: 'sin_respuesta' });
      return { engine: e.name, ok: false, ms: Date.now() - t1, results: [] };
    }
  });
  const all = await Promise.all(jobs);
  const seen = new Set();
  const results = [];
  for (const e of all) for (const r of e.results) {
    let host = ''; try { host = new URL(r.url).hostname; } catch (_) { continue; }
    const key = host + (r.url.split('?')[0] || '');
    if (seen.has(key)) continue;
    seen.add(key);
    results.push({ ...r, host, engine: e.engine });
  }
  return {
    results: results.slice(0, limit),
    coverage: all.map((e) => ({ engine: e.engine, ok: e.ok, ms: e.ms, resultados: e.results.length })),
    total_ms: Date.now() - t0,
  };
}

/** búsqueda site:dominio (fuente sin buscador usable) */
async function searchSite(dominio, q, opts) {
  return search(`site:${dominio} ${q}`, opts);
}

module.exports = { search, searchSite, parseBing, parseGoogle, parseDdg, parseSearx, parseMojeek, BAD_HOSTS, ENGINES };
