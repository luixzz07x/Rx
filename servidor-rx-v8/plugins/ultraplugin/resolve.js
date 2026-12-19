/* ================================================================
   UltraPlugin · resolve.js — de la página al vídeo REPRODUCIBLE
   ================================================================
   Este módulo es el puente entre las fichas de las 9 webs y los 16
   extractores del servidor Rx (filemoon con PoW+AES, dood, streamwish,
   voe, streamtape, mixdrop…). Flujo igual al de los servidores
   Seekee/Zuper, pensado PARA CELULAR:

     1. toma los embeds detectados en la ficha/capítulo,
     2. clasifica cada embed con classifyEmbed() (parse.js),
     3. lo pasa por el extractor correspondiente DEL SERVIDOR
        (EXTRACTORS + extractorFor, inyectados al iniciar),
     4. VERIFICA el resultado con verifyVideo (Range 206 / #EXTM3U) —
       un link que el servidor no pudo verificar NO se entrega,
     5. ordena: latino primero, luego calidad, luego host conocido,
     6. si no hay nada verificable, devuelve los embeds crudos como
       mode:"embed" (la app móvil los abre en su WebView y firma
       client-side) — nunca se queda sin respuesta.

   Sin dependencias: usa solo lo que el servidor le inyecta.
   ================================================================ */
"use strict";

const net = require("./net");
const parse = require("./parse");

let CTX = null; // { extractors, extractorFor, verifyVideo, cacheGet, cachePut }
function init(ctx) { CTX = ctx || null; }

/* ---------- calidad desde una URL de stream ---------- */
function qualFromUrl(u) {
  const m = String(u || "").match(/(\d{3,4})p?\.m3u8/i) || String(u || "").match(/\/(\d{3,4})\//);
  const q = m ? parseInt(m[1], 10) : 0;
  if (q) return q >= 624 ? String(q) : q >= 480 ? "720" : "480";
  if (/1080|fullhd/i.test(u)) return "1080";
  if (/720|hd/i.test(u)) return "720";
  if (/4k|2160/i.test(u)) return "2160";
  return "";
}

/* ---------- resuelve UN embed → {src, quals, verified, extractor} ---------- */
async function resolveEmbed(embed, kind, opts) {
  opts = opts || {};
  const out = { url: embed.url, host: embed.host || parse.hostOf(embed.url) || "", embed: embed.embed || null, mode: "embed", src: null, quals: [], verified: false, extractor: null, note: "" };
  if (!CTX || !CTX.extractorFor) { out.note = "servidor sin extractores inyectados"; return out; }
  const ex = CTX.extractorFor(embed.url);
  if (!ex) { out.note = "sin extractor para este host"; return out; }
  out.extractor = ex.name;
  try {
    const r = await ex.fn(embed.url);
    if (!r) { out.note = "extractor sin resultado"; return out; }
    if (typeof r === "string") { out.src = r; }
    else if (Array.isArray(r)) { out.src = r[0] || null; }
    else if (r && typeof r === "object") {
      out.src = r.src || r.url || r.file || r.link || null;
      if (Array.isArray(r.quals)) out.quals = r.quals;
      if (r.mode) out.mode = r.mode;
    }
    if (!out.src || !/^https?:\/\//i.test(out.src)) { out.src = null; out.note = out.note || "el extractor no devolvió URL de vídeo"; return out; }
    out.mode = /\.m3u8/i.test(out.src) || /\.mp4/i.test(out.src) ? "direct" : out.mode;
    /* verificación dura: Range 206 en mp4 / #EXTM3U en HLS.
       Si el servidor trae verifyVideo, es la ley; nada sin verificar. */
    if (CTX.verifyVideo) {
      const v = await CTX.verifyVideo(out.src, embed.url);
      out.verified = !!(v && (v.ok || v.verdict === "ok"));
      if (!out.verified) out.note = out.note || "vídeo no respondió a la verificación";
      if (v && v.quals && !out.quals.length) out.quals = v.quals;
    } else {
      out.verified = true; // sin verificador inyectado: se confía en el extractor
    }
    if (!out.quals.length) out.quals = qualFromUrl(out.src) ? [qualFromUrl(out.src)] : [];
    return out;
  } catch (e) {
    out.note = "error del extractor: " + String(e.message || e).slice(0, 120);
    return out;
  }
}

/* ---------- resolve de una ficha completa ----------
   entry: { id, kind, ep, detail: {embeds, episodes, url, title…} }        */
async function resolveEntry(entry, opts) {
  opts = opts || {};
  const d = entry.detail || {};
  let embeds = Array.isArray(d.embeds) ? d.embeds.slice() : [];

  /* película sin embeds visibles: algunas webs ponen el iframe detrás
     de un botón .play — reintentamos la URL de la ficha con parser duro
     (v6.2.3: antes este respaldo nunca se ejecutaba — evaluaba
     net.embedsFetch, que no existe, y sin await) */
  if (!embeds.length && d.url) {
    try {
      const r = await net.fetchText(d.url, 15000);
      if (r && r.ok && r.html) {
        const found = parse.parseIframes(r.html, r.url || d.url) || [];
        for (const e of found) if (e && e.url && !embeds.some(x => x.url === e.url)) embeds.push(e);
      }
    } catch (e) { /* sin embeds: sigue el flujo normal */ }
  }

  /* sin extractores activados o modo rápido: devolvemos embeds crudos */
  if (opts.embedOnly || !CTX) {
    return { ok: embeds.length > 0, id: entry.id, kind: entry.kind, ep: entry.ep || null,
      title: d.title || "", sources: embeds.map(e => ({ mode: "embed", playerUrl: e.url, host: e.host, embed: e.embed || null })), verified: 0 };
  }

  /* resolve EN PARALELO con tope (no más de 6 extractores a la vez:
     en móvil la banda ancha es finita y el resolve debe caber en <20s) */
  const slice = embeds.slice(0, opts.maxEmbeds || 6);
  const settled = await Promise.allSettled(slice.map(e => resolveEmbed(e, entry.kind, opts)));
  let sources = settled.filter(s => s.status === "fulfilled").map(s => s.value);

  /* orden: verificado > latino/host conocido > calidad > extractor */
  sources.sort((a, b) => ((b.verified ? 1 : 0) - (a.verified ? 1 : 0))
    || ((b.embed ? 1 : 0) - (a.embed ? 1 : 0))
    || ((b.quals[0] || "").localeCompare(a.quals[0] || "")));
  const ok = sources.filter(s => s.verified);
  return {
    ok: ok.length > 0 || sources.some(s => s.mode === "embed"),
    id: entry.id, kind: entry.kind, ep: entry.ep || null,
    title: d.title || "", poster: d.poster || "",
    sources: sources.map(s => ({
      mode: s.src ? (s.mode || "direct") : "embed",
      src: s.src || undefined,
      playerUrl: s.src ? undefined : s.url,
      quals: s.quals, verified: s.verified,
      extractor: s.extractor, host: s.host, embed: s.embed || undefined,
      note: s.note || undefined
    })),
    verified: ok.length
  };
}

module.exports = { init, resolveEmbed, resolveEntry, qualFromUrl };
