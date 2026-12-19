/* ================================================================
   UltraPlugin · parse.js — lectura de páginas de detalle
   ================================================================
   Las 9 webs del UltraPlugin comparten el MISMO motor (URL patrón
   /es/detail/{drama|movie}/{ID}-{slug}/N) pero cada una lo disfraza
   con su propio tema. En vez de un parser frágil por web, este módulo
   AUTO-DETECTA la estructura real de cada página probando, en orden:

     1. __NEXT_DATA__      (motores Next.js/Nuxt — lo más común)
     2. window.__INITIAL_STATE__ / __PRELOADED_STATE__ / __APOLLO_STATE__
     3. <script type="application/ld+json">  (ficha, póster, duración)
     4. atributos data-* de la lista de episodios (data-episode-id…)
     5. listas <a> / <li> con href de episodio/capítulo
     6. iframes de reproductores (embeds listos para el resolve)
     7. OpenGraph de respaldo (og:title, og:image, og:description)

   Todo tolerante: si una capa falla, la siguiente ataja. Igual que un
   plugin de Seekee/Zuper, la página es un dato, no un contrato.
   ================================================================ */
"use strict";

/* ---------- utilidades HTML (sin dependencias) ---------- */
function unescapeHtml(s) {
  return String(s || "")
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, "\"").replace(/&#0?39;/g, "'").replace(/&#x27;/g, "'")
    .replace(/&apos;/g, "'").replace(/&nbsp;/g, " ").replace(/&#(\d+);/g,
      (m, d) => { try { return String.fromCodePoint(parseInt(d, 10)); } catch (e) { return m; } });
}
function stripTags(s) {
  return unescapeHtml(String(s || "").replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
}
function absolutize(href, base) { try { return new URL(href, base).href; } catch (e) { return null; } }

function metaContent(html, prop) {
  const re = new RegExp("<meta[^>]+(?:property|name)=[\"']" + prop.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "[\"'][^>]*>", "i");
  const tag = (html.match(re) || [""])[0];
  const c = (tag.match(/content=["']([^"']*)["']/i) || [])[1];
  return c ? unescapeHtml(c) : "";
}
function titleTag(html) {
  const m = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  return m ? unescapeHtml(m[1]).trim() : "";
}

/* ---------- capa 1/2: estado JS embebido ---------- */
function scriptVars(html) {
  const out = [];
  const re = /(?:window\.|self\.)?(__(?:NEXT_DATA__|INITIAL_STATE__|PRELOADED_STATE__|APOLLO_STATE__|NUXT__|APP_STATE__))\s*=\s*([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html)) !== null) out.push({ name: m[1], raw: m[2] });
  return out;
}
function tryParseJsonTail(raw) {
  // el JSON puede cerrar antes del </script> (comentarios, var extra):
  // recortamos hasta el } / ] que balancea
  const s = raw.trim().replace(/;\s*$/, "");
  try { return JSON.parse(s); } catch (e) {}
  // balanceo manual desde el primer { o [
  const start = s.search(/[{[]/);
  if (start < 0) return null;
  let depth = 0, inStr = false, esc = false, end = -1;
  for (let i = start; i < s.length; i++) {
    const c = s[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === "\\") esc = true;
      else if (c === "\"") inStr = false;
      continue;
    }
    if (c === "\"") inStr = true;
    else if (c === "{" || c === "[") depth++;
    else if (c === "}" || c === "]") { depth--; if (depth === 0) { end = i + 1; break; } }
  }
  if (end < 0) return null;
  try { return JSON.parse(s.slice(start, end)); } catch (e) { return null; }
}
function parseEmbeddedState(html) {
  const states = [];
  for (const v of scriptVars(html)) {
    const j = tryParseJsonTail(v.raw);
    if (j) states.push({ name: v.name, data: j });
  }
  // data-page de Inertia.js / Livewire: <div data-page='{"props":…}'>
  const dp = html.match(/data-page=["']([\s\S]*?)["']>/i);
  if (dp) {
    try { states.push({ name: "data-page", data: JSON.parse(unescapeHtml(dp[1])) }); } catch (e) {}
  }
  return states;
}

/* ---------- capa 3: JSON-LD ---------- */
function parseJsonLd(html) {
  const out = [];
  const re = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    try {
      const j = JSON.parse(m[1].trim());
      if (Array.isArray(j)) out.push(...j); else out.push(j);
    } catch (e) {}
  }
  return out;
}

/* ---------- capa 4/5: episodios ---------- */
const EP_HREF_RE = /(?:episode|episodio|capitulo|cap\u00edtulo|chapter|ver\/|watch|ep[-_/]?\d+|temporada|season)/i;
function looksEpisodeHref(href) { return EP_HREF_RE.test(href || ""); }

function parseEpisodeNumber(s) {
  const m = String(s || "").match(/(?:episodio|episode|capitulo|chapter|cap|ep)[-\s_]*(\d{1,4})/i)
    || String(s || "").match(/\/(\d{1,4})\/?$/)
    || String(s || "").match(/(?:^|[-_/])(\d{1,4})(?:[-_/]?)(?:\.[a-z]+)?$/i);
  return m ? parseInt(m[1], 10) : null;
}

function parseEpisodes(html, base) {
  const out = [];
  const seen = new Set();
  // <a href="…"> con cara de episodio
  const aRe = /<a\b([^>]*)>([\s\S]{0,300}?)<\/a>/gi;
  let m;
  while ((m = aRe.exec(html)) !== null) {
    const attrs = m[1], inner = m[2];
    const hrefM = attrs.match(/href=["']([^"']+)["']/i);
    if (!hrefM) continue;
    const href = absolutize(unescapeHtml(hrefM[1]), base);
    if (!href || !looksEpisodeHref(href)) continue;
    const label = stripTags(inner) || stripTags(attrs);
    const n = parseEpisodeNumber(label) || parseEpisodeNumber(href);
    const key = href;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ n, label: label.slice(0, 120), url: href, kind: "link" });
  }
  return out;
}

