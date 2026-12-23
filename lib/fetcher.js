/**
 * lib/fetcher.js — fetcher del servidor v3.0 (con dependencias reales).
 *
 * Undici (HTTP/1.1 keep-alive) con:
 *   - cookie jar propio (sesiones de webs de streaming que exigen cookie)
 *   - redirect con re-escritura de Referer
 *   - timeout por fase, backoff por host en 429/503 (respeta Retry-After)
 *   - decode automático de charset (iconv-lite): muchas webs latinas están
 *     en windows-1252/latin1 y los acentos salían rotos
 *   - fallback a curl (child_process) cuando el TLS fingerprint de Node recibe
 *     403 de Cloudflare (verificado 2026-12-21: curl con UA de escritorio pasa)
 */
const { request, Agent } = require('undici');
const iconv = require('iconv-lite');
const { execFile } = require('child_process');
const db = require('./db');

const UA_BROWSER = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const UA_MOBILE = 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.6261.64 Mobile Safari/537.36';

// agente undici con keep-alive: menos handshakes en las rachas de extracción
const agent = new Agent({
  connections: 128,          // v7.1: 28 semillas en paralelo + embeds; el
  pipelining: 1,              // default (=null, sin límite real pero con colas
  connect: { timeout: 8000 }, // por socket) encolaba los sitios vivos detrás
  headersTimeout: 12000,      // de los 24 muertos que agotaban la conexión
  bodyTimeout: 25000,
  keepAliveTimeout: 15000,
  keepAliveMaxTimeout: 60000,
});

// ---------------- cookie jar ----------------
class CookieJar {
  constructor() { this.hosts = new Map(); } // host -> Map(name -> {value, expires})

  setCookieRaw(host, setCookieHeaders) {
    if (!setCookieHeaders) return;
    const list = Array.isArray(setCookieHeaders) ? setCookieHeaders : [setCookieHeaders];
    let jarFor = this.hosts.get(host);
    if (!jarFor) { jarFor = new Map(); this.hosts.set(host, jarFor); }
    for (const raw of list) {
      const [pair] = String(raw).split(';');
      const eq = pair.indexOf('=');
      if (eq < 1) continue;
      const name = pair.slice(0, eq).trim();
      const value = pair.slice(eq + 1).trim();
      const expiresM = String(raw).match(/expires=([^;]+)/i);
      let expires = 0;
      if (expiresM) { const t = Date.parse(expiresM[1]); if (!Number.isNaN(t)) expires = t; }
      jarFor.set(name, { value, expires });
    }
  }

  headerFor(host) {
    const jarFor = this.hosts.get(host);
    if (!jarFor) return null;
    const now = Date.now();
    const parts = [];
    for (const [name, c] of jarFor) {
      if (c.expires && c.expires < now) { jarFor.delete(name); continue; }
      parts.push(name + '=' + c.value);
    }
    return parts.length ? parts.join('; ') : null;
  }
}
const jar = new CookieJar();

// ---------------- backoff de hosts con 429/503 ----------------
const hostBackoff = new Map(); // host -> hasta timestamp
function isBackedOff(host) { const t = hostBackoff.get(host); return t && t > Date.now(); }
function backoff(host, ms) { hostBackoff.set(host, Date.now() + ms); }

// ---------------- fetch principal ----------------

/**
 * fetchUrl — GET/POST con undici + cookies + charset + fallback curl.
 * Devuelve { ok, status, size, body(Buffer), text, finalUrl, ms, error, via }.
 * v7: forceCurl=true arranca con curl directo (Bing/Google sirven página de
 * consentimiento vacía al fingerprint TLS de Node aunque respondan 200).
 */
