#!/usr/bin/env node
/* ================================================================
   harvest.js — PRE-SIEMBRA el índice del PUENTE (ultra-index.json)
   ================================================================
   Las 9 webs del ecosistema bloquean la IP de Render, pero NO la IP de
   tu teléfono ni la de tu casa. Este script busca allí CIENTOS de
   títulos de golpe y graba sus URLs exactas /es/detail/{tipo}/{ID} en
   ultra-index.json. Con eso, el servidor responde ÉL SOLO (modo index,
   0 ms) para los animes más buscados, sin tocar ninguna web.

   CÓMO USARLO (elige UNA):
     A) En Termux (el mismo teléfono donde corre el servidor):
          node harvest.js --server http://localhost:8787
        → cada búsqueda se POSTea al servidor: su índice crece en vivo.

     B) En tu casa (PC con IP residencial), sin servidor corriendo:
          node harvest.js
        → escribe ultra-index.json aquí mismo; cópialo después junto a
          server.js antes de desplegar a Render.

   Requisitos: Node 18+ y una IP que pase el WAF (NO lo ejecutes en
   Render/VPS: verás 403 y no grabará nada).

   Opciones:
     --file F     lista de títulos (default: top-anime.json)
     --out F      índice de salida (default: ultra-index.json)
     --server URL además de grabar en el archivo, POSTea al servidor vivo
     --sites N    webs a probar por título (default 2, máx 9)
     --delay MS   pausa entre peticiones (default 1200)
     --limit N    tope de títulos a procesar (para probar)
     --flagship H host de la web bandera (solo para pruebas con un mock)
   ================================================================ */
"use strict";

const fs = require("fs");
const path = require("path");

/* ---------- argumentos ---------- */
const argv = process.argv.slice(2);
function argOf(name, def) {
  const i = argv.indexOf("--" + name);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : def;
}
const OPTS = {
  file: argOf("file", "top-anime.json"),
  out: argOf("out", "ultra-index.json"),
  server: argOf("server", ""),           // http://localhost:8787
  sites: Math.min(9, parseInt(argOf("sites", "2"), 10) || 2),
  delay: Math.max(300, parseInt(argOf("delay", "1200"), 10) || 1200),
  limit: parseInt(argOf("limit", "0"), 10) || 0,
  flagship: argOf("flagship", ""),        // p. ej. 127.0.0.1:8951 para tests
};

/* ---------- las 9 webs del ecosistema (orden de find.js) ---------- */
let SITE_ORDER = [
  { id: "sololatino", name: "SoloLatino", host: "latino.solo-latino.com" },
  { id: "playspelis", name: "PlaySpelis", host: "video.playspelis.com" },
  { id: "flixlat", name: "FlixLat", host: "flixlat.com" },
  { id: "cuevana4br", name: "Cuevana4BR", host: "es.cuevana4br.com" },
  { id: "dramasfree", name: "DramasFree", host: "www3.dramasfree.com" },
  { id: "flmsfree", name: "123FlmsFree", host: "ww1.123flmsfree.com" },
  { id: "moviesfree", name: "321MoviesFree", host: "ww20.321moviesfree.com" },
  { id: "pelicula", name: "123Pelicula", host: "ver.123pelicula.com" },
  { id: "peliculaplay", name: "PeliculaPlay", host: "peliculaplay.com" }
];
if (OPTS.flagship) {
  /* acepta "host" o "http://host:puerto" (mock de pruebas) */
  const orig = OPTS.flagship.includes("://")
    ? OPTS.flagship.replace(/\/+$/, "")
    : "https://" + OPTS.flagship;
  SITE_ORDER = [{ id: "mock", name: "Mock", host: orig }];
}

