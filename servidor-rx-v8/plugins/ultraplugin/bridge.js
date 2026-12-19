/* ================================================================
   UltraPlugin · bridge.js — PUENTE app⇄servidor (v6.2.2)
   ================================================================
   PROBLEMA REAL: las 9 webs del ecosistema bloquean por IP a los
   datacenter (Render). Ni fetch ni Chromium pasan (403 Cloudflare).
   Los buscadores no indexan /es/detail/, Wayback no tiene nada y los
   proxies CORS públicos también están bloqueados. LO ÚNICO que pasa
   el WAF es la IP del MÓVIL del usuario (que es justo lo que hace la
   app de Rx Pro cuando abre una página).

   SOLUCIÓN — 4 estrategias en orden, gestionadas aquí:

     1. ÍNDICE PROPIO   → ultra-index.json: cada título buscado una
        vez queda grabado (título → ID universal) y el servidor
        responde ÉL SOLO en milisegundos, sin tocar ninguna web.
        Crece solo: cada búsqueda directa y cada HTML que la app
        envía lo alimenta.

     2. DIRECTO         → la búsqueda interna de las 9 webs (solo
        funciona si el servidor corre con IP que pasa el WAF:
        Termux en el teléfono, casa, etc.).

     3. SERP            → buscadores renderizados (respaldo débil:
        casi nada del ecosistema está indexado).

     4. PUENTE          → NUNCA "imposible": el servidor le entrega
        a la app las URLs de búsqueda + un plan exacto; la app
        (con su IP móvil) abre UNA búsqueda, le da el HTML al
        servidor por POST /v1/ultra/parse-search y este devuelve
        las URLs completas /es/detail/{tipo}/{ID}/{ep} listas para
        abrir en la WebView. Además GRABA el resultado en el
        índice: la próxima vez el servidor responde solo (estrategia 1).

   El ID es UNIVERSAL en el ecosistema: encontrado en una web, se
   construye la misma ficha en las 9.
   ================================================================ */
"use strict";

const fs = require("fs");
const path = require("path");
const parse = require("./parse");
const findMod = require("./find");          // searchUrls, serpFind, SITE_ORDER, extractEcoUrls

const SITE_ORDER = findMod.SITE_ORDER;
const FLAGSHIP = SITE_ORDER[0].host;        // latino.solo-latino.com (la web bandera)

/* ---------- índice persistente ---------- */
const INDEX_FILE = path.join(process.cwd(), "ultra-index.json");
const INDEX_MAX = 5000;                     // tope de entradas (se jubilan las más viejas)
let IDX = null;                             // Map(normTitle → entrada)

function norm(s) {
  return String(s || "").toLowerCase().normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ").trim();
}

function idxLoad() {
  if (IDX) return IDX;
  IDX = new Map();
  try {
    const raw = JSON.parse(fs.readFileSync(INDEX_FILE, "utf-8"));
    for (const e of (raw.entries || [])) IDX.set(e.key, e);
  } catch (e) { /* sin índice todavía: empieza vacío */ }
  return IDX;
}

function idxSave() {
  try {
    const entries = [...IDX.values()].sort((a, b) => b.at - a.at).slice(0, INDEX_MAX);
    fs.writeFileSync(INDEX_FILE, JSON.stringify({ saved: new Date().toISOString(), total: entries.length, entries }, null, 1));
  } catch (e) { /* disco de solo lectura (Render): el índice vive en memoria */ }
}

/* graba items [{title, id, kind, poster?, host?}] en el índice */
function recordToIndex(items, sourceHost) {
  const idx = idxLoad();
  let n = 0;
  for (const it of (items || [])) {
    if (!it || !it.id || !it.title) continue;
    const key = norm(it.title);
    if (!key) continue;
    const prev = idx.get(key);
    // no sobreescribir una entrada fresca con lo mismo
    if (prev && prev.id === it.id && Date.now() - prev.at < 6 * 3600 * 1000) continue;
    idx.set(key, {
      key, title: it.title, id: String(it.id), kind: it.kind || "drama",
      poster: it.poster || prev && prev.poster || "",
      host: sourceHost || it.host || prev && prev.host || FLAGSHIP,
      at: Date.now()
    });
    n++;
  }
  if (n) idxSave();
  return n;
}

