/* ================================================================
   UltraPlugin · find.js — busca un título y entrega URLs ABRIBLES
   ================================================================
   El problema: las 9 webs del ecosistema bloquean por WAF a las IPs
   de datacenter (Render), así que el servidor NO siempre puede abrir
   las webs… pero la APP del usuario (IP de móvil/casa) SÍ puede.

   Este módulo implementa el flujo realista en dos modos:

     · mode:"direct"      — el servidor alcanzó la web (IP residencial /
       móvil / Termux en el mismo teléfono) y devuelve fichas + IDs
       listos para /v1/ultra/resolve.

     · mode:"app-webview" — el servidor está bloqueado (Render): le
       entrega a la app las URLs de BÚSQUEDA INTERNA de las 9 webs
       (https://{host}/es/search?q=…) en orden de prioridad (SoloLatino
       primero). La app las abre en SU WebView con su IP, el sitio
       muestra los resultados, y del enlace que el usuario toque sale
       el ID universal (…/es/detail/drama/ID) para /v1/ultra/detail y
       /v1/ultra/resolve.

     · mode:"serp"        — respaldo: busca en buscadores públicos
       renderizados con el navegador real (Bing/DDG/Brave) y extrae
       URLs /es/detail/ del ecosistema si algún motor las indexa.

   Cualquiera de los tres modos SIEMPRE responde con algo utilizable:
   incluso con el servidor bloqueado, la app recibe las URLs para
   abrirlas con su propia IP — nunca "imposible".
   ================================================================ */
"use strict";

const net = require("./net");
const browser = require("./browser");

