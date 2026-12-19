/* ================================================================
   UltraPlugin · net.js — capa de red MÓVIL del UltraPlugin
   ================================================================
   Todo el tráfico del UltraPlugin sale como si viniera de un CELULAR
   (UA Android/Chrome Mobile, headers de WebView, Accept-Language es-MX).
   Nada de modo PC: los servidores Seekee/Zuper firman sus peticiones
   con perfil móvil porque las webs latinas tratan mejor al tráfico de
   celular y los reproductores que entregan son los del app móvil.

   Incluye:
     · cookie-jar POR HOST (cf_clearance / PHPSESSID se conservan —
       sin esto cada petición es un visitante nuevo y el anti-bot rebota)
     · reintentos con espalda exponencial anti-403
     · detección de reto Cloudflare (403/503 + "Just a moment")
     · pool de variantes de UA móvil para rotar si un host nos marca
     · fetchText / fetchJson con caché y timeout estrictos

   El núcleo puede recibir los helpers del servidor Rx (httpGet ya con
   su jar) mediante init(ctx); si no, usa su propia implementación.
   ================================================================ */
"use strict";

/* ---------- perfil móvil (rotación) ---------- */
const MOBILE_UAS = [
  // Android Chrome — el perfil por defecto de la mayoría de apps latinas
  "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36",
  // Android WebView — así firman las apps tipo Seekee/Zuper (WebView nativo)
  "Mozilla/5.0 (Linux; Android 13; SM-S901B) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/123.0.0.0 Mobile Safari/537.36",
  // Samsung Internet — segundo perfil más común en LATAM
  "Mozilla/5.0 (Linux; Android 14; SM-A546B; Samsung) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/24.0 Chrome/122.0.0.0 Mobile Safari/537.36",
  // Android Chrome algo más viejo — para webs con detección de versión
  "Mozilla/5.0 (Linux; Android 12; Redmi Note 11) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36"
];
let UA_IDX = 0;
function nextMobileUA() {
  UA_IDX = (UA_IDX + 1) % MOBILE_UAS.length;
  return MOBILE_UAS[UA_IDX]; // v6.2.3: la rotación ahora es real (antes devolvía siempre el 1º)
}
function mobileUA(tryIdx) {
  if (tryIdx && tryIdx > 0) return MOBILE_UAS[Math.min(tryIdx, MOBILE_UAS.length - 1)];
  return MOBILE_UAS[UA_IDX];
}

