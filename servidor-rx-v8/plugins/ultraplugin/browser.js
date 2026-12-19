/* ================================================================
   UltraPlugin · browser.js — navegador REAL (Chromium) en modo CELULAR
   ================================================================
   v6.2: cuando el WAF de Cloudflare rechaza al cliente HTTP plano
   (403 "Sorry, you have been blocked" / reto "Just a moment"), esta
   capa sube la apuesta y abre la página en un Chromium de verdad,
   emulando un celular completo:

     · viewport 412×915 (Pixel 7), deviceScaleFactor móvil, touch,
     · User-Agent del MISMO pool móvil que usa net.js — así la cookie
       cf_clearance que el navegador cosecha también le sirve al
       cliente HTTP plano (mismo UA + misma IP = mismo visitante),
     · locale es-MX y timezone America/Mexico_City (visitante latino),
     · header X-Requested-With de WebView, como las apps Seekee/Zuper,
     · navigator.webdriver ocultado (init script),
     · espera el reto de Cloudflare hasta que pasa solo (hasta 25 s).

   Cosecha de cookies: tras cada navegación guarda TODAS las cookies
   del host en la cookie-jar compartida de net.js — el siguiente
   fetchText plano entra ya con cf_clearance sin abrir el navegador.

   Coste controlado: si un host acaba de dar bloqueo duro de WAF
   (IP en lista) se marca 120 s y las siguientes llamadas fallan
   rápido en vez de navegar 9 veces al mismo muro.

   Requiere (opcional):  npm i playwright && npx playwright install chromium
   Sin el paquete, el resto del plugin sigue funcionando igual que v6.1.
   ================================================================ */
"use strict";

const fs = require("fs");
const path = require("path");
const net = require("./net");
const parse = require("./parse");

/* ---------- estado del navegador (singleton perezoso) ---------- */
const STATE = {
  browser: null, ctx: null, booted: false,
  lastError: "", pages: 0, lastUse: 0
};
/* bloqueos duros recientes por host: fail-fast en vez de navegar al muro */
const HARD_BLOCK = new Map(); // host → ts del último bloqueo WAF
const HARD_BLOCK_TTL = 120000;

function hardBlockedRecently(host) {
  const t = HARD_BLOCK.get(host);
  return t && Date.now() - t < HARD_BLOCK_TTL;
}
function markHardBlock(host) { HARD_BLOCK.set(host, Date.now()); }

/* ---------- detección del ejecutable de Chromium ---------- */
function findExecutable() {
  if (process.env.ULTRA_BROWSER_PATH && fs.existsSync(process.env.ULTRA_BROWSER_PATH))
    return process.env.ULTRA_BROWSER_PATH;
  const cands = [];
  const home = process.env.HOME || process.env.USERPROFILE || "";
  const pwDir = path.join(home, ".cache", "ms-playwright");
  try {
    if (fs.existsSync(pwDir)) {
      for (const d of fs.readdirSync(pwDir).sort().reverse()) {
        if (!/^chromium(-\d+)?$/.test(d)) continue; // sin headless_shell: el reto CF pide chromium completo
        for (const sub of ["chrome-linux64", "chrome-linux", "chrome-win", "chrome-osx"]) {
          const c = path.join(pwDir, d, sub, process.platform === "win32" ? "chrome.exe" : "chrome");
          if (fs.existsSync(c)) cands.push(c);
        }
      }
    }
  } catch (e) { }
  return cands[0] || null;
}

function loadPlaywright() {
  const tries = [
    "playwright", "playwright-core",
    "/home/z/.npm-global/lib/node_modules/playwright",          // instalación global (sandbox)
    "/home/z/.npm-global/lib/node_modules/playwright-core",
    path.join(process.cwd(), "node_modules", "playwright"),      // npm i playwright en el proyecto
    path.join(process.cwd(), "node_modules", "playwright-core")
  ];
  for (const m of tries) { try { return require(m); } catch (e) { } }
  return null;
}