/* busca en el índice por título: exacto → contains → solape de palabras */
function lookupIndex(q, limit) {
  const idx = idxLoad();
  if (!idx.size) return [];
  const qn = norm(q);
  if (!qn) return [];
  const qw = new Set(qn.split(" ").filter(w => w.length > 2));
  const scored = [];
  for (const e of idx.values()) {
    const en = e.key;
    let score = 0;
    if (en === qn) score = 100;
    else if (en.includes(qn) || qn.includes(en)) score = 85;
    else {
      const ew = new Set(en.split(" ").filter(w => w.length > 2));
      if (qw.size && ew.size) {
        let inter = 0; for (const w of qw) if (ew.has(w)) inter++;
        const ratio = inter / Math.max(1, Math.min(qw.size, ew.size));
        if (ratio >= 0.65) score = Math.round(ratio * 70);
      }
    }
    if (score) scored.push({ e, score });
  }
  scored.sort((a, b) => b.score - a.score || b.e.at - a.e.at);
  return scored.slice(0, limit || 8).map(s => ({ ...s.e, score: s.score }));
}

function indexStats() {
  const idx = idxLoad();
  const entries = [...idx.values()].sort((a, b) => b.at - a.at);
  return {
    ok: true, total: entries.length, file: path.basename(INDEX_FILE),
    fresco: entries.filter(e => Date.now() - e.at < 3600 * 1000).length,
    ultimos: entries.slice(0, 30).map(e => ({ title: e.title, id: e.id, kind: e.kind, haceMin: Math.round((Date.now() - e.at) / 60000) }))
  };
}

/* ---------- constructor de URLs (el ID vale en las 9 webs) ---------- */
function buildUrls(id, kind, ep) {
  const k = kind === "movie" ? "movie" : (kind || "drama");
  const base = p => `https://${p}/es/detail/${k}/${id}`;
  const withEp = p => (k === "movie" || !ep) ? base(p) : base(p) + "/" + parseInt(ep, 10);
  const urls = {};
  for (const s of SITE_ORDER) urls[s.id] = withEp(s.host);
  return { flagship: withEp(FLAGSHIP), urls };
}

/* ---------- parser del HTML de búsqueda que manda la app ----------
   Acepta el HTML de CUALQUIER de las 9 webs: extrae los enlaces
   /es/detail/{drama|movie|anime}/{ID}, con título y póster, y los
   puntúa contra lo buscado. */