/* dominios del ecosistema en orden de prioridad (bandera primero) */
const SITE_ORDER = [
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

/* variantes de búsqueda interna del ecosistema (la 1ª es la del motor común) */
const SEARCH_VARIANTS = ["/es/search?q={q}", "/es/search/{q}", "/?s={q}"];

/* ---------- URLs de búsqueda para la WebView de la app ---------- */
function searchUrls(q) {
  const enc = encodeURIComponent(q);
  const out = [];
  for (const s of SITE_ORDER) {
    out.push({
      site: s.id, name: s.name, host: s.host,
      url: `https://${s.host}/es/search?q=${enc}`,
      alternates: [`https://${s.host}/?s=${enc}`],
      abrirEn: "WebView de la app (tu IP móvil pasa el WAF)"
    });
  }
  return out;
}

/* ---------- extracción de fichas del ecosistema desde un SERP ---------- */
function extractEcoUrls(html) {
  const out = new Set();
  const pat = /https?:\/\/[a-z0-9.-]+\.[a-z]{2,}\/es\/detail\/(drama|movie|anime)\/[A-Za-z0-9_-]+/gi;
  let m;
  while ((m = pat.exec(html)) !== null) out.add(m[0]);
  /* redirects de SERP: uddg=…, /url?q=…, y el u=a1<base64> de Bing */
  const wrap = /(?:uddg=|\/url\?q=|url\?q=)(https?[^&"'\s<>]+)/gi;
  const found = [];
  while ((m = wrap.exec(html)) !== null) {
    try { found.push(decodeURIComponent(m[1])); } catch (e) { }
  }
  const b64 = /&u=a1([A-Za-z0-9_-]{20,})/gi;
  while ((m = b64.exec(html)) !== null) {
    try {
      const d = Buffer.from(m[1], "base64url").toString("utf-8");
      if (/^https?:\/\//.test(d)) found.push(d);
    } catch (e) { }
  }
  for (const u of found) {
    const mm = u.match(/https?:\/\/[a-z0-9.-]+\.[a-z]{2,}\/es\/detail\/(drama|movie|anime)\/[A-Za-z0-9_-]+/i);
    if (mm) out.add(mm[0]);
  }
  return [...out].map(u => {
    const km = u.match(/\/es\/detail\/(drama|movie|anime)\/([A-Za-z0-9_-]+)/i);
    return { kind: km[1].toLowerCase(), id: km[2], url: u.split("?")[0] };
  });
}

/* ---------- búsqueda por SERP renderizado (respaldo) ---------- */
async function serpFind(q, opts) {
  const enc = encodeURIComponent(q);
  const engines = [
    "https://www.bing.com/search?q=" + enc,
    "https://html.duckduckgo.com/html/?q=" + enc,
    "https://search.brave.com/search?q=" + enc
  ];
  const items = [];
  for (const u of engines) {
    if (Date.now() > (opts.deadline || 0)) break;
    const r = await browser.get(u, { ms: 25000, challengeMs: 10000 });
    if (!r.ok) continue;
    const got = extractEcoUrls(r.html);
    items.push(...got.filter(g => !items.some(x => x.id === g.id)));
    if (items.length >= (opts.limit || 12)) break;
  }
  return items;
}

/* ---------- operación principal ---------- */
async function find(q, opts) {
  opts = opts || {};
  q = String(q || "").trim();
  if (!q) return { ok: false, error: "falta ?q= (ej. /v1/ultra/find?q=rent a girlfriend)" };
  const deadline = Date.now() + (opts.deadlineMs || 35000);
  const engine = opts.engine; // inyectado por index.js (site.search del Ultra)

  /* 1) búsqueda DIRECTA en las webs (funciona con IP residencial/móvil) */
  let direct = [];
  let blocked = false;
  if (typeof engine === "function") {
    try {
      direct = await engine(q, { deadlineMs: Math.min(22000, opts.deadlineMs || 22000) });
    } catch (e) { direct = []; }
  }
  blocked = direct.length === 0 && browser.status().bloqueosRecientes.length > 0;

  if (direct.length) {
    return {
      ok: true, q, mode: "direct",
      total: direct.length,
      items: direct.slice(0, opts.limit || 18),
      hint: "IDs universales listos para /v1/ultra/detail?id=… y /v1/ultra/resolve?id=…&ep=1"
    };
  }

  /* 2) respaldo SERP con el navegador real */
  let serp = [];
  if (Date.now() < deadline) {
    try { serp = await serpFind(q, { deadline: deadline - 2000, limit: opts.limit || 12 }); }
    catch (e) { serp = []; }
  }
  if (serp.length) {
    return {
      ok: true, q, mode: "serp",
      total: serp.length,
      items: serp.slice(0, opts.limit || 12),
      hint: "URLs encontradas vía buscadores; del ID (…/es/detail/drama/ID) sale el vídeo con /v1/ultra/resolve?id=…&ep=1"
    };
  }

  /* 3) NUNCA "imposible": URLs de búsqueda para la WebView de la app.
     El WAF bloquea la IP del SERVIDOR, no la del MÓVIL del usuario. */
  return {
    ok: true, q, mode: "app-webview",
    total: SITE_ORDER.length,
    items: searchUrls(q),
    blocked: blocked || undefined,
    nota: "el servidor no puede abrir las webs desde su IP (WAF de Cloudflare), pero TU app sí: abre cualquiera de estas URLs de búsqueda en su WebView y del enlace que toques sale el ID universal",
    flujo: [
      "1. la app abre items[0].url (SoloLatino) en su WebView — tu IP móvil pasa el WAF",
      "2. toca el anime en los resultados; la URL que abre es …/es/detail/{drama|movie}/{ID}",
      "3. copia esa URL al servidor: /v1/ultra/detail?id=<ID> (si el servidor puede alcanzar la web) o déjala en la WebView para verla ahí mismo",
      "4. con el servidor alcanzable (Termux en el mismo teléfono comparte tu IP): /v1/ultra/resolve?id=<ID>&ep=1 entrega el vídeo reproducible"
    ]
  };
}

module.exports = { find, searchUrls, extractEcoUrls, serpFind, SITE_ORDER };