/* ---------- arranque perezoso del Chromium móvil ---------- */
async function boot() {
  if (STATE.browser) return STATE;
  const pw = loadPlaywright();
  if (!pw) {
    STATE.lastError = "playwright no disponible: npm i playwright && npx playwright install chromium";
    return null;
  }
  const exe = findExecutable();
  const launch = {
    headless: true,
    args: [
      "--no-sandbox",
      "--disable-dev-shm-usage",
      "--disable-blink-features=AutomationControlled",
      "--lang=es-MX",
      "--disable-notifications"
    ]
  };
  if (exe) launch.executablePath = exe;
  STATE.browser = await pw.chromium.launch(launch);

  /* contexto MÓVIL: UA del pool de net.js → la cf_clearance cosechada
     también vale para el cliente HTTP plano (misma firma de visitante) */
  STATE.ctx = await STATE.browser.newContext({
    userAgent: net.mobileUA(),
    viewport: { width: 412, height: 915 },      // Pixel 7
    deviceScaleFactor: 2.625,
    isMobile: true,
    hasTouch: true,
    locale: "es-MX",
    timezoneId: "America/Mexico_City",
    extraHTTPHeaders: {
      "Accept-Language": "es-MX,es-419;q=0.9,es;q=0.8",
      "X-Requested-With": "com.ultra.app"        // firma WebView de las apps latinas
    }
  });
  await STATE.ctx.addInitScript(() => {
    Object.defineProperty(navigator, "webdriver", { get: () => undefined });
    Object.defineProperty(navigator, "languages", { get: () => ["es-MX", "es-419", "es"] });
  });
  STATE.booted = true;
  return STATE;
}

/* ---------- bloqueado AHORA (reto o WAF) ---------- */
function blockedNow(html, status) {
  if (status === 403 || status === 429 || status === 503) return true;
  return /Just a moment|Attention Required|Sorry, you have been blocked|cf-challenge|turnstile|challenge-platform/i.test(String(html || "").slice(0, 4000));
}

/* ---------- cosecha de cookies del navegador → jar de net.js ---------- */
async function harvestCookies(url) {
  const host = net.hostOfLocal(url);
  try {
    const cookies = await STATE.ctx.cookies(url);
    const jar = net.jarFor(host);
    for (const c of cookies) jar.set(c.name, c.value);
  } catch (e) { }
}

/* ---------- navegación con el navegador real ----------
   Devuelve { ok, html, status, url, via:"browser", error } */
async function get(url, opts) {
  opts = opts || {};
  const host = net.hostOfLocal(url);
  if (hardBlockedRecently(host)) {
    return { ok: false, html: "", status: 403, error: "WAF bloqueó esta IP hace poco (" + host + "): fail-fast del navegador", via: "browser" };
  }
  try {
    const st = await boot();
    if (!st) return { ok: false, html: "", status: 0, error: STATE.lastError, via: "browser" };
    const page = await st.ctx.newPage();
    try {
      const resp = await page.goto(url, {
        waitUntil: "domcontentloaded",
        timeout: opts.ms || 30000,
        referer: opts.referer || undefined
      });
      let status = resp ? resp.status() : 0;
      let html = await page.content();
      /* reto de Cloudflare: esperar a que el reto JS pase solo */
      if (blockedNow(html, status) && status !== 403) {  // 403 de WAF no pasa esperando
        const until = Date.now() + (opts.challengeMs || 25000);
        while (Date.now() < until) {
          await page.waitForTimeout(2500);
          html = await page.content();
          status = 0;
          if (!blockedNow(html, 0)) { status = 200; break; }
        }
      }
      await harvestCookies(url);
      STATE.pages++; STATE.lastUse = Date.now();
      if (blockedNow(html, status)) {
        if (status === 403 || /Sorry, you have been blocked/i.test(html.slice(0, 4000))) markHardBlock(host);
        return { ok: false, html: html.slice(0, 5000), status, error: "el navegador también fue bloqueado (HTTP " + status + ")", via: "browser" };
      }
      return { ok: true, html, status: status || 200, url: page.url(), via: "browser" };
    } finally {
      try { await page.close(); } catch (e) { }
    }
  } catch (e) {
    STATE.lastError = String(e && e.message || e);
    return { ok: false, html: "", status: 0, error: "navegador: " + STATE.lastError, via: "browser" };
  }
}