async function fetchUrl(url, { headers = {}, timeoutMs = 15000, maxRedirects = 5, method = 'GET', body = null, mobileUa = false, noCookies = false, rawStream = false, forceCurl = false } = {}) {
  const t0 = Date.now();
  let current = String(url);
  let referer = headers.Referer || headers.referer || null;

  if (forceCurl) {
    const h0 = {
      'User-Agent': mobileUa ? UA_MOBILE : UA_BROWSER,
      'Accept-Language': 'es-ES,es;q=0.9,en;q=0.6',
      ...(referer ? { Referer: referer } : {}),
      ...headers,
    };
    const rc = await curlFetch(current, { headers: h0, timeoutMs: timeoutMs + 2000 });
    if (rc.ok) return rc;
    // si curl falla de red, prueba undici igual (mejor algo que nada)
  }

  for (let hop = 0; hop <= maxRedirects; hop++) {
    let u;
    try { u = new URL(current); } catch (_) { return { ok: false, error: 'url_invalida', ms: Date.now() - t0 }; }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return { ok: false, error: 'protocolo_no_http', ms: Date.now() - t0 };
    const host = u.hostname;
    if (isBackedOff(host)) return { ok: false, error: 'host_en_backoff', status: 429, ms: Date.now() - t0, retryable: true };

    const h = {
      'User-Agent': mobileUa ? UA_MOBILE : UA_BROWSER,
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,*/*;q=0.8',
      'Accept-Language': 'es-ES,es;q=0.9,en;q=0.6',
      'Sec-Fetch-Dest': 'document', 'Sec-Fetch-Mode': 'navigate', 'Sec-Fetch-Site': 'none',
      ...(referer ? { Referer: referer } : {}),
      ...headers,
    };
    if (!noCookies) {
      const cookie = jar.headerFor(host);
      if (cookie) h.Cookie = cookie;
    }

    try {
      const res = await request(current, { method, headers: h, body, dispatcher: agent, maxRedirections: 0 });
      if (!noCookies) jar.setCookieRaw(host, res.headers['set-cookie']);

      // redirect manual: el nuevo Referer es la URL actual
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        const next = new URL(res.headers.location, current).href;
        referer = current;
        await res.body.dump().catch(() => { });
        current = next;
        continue;
      }

      // rawStream: para el proxy de vídeo — el cuerpo sin consumir (pipe real)
      if (rawStream) {
        return { ok: res.statusCode >= 200 && res.statusCode < 400, status: res.statusCode, rawStream: res.body, headers: res.headers, finalUrl: current, ms: Date.now() - t0, contentType: String(res.headers['content-type'] || '') };
      }

      const buf = Buffer.from(await res.body.arrayBuffer());
      const out = finish(res, buf, current, t0);
      // v6.0: 403/401/429/503 con undici (bloqueo de TLS fingerprint de Cloudflare)
      // → reintentar con curl ANTES de rendirse: verificado que curl pasa donde
      // undici recibe 403 (mismo IP, distinto fingerprint TLS).
      if (!out.ok && [403, 401, 429, 503].includes(out.status)) {
        const r = await curlFetch(current, { headers: h, timeoutMs: timeoutMs + 3000 });
        if (r.ok) return r;
      }
      return out;
    } catch (err) {
      const code = String(err && (err.code || (err.cause && err.cause.code)) || err.message || err).slice(0, 60);
      // TLS/bloqueo de Cloudflare → fallback a curl (verificado: curl pasa)
      if (/(403|ERR_TLS|UND_ERR|ECONNRESET|EPROTO|certificate)/i.test(code)) {
        const r = await curlFetch(current, { headers: h, timeoutMs });
        if (r.ok || r.status > 0) return r;
      }
      return { ok: false, error: code, status: 0, ms: Date.now() - t0 };
    }
  }
  return { ok: false, error: 'demasiados_redirects', ms: Date.now() - t0 };
}

function finish(res, buf, finalUrl, t0) {
  const status = res.statusCode;
  const ct = String(res.headers['content-type'] || '');
  let text = null;
  const csm = ct.match(/charset=([\w-]+)/i);
  if (csm && !/utf-?8/i.test(csm[1])) {
    try { text = iconv.decode(buf, csm[1]); } catch (_) { /* charset desconocido: utf8 abajo */ }
  }
  if (text === null) text = buf.toString('utf8');
  const ok = status >= 200 && status < 400 && buf.length > 0;
  if (status === 429 || status === 503) {
    const ra = parseInt(String(res.headers['retry-after'] || ''), 10);
    try { backoff(new URL(finalUrl).hostname, Math.min((ra || 5) * 1000, 60000)); } catch (_) { }
  }
  return { ok, status, size: buf.length, body: buf, text, finalUrl, ms: Date.now() - t0, contentType: ct };
}

// ---------------- fallback curl ----------------

function curlFetch(url, { headers = {}, timeoutMs = 15000 } = {}) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const args = ['-s', '-L', '--max-time', String(Math.max(3, Math.ceil(timeoutMs / 1000))), '--connect-timeout', '6',
      '--compressed',
      '-w', '\n__RXPRO_META__%{http_code} %{size_download} %{url_effective} %{content_type}'];
    for (const [k, v] of Object.entries(headers)) {
      // v6.0: Sec-Fetch-* dispara el bloqueo de Cloudflare contra curl (verificado);
      // curl con UA + Accept-Language pasa. Tampoco reenviamos headers de navegador.
      if (/^(sec-fetch|sec-ch-ua|origin)/i.test(k)) continue;
      args.push('-H', `${k}: ${v}`);
    }
    args.push(String(url));
    execFile('curl', args, { maxBuffer: 16 * 1024 * 1024, timeout: timeoutMs + 4000 }, (err, stdout) => {
      const ms = Date.now() - t0;
      const s = String(stdout || '');
      const i = s.lastIndexOf('\n__RXPRO_META__');
      if (err && i < 0) return resolve({ ok: false, error: String(err.code || err), status: 0, ms, via: 'curl' });
      let body = s, status = 200, finalUrl = url, contentType = '';
      if (i >= 0) {
        const meta = s.slice(i + '\n__RXPRO_META__'.length).trim().split(/\s+/);
        status = parseInt(meta[0], 10) || 0;
        finalUrl = meta[2] || url;
        contentType = meta[3] || '';
        body = s.slice(0, i);
      }
      const buf = Buffer.from(body, 'utf8');
      resolve({ ok: status >= 200 && status < 400 && buf.length > 0, status, size: buf.length, body: buf, text: body, finalUrl, ms, contentType, via: 'curl' });
    });
  });
}

// ---------------- POST/GET JSON ----------------

async function postJson(url, payload, { timeoutMs = 10000, headers = {} } = {}) {
  const body = JSON.stringify(payload);
  const r = await fetchUrl(url, { method: 'POST', body, headers: { 'Content-Type': 'application/json', ...headers }, timeoutMs });
  if (!r.ok) return { ok: false, status: r.status, error: r.error || ('http_' + r.status) };
  try { return { ok: true, status: r.status, json: JSON.parse(r.text) }; }
  catch (_) { return { ok: false, status: r.status, error: 'json_invalido' }; }
}

async function getJson(url, { timeoutMs = 10000, headers = {} } = {}) {
  const r = await fetchUrl(url, { headers, timeoutMs });
  if (!r.ok) return { ok: false, status: r.status, error: r.error || ('http_' + r.status) };
  try { return { ok: true, status: r.status, json: JSON.parse(r.text) }; }
  catch (_) { return { ok: false, status: r.status, error: 'json_invalido' }; }
}

/** limpia el cookie jar (tras un ciclo de extracción) */
function resetCookies() { jar.hosts.clear(); }

module.exports = { fetchUrl, postJson, getJson, curlFetch, resetCookies, UA_BROWSER, UA_MOBILE, agent };