/* ---------- cookie-jar por host (espejo del del servidor) ---------- */
const JAR = new Map(); // host → Map(nombre → valor)
function jarFor(host) {
  let j = JAR.get(host);
  if (!j) { j = new Map(); JAR.set(host, j); }
  return j;
}
function jarHeader(host) {
  const j = JAR.get(host);
  if (!j || !j.size) return null;
  return [...j.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
}
function jarStore(host, res) {
  const set = res && res.headers && res.headers.getSetCookie ? res.headers.getSetCookie() : [];
  if (!set || !set.length) return;
  const j = jarFor(host);
  for (const line of set) {
    const [pair] = String(line).split(";");
    const eq = pair.indexOf("=");
    if (eq > 0) j.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
  }
}

/* ---------- headers de app móvil ---------- */
function mobileHeaders(host, extra) {
  const h = {
    "User-Agent": mobileUA(),
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
    "Accept-Language": "es-MX,es-419;q=0.9,es;q=0.8,en;q=0.4",
    "Upgrade-Insecure-Requests": "1",
    "Sec-Fetch-Dest": "document",
    "Sec-Fetch-Mode": "navigate",
    "Sec-Fetch-Site": "none",
    "Sec-Fetch-User": "?1",
    "X-Requested-With": "com.ultra.app"   // firma WebView: muchas webs la exigen
  };
  const jar = jarHeader(host);
  if (jar) h["Cookie"] = jar;
  if (extra) Object.assign(h, extra);
  return h;
}

/* ---------- detección de bloqueo ---------- */
function looksBlocked(html, status) {
  if (status === 403 || status === 429 || status === 503) return true;
  if (!html) return false;
  const head = html.slice(0, 3000);
  return /Just a moment|Attention Required|cf-challenge|turnstile|cf_chl_|challenge-platform/i.test(head);
}

/* ---------- estado inyectable del servidor ---------- */
let CTX = null; // { httpGet, rawGet, cacheGet, cachePut, hostOf }
function init(ctx) { CTX = ctx || null; }

/* ---------- fetch texto con reintentos anti-403 ----------
   `extra._tries` ajusta los reintentos (sondeos rápidos: 1; jugador
   importante: 3). El resto de extra va como headers. */
const RETRIES = 3;
async function fetchText(url, ms, extra) {
  ms = ms || 15000;
  const maxTries = Math.max(1, Math.min(4, (extra && extra._tries) || RETRIES));
  const hdrExtra = Object.assign({}, extra); delete hdrExtra._tries;
  const host = CTX && CTX.hostOf ? CTX.hostOf(url) : hostOfLocal(url);
  let lastErr = null, lastHtml = null, lastStatus = 0;
  for (let i = 0; i <= maxTries; i++) {
    try {
      // si el servidor Rx nos inyectó su httpGet (jar compartido), úsalo
      if (CTX && typeof CTX.httpGet === "function") {
        const r = await CTX.httpGet(url, ms, Object.assign(mobileHeaders(host), hdrExtra || {}));
        const html = (r && (r.body || r.text)) || "";
        if (r && r.status) lastStatus = r.status;
        lastHtml = html;
        if (!looksBlocked(html, r && r.status)) return { ok: true, html, status: r && r.status, url };
        lastErr = new Error("bloqueo " + (r && r.status));
      } else {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), ms);
        const res = await fetch(url, { headers: mobileHeaders(host, hdrExtra || {}), redirect: "follow", signal: ctrl.signal });
        clearTimeout(t);
        jarStore(host, res);
        lastStatus = res.status;
        const html = await res.text();
        lastHtml = html;
        if (res.ok && !looksBlocked(html, res.status)) return { ok: true, html, status: res.status, url };
        lastErr = new Error("HTTP " + res.status);
      }
    } catch (e) { lastErr = e; }
    // espalda exponencial + rotación de UA móvil (1.2s, 2.4s, 4.8s)
    if (i < maxTries) await new Promise(r => setTimeout(r, 1200 * Math.pow(2, i)));
    // en el reintento 2+ cambiamos de perfil móvil y limpiamos la jar:
    // una cf_clearance vencida pesa más que ninguna cookie
    if (i >= 1) JAR.delete(host);
    nextMobileUA();
  }
  return { ok: false, html: lastHtml || "", status: lastStatus, error: lastErr ? String(lastErr.message || lastErr) : "sin respuesta" };
}

/* ---------- fetch JSON (APIs internas de las webs) ---------- */
async function fetchJson(url, ms, extra) {
  const r = await fetchText(url, ms, Object.assign({
    "Accept": "application/json,text/plain,*/*",
    "Sec-Fetch-Dest": "empty",
    "Sec-Fetch-Mode": "cors",
    "Sec-Fetch-Site": "same-origin"
  }, extra || {}));
  if (!r.ok) return { ok: false, error: r.error };
  const body = String(r.html || "").trim();
  // mucha gente sirve JSON con BOM o con <pre> delante; lo limpiamos
  const clean = body.replace(/^\uFEFF/, "").replace(/^<[^>]+>/, "").replace(/<\/[^>]+>$/, "").trim();
  try { return { ok: true, json: JSON.parse(clean) }; }
  catch (e) { return { ok: false, error: "JSON inválido", preview: clean.slice(0, 200) }; }
}

/* ---------- POST form (buscadores internos) ---------- */
async function postForm(url, params, ms) {
  const body = new URLSearchParams(params).toString();
  const host = CTX && CTX.hostOf ? CTX.hostOf(url) : hostOfLocal(url);
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms || 15000);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: mobileHeaders(host, { "Content-Type": "application/x-www-form-urlencoded" }),
      body, signal: ctrl.signal, redirect: "follow"
    });
    clearTimeout(t);
    jarStore(host, res);
    const html = await res.text();
    return { ok: res.ok && !looksBlocked(html, res.status), html, status: res.status };
  } catch (e) {
    clearTimeout(t);
    return { ok: false, html: "", error: String(e.message || e) };
  }
}

function hostOfLocal(u) { try { return new URL(u).hostname.replace(/^www\./, ""); } catch (e) { return ""; } }

module.exports = {
  init, fetchText, fetchJson, postForm,
  mobileHeaders, mobileUA, MOBILE_UAS,
  looksBlocked, jarFor, jarHeader, jarStore, hostOfLocal, jarSize: () => JAR.size
};