/* ---------- capa 6: reproductores embebidos ---------- */
const KNOWN_EMBEDS = [
  ["filemoon", /filemoon|moonplayer|kerapoxy|moviesm4|1azayf9w|q1q5h2s8/i],
  ["dood", /dood\.[a-z]+|dsvacez|d000d|ds2play|doply|dooood/i],
  ["streamwish", /streamwish|wishfast|awish|swhift7|harida|kabexa| worldly/i],
  ["voe", /voe\.sx|voe-un|veoh|audacious|housecard|revisited|brookethoughi/i],
  ["mp4upload", /mp4upload/i],
  ["streamtape", /streamtape|strcloud|streamad|tapewithad/i],
  ["mixdrop", /mixdrop|mixdrp|mdbekjwqa|mixdrone/i],
  ["streamlare", /streamlare|slmax|sltube/i],
  ["vidhide", /vidhide|vid-loar|vidhiding|webleaker/i],
  ["uqload", /uqload/i],
  ["ok\.ru", /ok\.ru|odnoklassniki/i],
  ["fembed", /fembed|femax|diancinem|vcdnla|dutaver|feurl/i],
  ["vimeos", /vimeos|playerx|beautywired/i],
  ["nupload", /nupload/i],
  ["embed69", /embed69|segvidi|velo3d/i],
  ["lulu", /lulu\.|luluvdo|lulustream/i],
  ["megacloud", /megacloud|rapid-cloud/i],
  ["stape", /stape|beststreams/i]
];
function classifyEmbed(url) {
  for (const [name, re] of KNOWN_EMBEDS) if (re.test(url)) return name;
  return null;
}
function parseIframes(html, base) {
  const out = [];
  const re = /<iframe\b[^>]*>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    const tag = m[0];
    const src = (tag.match(/src=["']([^"']+)["']/i) || [])[1];
    if (!src || /^data:/i.test(src)) continue;
    const u = absolutize(unescapeHtml(src), base);
    if (!u || /^javascript:/i.test(u)) continue;
    out.push({
      url: u,
      host: hostOf(u),
      embed: classifyEmbed(u) || classifyEmbed(hostOf(u)),
      title: (tag.match(/(?:title|alt)=["']([^"']*)["']/i) || [])[1] || ""
    });
  }
  // data-src / data-litespeed-src (lazy-load móvil muy común en estas webs)
  const lazyRe = /data-(?:src|litespeed-src|url)=["'](https?:\/\/[^"']+|\/\/[^"']+)["']/gi;
  while ((m = lazyRe.exec(html)) !== null) {
    const u = absolutize(unescapeHtml(m[1]), base);
    if (!u || out.some(x => x.url === u)) continue;
    out.push({ url: u, host: hostOf(u), embed: classifyEmbed(u) || classifyEmbed(hostOf(u)), title: "lazy" });
  }
  return out;
}
function hostOf(u) { try { return new URL(u).hostname.replace(/^www\./, ""); } catch (e) { return ""; } }