/* ---------- recolector de fichas de la portada / listados ----------
   Orden del DOM = orden de la web: lo primero es lo MÁS NUEVO.
   Acepta cualquier variante del patrón del ecosistema:
     /es/detail/{drama|movie|anime|serie}/{ID}-{slug}          */
function collectCards(html, base) {
  const out = [];
  const seen = new Set();
  const re = /<a\b([^>]*)href=["']([^"']+)["']([^>]*)>([\s\S]{0,400}?)<\/a>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    const href = parse.absolutize(parse.unescapeHtml(m[2]), base);
    if (!href) continue;
    const idm = href.match(/\/es\/detail\/(drama|movie|anime|serie)\/([^/?#]+)/i);
    if (!idm) continue;
    const id = idm[2];
    if (seen.has(id)) continue;
    seen.add(id);
    /* título: atributo title/alt de la tarjeta (el real), luego el texto
       del <a>, y como último recurso el slug del ID */
    const attrT = ((m[1].match(/title=["']([^"']+)["']/i) || m[3].match(/title=["']([^"']+)["']/i) || [])[1]
      || (m[4].match(/(?:^|\s)(?:title|alt)=["']([^"']+)["']/i) || [])[1] || "").trim();
    const inner = parse.stripTags(m[4]);
    const title = parse.unescapeHtml(attrT) || inner || parse.decodeSlug(id);
    const img = (m[4].match(/(?:data-)?src=["']([^"']+\.(?:jpg|jpeg|png|webp)[^"']*)["']/i) || [])[1] || "";
    out.push({
      kind: idm[1].toLowerCase(),
      id,
      url: href.split("?")[0],
      title: String(title).slice(0, 120),
      poster: img ? parse.absolutize(parse.unescapeHtml(img), base) : ""
    });
  }
  return out;
}

/* ---------- "anime nuevo": últimos agregados de una web ----------
   Prueba en orden los listados típicos del ecosistema y se queda con
   el primero que trae fichas. Con opts.baseUrl se puede apuntar a un
   servidor local (tests). */
const LATEST_PATHS = ["/es/animes", "/animes", "/es/latest", "/es/nuevos", "/es/agregados", "/es/ultimos", "/"];

async function latest(siteCfg, opts) {
  opts = opts || {};
  const base = opts.baseUrl || (siteCfg.base || ("https://" + siteCfg.host));
  for (const p of LATEST_PATHS) {
    const url = base + p;
    const r = await get(url, { ms: opts.ms || 30000 });
    if (!r.ok || !r.html) continue;
    const cards = collectCards(r.html, r.url || url);
    if (cards.length) {
      return { ok: true, path: p, items: cards, via: r.via, url: r.url || url };
    }
  }
  return { ok: false, items: [], error: "ningún listado de novedades devolvió fichas en " + (siteCfg.host), via: "browser" };
}

/* ---------- estado para /v1/ultra/health ---------- */
function status() {
  const exe = findExecutable();
  return {
    modo: "navegador real (Chromium) en emulación celular Pixel 7",
    playwright: !!loadPlaywright(),
    chromium: exe || null,
    activo: !!STATE.browser,
    paginasAbiertas: STATE.pages,
    ultimoUso: STATE.lastUse ? new Date(STATE.lastUse).toISOString() : null,
    bloqueosRecientes: [...HARD_BLOCK.entries()]
      .filter(([h, t]) => Date.now() - t < HARD_BLOCK_TTL)
      .map(([h]) => h),
    ultimoError: STATE.lastError || null
  };
}

async function close() {
  try { if (STATE.ctx) await STATE.ctx.close(); } catch (e) { }
  try { if (STATE.browser) await STATE.browser.close(); } catch (e) { }
  STATE.browser = null; STATE.ctx = null; STATE.booted = false;
}

module.exports = { get, latest, collectCards, status, close, boot, blockedNow, findExecutable, loadPlaywright };