/* ---------- perfil móvil + cookie jar (como net.js) ---------- */
const MOBILE_UAS = [
  "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36",
  "Mozilla/5.0 (Linux; Android 13; SM-S901B) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/123.0.0.0 Mobile Safari/537.36",
  "Mozilla/5.0 (Linux; Android 14; SM-A546B; Samsung) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/24.0 Chrome/122.0.0.0 Mobile Safari/537.36"
];
let UA_IDX = 0;
const JAR = new Map(); // host → Map(nombre→valor)
function mobileHeaders(host) {
  const h = {
    "User-Agent": MOBILE_UAS[UA_IDX],
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
    "Accept-Language": "es-MX,es-419;q=0.9,es;q=0.8,en;q=0.4",
    "Upgrade-Insecure-Requests": "1",
    "Sec-Fetch-Dest": "document", "Sec-Fetch-Mode": "navigate",
    "Sec-Fetch-Site": "none", "Sec-Fetch-User": "?1",
    "X-Requested-With": "com.ultra.app"
  };
  if (host.startsWith("127.0.0.1") || host.startsWith("localhost")) return h; // el mock no necesita cookies
  const j = JAR.get(host);
  if (j && j.size) h["Cookie"] = [...j.entries()].map(([k, v]) => k + "=" + v).join("; ");
  return h;
}
async function fetchText(url, ms) {
  const host = new URL(url).host;
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms || 12000);
  try {
    const res = await fetch(url, { headers: mobileHeaders(host), redirect: "follow", signal: ctrl.signal });
    clearTimeout(t);
    try {
      for (const c of (res.headers.getSetCookie ? res.headers.getSetCookie() : [])) {
        const eq = c.indexOf("=");
        if (eq > 0) {
          if (!JAR.has(host)) JAR.set(host, new Map());
          JAR.get(host).set(c.slice(0, eq).trim(), c.slice(eq + 1).split(";")[0].trim());
        }
      }
    } catch (e) { }
    const html = await res.text();
    return { ok: res.ok, status: res.status, html, url: res.url || url };
  } catch (e) {
    clearTimeout(t);
    return { ok: false, status: 0, html: "", url, error: String(e.message || e) };
  }
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* ---------- normalización y puntuación (iguales que bridge.js) ---------- */
function norm(s) {
  return String(s || "").toLowerCase().normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ").trim();
}
function decodeSlug(id) {
  return String(id || "").replace(/^[^-]*-/, "").replace(/-+/g, " ").trim();
}
function scoreOf(query, title) {
  const qn = norm(query), tn = norm(title);
  if (!qn || !tn) return 0;
  if (tn === qn) return 100;
  if (tn.includes(qn) || qn.includes(tn)) return 85;
  const qw = new Set(qn.split(" ").filter(w => w.length > 2));
  const tw = new Set(tn.split(" ").filter(w => w.length > 2));
  if (!qw.size || !tw.size) return 0;
  let inter = 0; for (const w of qw) if (tw.has(w)) inter++;
  return Math.round(inter / Math.max(1, Math.min(qw.size, tw.size)) * 70);
}

/* ---------- parser del HTML de búsqueda (como bridge.parseSearchHtml) ---------- */
function parseSearchHtml(html, base) {
  const out = [];
  const seen = new Set();
  const aRe = /<a\b[^>]*href=["']([^"']*)["'][^>]*>([\s\S]{0,1200}?)<\/a>/gi;
  let m;
  while ((m = aRe.exec(html)) !== null) {
    let href = m[1];
    if (!href) continue;
    href = href.replace(/&amp;/g, "&");
    if (href.startsWith("/")) href = base + href;
    if (!/^https?:\/\//i.test(href)) continue;
    const idm = href.match(/\/es\/detail\/(drama|movie|anime)\/([^\/?#]+)/i);
    if (!idm) continue;
    const id = idm[2].split("?")[0];
    if (seen.has(id)) continue;
    seen.add(id);
    const inner = m[2] || "";
    let title = inner.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    if (!title || title.length < 2) title = decodeSlug(id);
    const img = inner.match(/<img\b[^>]*\bsrc=["']([^"']+)["']/i);
    let poster = "";
    if (img) {
      poster = img[1].replace(/&amp;/g, "&");
      if (poster.startsWith("/")) poster = base + poster;
    }
    out.push({ title, kind: idm[1].toLowerCase(), id, poster });
  }
  return out;
}

/* ---------- índice: carga / graba (formato exacto de bridge.js) ---------- */
const IDX_FILE = path.resolve(OPTS.out);
let IDX = new Map();
function idxLoad() {
  try {
    const raw = JSON.parse(fs.readFileSync(IDX_FILE, "utf-8"));
    for (const e of (raw.entries || [])) IDX.set(e.key, e);
  } catch (e) { /* empieza vacío */ }
  return IDX;
}
let idxDirty = 0;
function idxSave(final) {
  if (!idxDirty && !final) return;
  const entries = [...IDX.values()].sort((a, b) => b.at - a.at).slice(0, 5000);
  try {
    fs.writeFileSync(IDX_FILE, JSON.stringify({ saved: new Date().toISOString(), total: entries.length, entries }, null, 1));
    idxDirty = 0;
  } catch (e) { console.error("  ! no pude escribir", IDX_FILE, e.message); }
}
function record(items, host) {
  let n = 0;
  for (const it of (items || [])) {
    if (!it || !it.id || !it.title) continue;
    const key = norm(it.title);
    if (!key) continue;
    if (!IDX.has(key)) {
      IDX.set(key, { key, title: it.title, id: String(it.id), kind: it.kind || "drama", poster: it.poster || "", host: host || "", at: Date.now() });
      n++;
    }
  }
  idxDirty += n;
  return n;
}

/* ---------- POST al servidor vivo (modo --server) ---------- */
async function postParseSearch(q, host, html) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 15000);
  try {
    const r = await fetch(OPTS.server.replace(/\/+$/, "") + "/v1/ultra/parse-search", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ q, host, html, ep: 1 }),
      signal: ctrl.signal
    });
    clearTimeout(t);
    if (!r.ok) return null;
    return await r.json();
  } catch (e) { clearTimeout(t); return null; }
}