/* ---------- ficha completa: auto-detección en cascada ---------- */
function parseDetail(html, pageUrl) {
  const detail = {
    url: pageUrl, found: false, title: "", originalTitle: "", poster: "", backdrop: "",
    description: "", year: null, rating: null, kind: null, // drama | movie
    totalEps: 0, seasons: 0, episodes: [], embeds: [], engine: null, genre: []
  };

  /* 1. estado embebido (Next/Nuxt/Inertia) — el más informativo */
  const states = parseEmbeddedState(html);
  for (const st of states) {
    const j = st.data;
    const flat = flatten(j, 4);
    for (const v of flat) {
      if (!detail.title && isStr(v.title) && v.title.length > 1) { detail.title = v.title; detail.engine = st.name; }
      if (!detail.originalTitle && (isStr(v.name) || isStr(v.original_name || v.originalTitle || v.originalName))) {
        const ot = v.original_name || v.originalTitle || v.originalName || (isStr(v.name) ? v.name : "");
        if (ot && !sameish(ot, detail.title)) detail.originalTitle = ot;
      }
      if (!detail.poster && (isStr(v.poster) || isStr(v.image) || isStr(v.thumbnail))) {
        const p = v.poster || v.image || v.thumbnail;
        if (/https?:\/\/|\/\//.test(p) && !/logo|avatar|favicon/i.test(p)) detail.poster = abs(p, pageUrl);
      }
      if (!detail.backdrop && (isStr(v.backdrop) || isStr(v.banner) || isStr(v.cover))) detail.backdrop = abs(v.backdrop || v.banner || v.cover, pageUrl);
      if (!detail.description && (isStr(v.description) || isStr(v.synopsis) || isStr(v.overview))) {
        detail.description = (v.description || v.synopsis || v.overview).slice(0, 600);
      }
      if (!detail.year && (v.year || v.release_year || v.releaseYear)) detail.year = parseInt(v.year || v.release_year || v.releaseYear, 10) || null;
      if (!detail.rating && (v.rating || v.score || v.vote_average)) {
        const r = parseFloat(v.rating || v.score || v.vote_average);
        if (r > 0 && r <= 10) detail.rating = r;
      }
      if (!detail.kind && (v.type === "drama" || v.type === "movie" || v.kind === "drama" || v.kind === "movie")) detail.kind = v.type || v.kind;
      if (Array.isArray(v.episodes) && v.episodes.length > detail.episodes.length) {
        const eps = v.episodes.map(e => ({
          n: parseInt(e.episode_number || e.episode || e.number || e.n || e.id, 10) || null,
          label: isStr(e.title || e.name) ? e.title || e.name : "",
          url: abs(isStr(e.url || e.permalink || e.slug) ? (e.url || e.permalink) : "", pageUrl) || "",
          id: isStr(e.id) || typeof e.id === "number" ? String(e.id) : ""
        }));
        if (eps.length) { detail.episodes = eps; detail.engine = st.name; }
      }
      if (typeof v.total_episodes === "number") detail.totalEps = v.total_episodes;
      if (typeof v.number_of_seasons === "number") detail.seasons = v.number_of_seasons;
      if (Array.isArray(v.genres)) detail.genre = v.genres.map(g => (typeof g === "string" ? g : (g && g.name) || "")).filter(Boolean).slice(0, 8);
    }
  }

  /* 2. JSON-LD */
  for (const ld of parseJsonLd(html)) {
    const t = ld["@type"] || "";
    if (!/Movie|TVSeries|Series|VideoObject|TVEpisode/i.test(String(t))) continue;
    if (!detail.title && isStr(ld.name)) { detail.title = ld.name; detail.engine = detail.engine || "json-ld"; }
    if (!detail.poster && ld.image) detail.poster = abs(isStr(ld.image) ? ld.image : (ld.image && ld.image.url) || "", pageUrl);
    if (!detail.description && isStr(ld.description)) detail.description = ld.description.slice(0, 600);
    if (!detail.year && ld.datePublished) { const y = parseInt(ld.datePublished, 10); if (y > 1900) detail.year = y; }
    if (!detail.rating && ld.aggregateRating && ld.aggregateRating.ratingValue) detail.rating = parseFloat(ld.aggregateRating.ratingValue) || null;
    if (!detail.totalEps && ld.numberOfEpisodes) detail.totalEps = parseInt(ld.numberOfEpisodes, 10) || 0;
  }

  /* 3. OpenGraph + title (respaldo — casi nunca falla) */
  if (!detail.title) {
    detail.title = metaContent(html, "og:title") || titleTag(html);
    detail.title = detail.title.replace(/\s*[|·—–-]\s*(solo[- ]?latino|playspelis|flixlat|123flmsfree|peliculaplay|321moviesfree|123pelicula|cuevana4br|dramasfree|ver online|online gratis).*$/i, "").trim();
    if (detail.title) detail.engine = detail.engine || "og";
  }
  if (!detail.poster) detail.poster = abs(metaContent(html, "og:image"), pageUrl);
  if (!detail.description) detail.description = metaContent(html, "og:description").slice(0, 600);

  /* 4. episodios en HTML (si el estado JS no los trajo) */
  if (!detail.episodes.length) {
    detail.episodes = parseEpisodes(html, pageUrl);
    if (detail.episodes.length) detail.engine = detail.engine || "html-links";
  }
  if (!detail.totalEps) detail.totalEps = detail.episodes.length;

  /* 5. reproductores visibles en la página (películas suelen traer el embed directo) */
  detail.embeds = parseIframes(html, pageUrl);

  /* tipo inferido del propio patrón de URL si nada lo dijo */
  if (!detail.kind) {
    if (/\/detail\/drama\//i.test(pageUrl)) detail.kind = "drama";
    else if (/\/detail\/movie\//i.test(pageUrl)) detail.kind = "movie";
  }
  detail.found = !!(detail.title || detail.episodes.length || detail.embeds.length);
  return detail;
}

function abs(u, base) {
  if (!u || typeof u !== "string") return "";
  if (/^https?:\/\//i.test(u)) return u;
  return absolutize(u, base) || "";
}
function isStr(v) { return typeof v === "string" && v.trim().length > 0; }
function sameish(a, b) {
  if (!a || !b) return false;
  return a.toLowerCase().trim() === b.toLowerCase().trim();
}
function flatten(obj, depth) {
  const out = [];
  (function walk(o, d) {
    if (!o || typeof o !== "object" || d > depth) return;
    if (Array.isArray(o)) { for (const x of o.slice(0, 80)) walk(x, d + 1); return; }
    out.push(o);
    for (const k of Object.keys(o)) walk(o[k], d + 1);
  })(obj, 0);
  return out;
}

/* ---------- búsqueda interna de una web (auto-detecta el patrón) ---------- */
function parseSearchResults(html, base) {
  const out = [];
  const aRe = /<a\b[^>]*href=["']([^"']*)["'][^>]*>([\s\S]{0,300}?)<\/a>/gi;
  let m;
  while ((m = aRe.exec(html)) !== null) {
    const href = absolutize(unescapeHtml(m[1]), base);
    if (!href || !/\/es\/detail\/(drama|movie)\//i.test(href)) continue;
    const idm = href.match(/\/es\/detail\/(drama|movie)\/([^/?#]+)/i);
    if (!idm) continue;
    out.push({
      kind: idm[1].toLowerCase(),
      id: idm[2],
      url: href.split("?")[0],
      title: stripTags(m[2]) || decodeSlug(idm[2]),
      poster: ""
    });
  }
  return out;
}
function decodeSlug(id) {
  // el ID viene como "MdpUkP2oMneAfFppRBkY4-One-Piece" → "One Piece"
  return String(id || "").replace(/^[^-]*-/, "").replace(/-+/g, " ").trim();
}

module.exports = {
  unescapeHtml, stripTags, absolutize, metaContent, titleTag,
  parseEmbeddedState, parseJsonLd, parseEpisodes, parseEpisodeNumber,
  parseIframes, classifyEmbed, parseDetail, parseSearchResults, decodeSlug,
  KNOWN_EMBEDS, looksEpisodeHref
};