function parseSearchHtml(html, base, q) {
  const out = [];
  const seen = new Set();
  const aRe = /<a\b[^>]*href=["']([^"']*)["'][^>]*>([\s\S]{0,1200}?)<\/a>/gi;
  let m;
  while ((m = aRe.exec(html)) !== null) {
    const href = m[1] ? parse.absolutize(parse.unescapeHtml(m[1]), base || `https://${FLAGSHIP}`) : null;
    if (!href) continue;
    const idm = href.match(/\/es\/detail\/(drama|movie|anime)\/([^\/?#]+)/i);
    if (!idm) continue;
    const id = idm[2];
    if (seen.has(id)) continue;
    seen.add(id);
    const inner = m[2] || "";
    let title = parse.stripTags(inner).replace(/\s+/g, " ").trim();
    if (!title || title.length < 2) title = parse.decodeSlug(id);
    const img = inner.match(/<img\b[^>]*\bsrc=["']([^"']+)["']/i);
    let poster = img ? parse.absolutize(parse.unescapeHtml(img[1]), base || `https://${FLAGSHIP}`) : "";
    out.push({
      title, kind: idm[1].toLowerCase(), id,
      url: href.split("?")[0], poster
    });
  }
  /* también sirve el HTML de una SERP o de cualquier página: cae lo que no matchee */
  /* puntuación contra la query (si la hay) */
  if (q) {
    const qn = norm(q);
    const qw = new Set(qn.split(" ").filter(w => w.length > 2));
    for (const it of out) {
      const tn = norm(it.title);
      const sn = norm(parse.decodeSlug(it.id));
      let score = 0;
      for (const t of [tn, sn]) {
        if (t === qn) score = Math.max(score, 100);
        else if (t.includes(qn) || qn.includes(t)) score = Math.max(score, 85);
        else if (qw.size) {
          const tw = new Set(t.split(" ").filter(w => w.length > 2));
          if (tw.size) {
            let inter = 0; for (const w of qw) if (tw.has(w)) inter++;
            score = Math.max(score, Math.round(inter / Math.max(1, Math.min(qw.size, tw.size)) * 70));
          }
        }
      }
      it.score = score;
      it.match = score >= 65;
    }
    out.sort((a, b) => b.score - a.score);
  }
  return out;
}

/* ---------- endpoint: la app trae el HTML y el servidor responde URLs ---------- */
async function parseSearch(body) {
  const html = String(body.html || body.HTML || "");
  const q = String(body.q || "").trim();
  const host = String(body.host || "").trim().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  const ep = parseInt(body.ep, 10) || 0;
  if (!html || html.length < 40) return { ok: false, error: "falta el HTML de la página de búsqueda (body.html)" };
  if (/Attention Required|cf-browser-verification|Just a moment/i.test(html.slice(0, 3000))) {
    return { ok: false, error: "el HTML que envió la app es la página de bloqueo de Cloudflare, no los resultados: asegúrate de esperar a que la página cargue (2-4 s) antes de extraerla" };
  }
  const base = host ? `https://${host}` : `https://${FLAGSHIP}`;
  let items = parseSearchHtml(html, base, q || null);
  const total = items.length;
  if (q) items = items.filter(it => it.match).concat(items.filter(it => !it.match)); // match primero, sin perder nada
  items = items.slice(0, body.limit || 18);
  if (!total) {
    return { ok: false, error: "no encontré enlaces /es/detail/ en ese HTML (¿es la página correcta?)", host: host || FLAGSHIP };
  }
  /* enriquecer: URLs completas para las 9 webs + grabar en el índice */
  for (const it of items) {
    const b = buildUrls(it.id, it.kind, ep);
    it.url = b.flagship;
    it.urls = b.urls;
    it.abrirEn = "WebView de la app (tu IP móvil pasa el WAF)";
  }
  const recorded = recordToIndex(items, host || FLAGSHIP);
  return {
    ok: true, q: q || null, host: host || FLAGSHIP, total, recorded,
    items,
    hint: "items[0].url es la ficha del episodio " + (ep || 1) + " lista para abrir en la WebView; item.urls trae lo mismo en las 9 webs (el ID es universal)"
  };
}

/* ---------- el plan PUENTE para la app (cuando todo lo demás falla) ---------- */
function bridgePlan(q, ep) {
  const enc = encodeURIComponent(q);
  return {
    paso1: "abre searchUrls[0].url en la WebView OCULTA de la app y espera 3 s (tu IP móvil pasa el WAF)",
    paso2: "extrae el HTML (document.documentElement.outerHTML) y mándalo por POST a /v1/ultra/parse-search con {q, host, html, ep}",
    paso3: "la respuesta trae items[].url = https://…" + "/es/detail/{tipo}/{ID}/" + (ep || 1) + " completa: ábrela en la WebView y tu motor hace el resto",
    paso4: "el servidor grabó el título en su índice: la PRÓXIMA búsqueda responde él solo (modo index, 0 ms)",
    parseEndpoint: "POST /v1/ultra/parse-search  (body JSON: {q, host, html, ep})",
    extractHintJS: "(function(){return document.documentElement.outerHTML})()",
    searchUrls: findMod.searchUrls(q),
    snippetJS: [
      "// dentro de la WebView oculta tras cargar searchUrls[0].url:",
      "const html = document.documentElement.outerHTML;",
      "await fetch(SERVIDOR + '/v1/ultra/parse-search', {",
      "  method: 'POST', headers: {'content-type': 'application/json'},",
      "  body: JSON.stringify({ q: '" + q.replace(/'/g, "\\'") + "', host: location.hostname, html, ep: " + (ep || 1) + " })",
      "}).then(r => r.json());  // → items[0].url"
    ].join("\n")
  };
}

/* ---------- orquestador: ÍNDICE → DIRECTO → SERP → PUENTE ---------- */
async function findSmart(q, opts, directEngine) {
  opts = opts || {};
  const ep = parseInt(opts.ep, 10) || 0;
  const limit = opts.limit || 12;
  q = String(q || "").trim();
  if (!q) return { ok: false, error: "falta ?q=" };

  /* 1) ÍNDICE PROPIO — instantáneo, funciona incluso bloqueado */
  const idxHits = lookupIndex(q, limit);
  if (idxHits.length) {
    const items = idxHits.map(h => {
      const b = buildUrls(h.id, h.kind, ep);
      return {
        title: h.title, kind: h.kind, id: h.id, poster: h.poster || "",
        url: b.flagship, urls: b.urls, score: h.score, match: h.score >= 65,
        abrirEn: "WebView de la app (tu IP móvil pasa el WAF)"
      };
    });
    const best = items[0];
    if (best && best.match) {
      return {
        ok: true, q, mode: "index", ep: ep || null, total: items.length,
        items,
        nota: "responde del ÍNDICE propio del servidor (sin tocar las webs): títulos ya buscados por la app quedan grabados en ultra-index.json"
      };
    }
  }

  /* 2) DIRECTO — solo si la IP del servidor pasa el WAF (Termux/casa).
     v6.2.3 · FAIL-FAST: tope de 5 s (antes 20): desde una IP bloqueada
     este modo tarda demasiado y la app se quedaba sin el plan del puente. */
  let direct = [];
  if (typeof directEngine === "function") {
    try { direct = (await directEngine(q, { deadlineMs: 5000 })) || []; } catch (e) { direct = []; }
  }
  if (direct.length) {
    /* graba TODO en el índice: un servidor con buena IP construye el mapa para todos */
    recordToIndex(direct.map(d => ({ title: d.title, id: d.id, kind: d.kind, poster: d.poster, host: d.host })));
    const items = direct.slice(0, limit).map(d => {
      const b = buildUrls(d.id, d.kind, ep);
      return { title: d.title, kind: d.kind, id: d.id, poster: d.poster || "", url: b.flagship, urls: b.urls, match: true, abrirEn: "WebView de la app" };
    });
    return { ok: true, q, mode: "direct", ep: ep || null, total: items.length, items };
  }

  /* 3) SERP — buscadores (cobertura baja pero gratis) · v6.2.3: tope 4 s */
  try {
    const serp = await findMod.serpFind(q + " " + SITE_ORDER.map(s => s.host).join(" OR "), { deadline: Date.now() + 4000, limit });
    if (serp.length) {
      recordToIndex(serp);
      const items = serp.slice(0, limit).map(d => {
        const b = buildUrls(d.id, d.kind, ep);
        return { title: parse.decodeSlug(d.id), kind: d.kind, id: d.id, poster: "", url: b.flagship, urls: b.urls, match: true };
      });
      return { ok: true, q, mode: "serp", ep: ep || null, total: items.length, items };
    }
  } catch (e) { /* sigue el puente */ }

  /* 4) PUENTE — la app abre UNA búsqueda con su IP y el servidor hace el resto */
  const plan = bridgePlan(q, ep);
  return {
    ok: true, q, mode: "puente", ep: ep || null,
    total: SITE_ORDER.length,
    items: plan.searchUrls,
    plan,
    nota: "el servidor está bloqueado por el WAF (IP de datacenter) y este título aún no está en su índice: sigue el plan — la app abre UNA vez la búsqueda con su IP móvil, POSTea el HTML y el servidor le devuelve las URLs exactas (y las recuerda para siempre)"
  };
}

module.exports = { findSmart, parseSearch, parseSearchHtml, recordToIndex, lookupIndex, indexStats, buildUrls, bridgePlan, norm };