/* ---------- variantes de búsqueda (como engine.js/find.js) ----------
   host puede ser un dominio o un origen completo (mock de pruebas) */
function searchVariants(host, q) {
  const enc = encodeURIComponent(q);
  return [
    `${host}/es/search?q=${enc}`,
    `${host}/?s=${enc}`,
    `${host}/es/search/${enc}`
  ];
}

/* ---------- bucle principal ---------- */
(async () => {
  console.log("── harvest.js · pre-siembra del índice PUENTE ──");
  let queries = [];
  try {
    const raw = JSON.parse(fs.readFileSync(path.resolve(OPTS.file), "utf-8"));
    queries = raw.queries || raw.titles || (Array.isArray(raw) ? raw : []);
  } catch (e) {
    console.error("No pude leer", OPTS.file, "— ejecuta con --file top-anime.json");
    process.exit(1);
  }
  if (OPTS.limit) queries = queries.slice(0, OPTS.limit);
  idxLoad();
  console.log(`títulos: ${queries.length} · webs por título: ${OPTS.sites} · pausa: ${OPTS.delay} ms`);
  console.log(`salida: ${IDX_FILE}${OPTS.server ? " + POST a " + OPTS.server : ""}`);
  console.log("IMPORTANTE: corre esto desde tu teléfono (Termux) o tu casa — NO desde Render.\n");

  let found = 0, tried = 0, blocked = 0;
  const t0 = Date.now();
  for (const q of queries) {
    tried++;
    const label = q.slice(0, 44);
    let got = false;
    for (const s of SITE_ORDER.slice(0, OPTS.sites)) {
      if (got) break;
      for (const vUrl of searchVariants(s.host, q)) {
        const r = await fetchText(vUrl, 12000);
        if (r.ok && r.html && r.html.length > 150) {
          if (/Attention Required|Just a moment|cf-browser-verification/i.test(r.html.slice(0, 3000))) { blocked++; break; }
          /* modo servidor: el servidor parsea y graba con SU lógica */
          if (OPTS.server) {
            const p = await postParseSearch(q, s.host, r.html);
            if (p && p.ok && p.items && p.items.length) {
              const n = record(p.items.slice(0, 6), s.host); // también en local: doble copia
              found += n;
              console.log(`  ✓ ${label} → ${p.items.length} fichas (grabadas ${n}) · ${s.name}`);
              got = true;
            }
          } else {
            const items = parseSearchHtml(r.html, `https://${s.host}`)
              .map(it => ({ ...it, score: Math.max(scoreOf(q, it.title), scoreOf(q, decodeSlug(it.id))) }))
              .filter(it => it.score >= 65)
              .sort((a, b) => b.score - a.score)
              .slice(0, 6);
            if (items.length) {
              const n = record(items, s.host);
              /* alias: si la query y el título difieren, graba también la
                 clave de la query (buscaste «attack on titan» y la ficha se
                 llama «Shingeki no Kyojin»: las dos claves llevan al ID) */
              for (const it of items) {
                if (it.score >= 85) {
                  const kq = norm(q);
                  if (kq && !IDX.has(kq) && !kq.includes(norm(it.title)) && !norm(it.title).includes(kq)) {
                    IDX.set(kq, { key: kq, title: it.title, id: String(it.id), kind: it.kind, poster: it.poster || "", host: s.host, at: Date.now() });
                    idxDirty++;
                  }
                }
              }
              found += n;
              console.log(`  ✓ ${label} → ${items.length} ficha(s) (grabadas ${n}) · ${s.name}`);
              got = true;
            }
          }
          if (got) break;
        }
        await sleep(OPTS.delay);
      }
      if (got) break;
    }
    if (!got && tried % 25 === 0) console.log(`  … ${tried}/${queries.length} procesados · ${found} grabadas`);
    if (idxDirty >= 8) { idxSave(); }
    await sleep(OPTS.delay);
    if (blocked >= 8) {
      console.log("\n  ! Demasiados bloqueos del WAF: esta IP no pasa. Corre el script desde tu teléfono (Termux) o tu casa.");
      break;
    }
  }
  idxSave(true);
  const mins = ((Date.now() - t0) / 60000).toFixed(1);
  console.log(`\n── RESULTADO ──`);
  console.log(`títulos procesados: ${tried}/${queries.length} · entradas nuevas: ${found} · índice total: ${IDX.size}`);
  console.log(`tiempo: ${mins} min · guardado en ${IDX_FILE}`);
  if (OPTS.server) console.log("el servidor vivo también grabó cada ficha en su propio índice");
  console.log("Siguiente paso: copia ultra-index.json junto a server.js (si no usaste --server) y despliega.");
})();
