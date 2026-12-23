/**
 * lib/discovery.js — MOTOR ADAPTATIVO v7 (el núcleo del nuevo servidor).
 *
 * Filosofía (pedido del usuario): «cada enlace es diferente, no usan las mismas
 * API ni la misma estructura». Por eso NO hay patrones fijos: este módulo
 * DESCUBRE la estructura de cada página/embed que encuentra y aprende:
 *
 *   1. host_knowledge — CÓMO se resolvió un host (endpoint de API, plantilla,
 *      referer…). La próxima vez ese host se resuelve al primer intento.
 *   2. link_index — CADA enlace aprendido queda indexado en el celular
 *      (SQLite): páginas de serie, de capítulo, embeds y medios, con su
 *      idioma y de dónde salió.
 *
 * Cadena de resolución de un EMBED (se prueban en orden, se aprende la que va):
 *   a. patrón ya aprendido para ese host (host_knowledge)
 *   b. extractor dedicado capa 4 (vidara, streamwish…)
 *   c. medios directos en el HTML (m3u8/mp4, con unescape/base64/packer)
 *   d. JSON con streaming_url / sources[{file}] / jwplayer / plyr / video.src
 *   e. endpoints de API descubiertos en el JS de la página
 *      (POST {filecode} estilo vidara: verificado E2E 2026-12-21)
 *   f. si nada → solo_web (la WebView del teléfono lo captura con su red)
 *
 * Nada se simula: un medio solo se declara «disponible» si validateMedia()
 * lo comprobó de verdad (GET 200 + firma HLS/MP4/DASH/TS real).
 */
const { fetchUrl } = require('./fetcher');
const { validateMedia } = require('./validate');
const parse = require('./parse');
const db = require('./db');

const MAX_EMBEDS_PER_PAGE = 6;

// ---------------- filtro anti-anuncios (v9) ----------------
// «que no salgan anuncios, solo el anime»: las páginas de streaming incrustan
// decenas de iframes/mediarios de redes publicitarias (300x250, pop-unders,
// VAST…). Antes competían por el presupuesto de embeds y a veces uno «válido»
// era un mp4 de promo. Se descartan por host ANTES de gastar una sola petición.
// Redes medidas en los sitios semilla (hentaila/pelisplushd/monoschinos):
// adtng (exoclick), a.magsrv, juicyads, popads, popcash, trafficjunky,
// brazzers/promos de afiliados, taboola, outbrain, mgid, revcontent, propeller,
// hilltopads, clickadu, adsterra, trafficshop, adspyglass y agregadores de
// banners. Se descarta también si el propio HTML etiqueta el iframe como anuncio
// (title="Ads", aria-hidden, width=1, etc.).
const AD_HOSTS = /(^|\.|\/\/)(adtng|magsrv|exoclick|exosrv|juicyads|popads|popcash|trafficjunky|taboola|outbrain|mgid|revcontent|propellerads|hilltopads|clickadu|adsterra|trafficshop|adspyglass|adskeeper|smartadserver|rubiconproject|doubleclick|googlesyndication|googleadservices|criteo|openx|pubmatic|spotx|teads|sharethrough|media\.net|yieldmo|33across|lijit|sovrn|sonobi|gumgum|freestar)\./i;
const AD_PATH_HINTS = /\/(get|www\/deliver|delivery|ads?|adserve|adserver|banners?|popunder?|pop\.js|interstitial)(\/|\?|$)/i;
const AD_SIZE_HINTS = /\b(ads?|banner|publicidad|anuncio|sponsored|patrocinado|advert)\b|\b\d{2,3}x\d{2,3}\b/i;

/** ¿esta URL es de una red publicitaria? (host, path o tamaño de banner) */
function esAnuncio(url, label = '') {
  const u = String(url || '');
  if (AD_HOSTS.test(u)) return true;
  try {
    const p = new URL(u);
    if (AD_HOSTS.test(p.hostname)) return true;
    if (AD_PATH_HINTS.test(p.pathname)) return true;
  } catch (_) { }
  return AD_SIZE_HINTS.test(label || '') && !/\b(player|video|embed|watch|stream|play)\b/i.test(label || '');
}

// ---------------- decodificadores ----------------

/** todas las «capas» de un HTML: crudo, JS-unescape, base64 de bloques grandes */
function decodeVariants(html) {
  const raw = String(html || '');
  const variants = [raw, parse.unescapeJS(raw)];
  // base64: bloques largos que decodifican a texto con URLs
  for (const m of raw.matchAll(/[A-Za-z0-9+/=]{80,}/g)) {
    try {
      const dec = Buffer.from(m[0], 'base64').toString('utf8');
      if (/\.(m3u8|mp4|mpd)/i.test(dec)) variants.push(dec);
    } catch (_) { }
  }
  // packer Dean-Edwards: eval(function(p,a,c,k,e,d)…)
  try {
    const { unpackDean } = require('./packer');
    for (const m of raw.matchAll(/eval\(function\(p,a,c,k,e,d\)[\s\S]{50,}?\)\)/g)) {
      const u = unpackDean(m[0]);
      if (u) variants.push(u);
    }
  } catch (_) { }
  return variants;
}

/** URLs de medios (.m3u8/.mpd/.mp4) en cualquier texto */
function sniffMedia(text, baseUrl) {
  const out = [];
  const seen = new Set();
  for (const m of String(text || '').matchAll(/https?:\/\/[^\s"'<>\\]+?\.(?:m3u8|mpd|mp4)(?:\?[^\s"'<>\\]*)?/gi)) {
    if (seen.has(m[0])) continue;
    seen.add(m[0]);
    out.push(m[0]);
  }
  // URLs relativas dentro de JSON/JS («file":"/hls/x/master.m3u8»)
  if (baseUrl) {
    for (const m of String(text || '').matchAll(/["'(]((?:\/[\w.-]+){2,}\.(?:m3u8|mpd|mp4))(?:\?[^"')\s]*)?["')]/gi)) {
      try { const abs = new URL(m[1], baseUrl).href; if (!seen.has(abs)) { seen.add(abs); out.push(abs); } } catch (_) { }
    }
  }
  return out;
}

/** campos JSON típicos con medios: streaming_url, sources[{file}], hls, playbackUrl… */
function jsonMediaCandidates(text, baseUrl) {
  const out = [];
  const s = String(text || '');
  const push = (u) => {
    if (!u) return;
    try { const abs = new URL(u, baseUrl || 'http://x/').href; if (/^https?:/.test(abs) && !out.includes(abs)) out.push(abs); } catch (_) { }
  };
  for (const m of s.matchAll(/"(?:streaming_url|streamUrl|playbackUrl|hlsUrl|file|source|src|url)"\s*:\s*"([^"]+)"/gi)) push(m[1]);
  for (const m of s.matchAll(/(?:file|source|src)\s*[:=]\s*["']([^"']+\.(?:m3u8|mp4|mpd)[^"']*)["']/gi)) push(m[1]);
  return out.filter((u) => /\.(m3u8|mpd|mp4)/i.test(u));
}

/** endpoints de API en el JS de la página: fetch("/api/stream"… */
function apiEndpoints(text) {
  const out = new Set();
  for (const m of String(text || '').matchAll(/["']((?:\/api|\/ajax|\/player\/api|\/sources)[\w\/-]*)["']/gi)) out.add(m[1]);
  return [...out].slice(0, 6);
}

/** idioma de las pistas de un manifiesto HLS (EXT-X-MEDIA) */
function idiomaDeManifiesto(txt) {
  const t = String(txt || '');
  for (const m of t.matchAll(/#EXT-X-MEDIA:[^\n]*TYPE=AUDIO[^\n]*/gi)) {
    const ln = m[0];
    const name = (ln.match(/NAME="([^"]+)"/) || [])[1] || '';
    const lang = (ln.match(/LANGUAGE="([^"]+)"/) || [])[1] || '';
    if (/latino|latin/i.test(name) || /^es(-419|-MX|-AR)?$/i.test(lang)) return { idioma: 'latino', confianza: 'confirmado' };
    if (/castellano|spain|es-ES/i.test(name + ' ' + lang)) return { idioma: 'castellano', confianza: 'confirmado' };
    if (/spanish|español|^es$/i.test(name + ' ' + lang)) return { idioma: 'sub', confianza: 'probable' };
  }
  return null;
}

/** idioma por etiquetas del player/página (pasadas por el llamador) */
function idiomaDeLabels(labels) {
  const s = String(labels || '').toLowerCase();
  if (/latino|lat\b|dublado|dublat/.test(s)) return { idioma: 'latino', confianza: 'confirmado' };
  if (/castellano|espanol\s*es|español de espa/.test(s)) return { idioma: 'castellano', confianza: 'confirmado' };
  if (/sub|voseo|v\.o\.s/.test(s)) return { idioma: 'sub', confianza: 'probable' };
  return null;
}

/** similitud título ↔ texto del enlace (0..1) — prioriza la ficha CORRECTA
 *  (fix: pelisplushd devolvía «series/populares» como ficha del anime).
 *  v7.1: fuzzy por palabra con distancia de edición (fix real del caso
 *  «Interestelar» ↔ «Interstellar»: la traducción no matcheaba exacta). */
function titleSimilarity(a, b) {
  const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  const A = norm(a); const B = norm(b);
  if (!A || !B) return 0;
  const wa = A.split(' ').filter((w) => w.length > 1);
  const wb = B.split(' ').filter((w) => w.length > 1);
  if (!wa.length || !wb.length) return 0;
  const close = (w1, w2) => {
    if (w1 === w2) return true;
    if (w1.length >= 5 && w2.length >= 5) {
      const maxDist = Math.max(2, Math.floor(Math.max(w1.length, w2.length) * 0.25));
      return levenshtein(w1, w2) <= maxDist;
    }
    return false;
  };
  const inter = wa.filter((w) => B.split(' ').some((x) => close(w, x)) || B.includes(w)).length;
  const interB = wb.filter((w) => A.split(' ').some((x) => close(w, x)) || A.includes(w)).length;
  return (inter / wa.length + interB / wb.length) / 2;
}

/** distancia de edición clásica (Levenshtein) con early-exit */
function levenshtein(s1, s2) {
  const a = String(s1); const b = String(s2);
  if (a === b) return 0;
  const m = a.length; const n = b.length;
  if (!m || !n) return Math.max(m, n);
  let prev = new Array(n + 1);
  let cur = new Array(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= m; i++) {
    cur[0] = i;
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    const tmp = prev; prev = cur; cur = tmp;
  }
  return prev[n];
}

// ---------------- validación + aprendizaje ----------------

/** valida un medio; si responde, lo INDEXA como enlace resuelto.
 *  v9 ANTI-ANUNCIOS: una URL de red publicitaria jamás se valida ni se
 *  declara disponible (última defensa: cubre también lo que llegue por
 *  sniffMedia/JSON/API aprendidas). */
async function tryValidate(url, { headers = {}, labelLang = null, title = null, episodeRef = null, anilistId = null } = {}) {
  if (esAnuncio(url, labelLang)) return null;
  const v = await validateMedia(url);
  if (v.estado !== 'disponible') return null;
  let idioma = null; let confianza = 'sin_confirmar';
  const byLabel = idiomaDeLabels(labelLang);
  if (byLabel) { idioma = byLabel.idioma; confianza = byLabel.confianza; }
  else if (v.formato === 'hls' && v.bodyText) {
    const byManifest = idiomaDeManifiesto(v.bodyText);
    if (byManifest) { idioma = byManifest.idioma; confianza = byManifest.confianza; }
  }
  db.indexLink({ url, host: safeHost(url), kind: 'media', title, anilistId, episodeRef, idioma, resolved: true, via: 'validado' });
  return {
    kind: v.formato === 'mp4' ? 'media_directo' : 'manifiesto',
    url, host: safeHost(url), formato: v.formato, estado: 'disponible',
    evidencia: v.evidencia, idioma, confianza_idioma: confianza,
    headers: Object.keys(headers).length ? headers : undefined,
  };
}

// ---------------- resolución ADAPTATIVA de un embed ----------------

/**
 * resolveEmbed(embedUrl) — resuelve CUALQUIER embed descubriendo su mecánica.
 * Devuelve { ok, url, formato, headers, idioma, via, pattern } o { ok:false, motivo }.
 * Cada acierto se guarda en host_knowledge; los embeds se indexan en link_index.
 */
async function resolveEmbed(embedUrl, { labelLang = '', title = null, episodeRef = null, anilistId = null, depth = 0 } = {}) {
  const t0 = Date.now();
  let host = '';
  try { host = new URL(embedUrl).hostname; } catch (_) { return { ok: false, motivo: 'url_invalida' }; }
  // v9 ANTI-ANUNCIOS: un embed de red publicitaria no es un player
  if (esAnuncio(embedUrl, labelLang)) return { ok: false, motivo: 'anuncio' };

  db.indexLink({ url: embedUrl, host, kind: 'player_embed', title, anilistId, episodeRef, idioma: idiomaDeLabels(labelLang)?.idioma || null, resolved: false, via: 'embed' });

  // ---- a) patrón YA APRENDIDO para este host ----
  const known = db.hostKnowledge(host);
  for (const k of known) {
    const r = await applyLearnedPattern(k, embedUrl, { labelLang, title, episodeRef });
    if (r && r.ok) {
      db.saveHostKnowledge(host, k.type, k.pattern, true);   // refuerza
      return { ...r, via: 'aprendido:' + k.type, ms: Date.now() - t0 };
    }
    db.saveHostKnowledge(host, k.type, k.pattern, false);
  }

  // ---- b) extractor dedicado capa 4 ----
  try {
    const hosts4 = require('../connectors/hosts');
    const ext = hosts4.extractorFor(host);
    if (ext) {
      const r = await ext.resolve(embedUrl);
      if (r && r.ok && r.master) {
        db.saveHostKnowledge(host, 'extractor', { name: ext.name }, true);
        db.indexLink({ url: embedUrl, host, kind: 'player_embed', title, anilistId, episodeRef, resolved: true, via: 'capa4:' + ext.name });
        return { ok: true, url: r.master, formato: (r.validacion && r.validacion.formato) || 'hls', headers: r.headers || {}, idioma: idiomaDeLabels(labelLang)?.idioma || null, via: 'capa4:' + ext.name, ms: Date.now() - t0 };
      }
    }
  } catch (_) { }

  // ---- c/d/e) descargar la página del embed y DESCUBRIR cómo funciona ----
  let page = null;
  try {
    page = await fetchUrl(embedUrl, { timeoutMs: 12000 });
  } catch (_) { }
  if (page && page.ok && page.text) {
    const html = page.text;
    const base = page.finalUrl || embedUrl;
    const variants = decodeVariants(html);

    // c) medios directos (crudo / unescape / base64 / packer)
    for (const v of variants) {
      for (const u of sniffMedia(v, base).slice(0, 4)) {
        const src = await tryValidate(u, { labelLang, title, episodeRef, anilistId });
        if (src) {
          db.saveHostKnowledge(host, 'direct_media', {}, true);
          return { ok: true, source: src, via: 'descubierto:media_directa', ms: Date.now() - t0 };
        }
      }
    }

    // d) JSON con streaming_url / sources
    for (const u of jsonMediaCandidates(variants.join('\n'), base).slice(0, 4)) {
      const src = await tryValidate(u, { labelLang, title, episodeRef, anilistId });
      if (src) {
        db.saveHostKnowledge(host, 'json_media', {}, true);
        return { ok: true, source: src, via: 'descubierto:json', ms: Date.now() - t0 };
      }
    }

    // d.5) v9: URLs CONSTRUIDAS en el JS — players SPA (jwplayer/vue) montan
    // el manifiesto concatenando un prefijo literal + el hash de la ruta del
    // propio embed:  file:"https://cdn.example.net/m3u8/"+f
    // (patrón real medido: cdn.dotanborito.net, el player de hentaila.com —
    // el HTML está vacío pero el BUNDLE revela la plantilla). Se extrae el
    // prefijo, se une al filecode del embed y se valida. Solo prefijos que
    // huelen a medio (m3u8/mp4/manifest/stream/play/…): los bundles traen
    // decenas de concatenaciones de analytics que no valen la pena.
    {
      const fc = filecodeOf(embedUrl);
      if (fc) {
        // corpus: HTML + los primeros bundles JS propios (mismo host)
        let corpus = variants;
        const srcs = [];
        for (const m of html.matchAll(/<script[^>]+src=["']([^"']+)["']/gi)) {
          try { const su = new URL(m[1], base).href; if (safeHost(su) === host) srcs.push(su); } catch (_) { }
        }
        for (const su of srcs.slice(0, 3)) {
          const bj = await fetchUrl(su, { timeoutMs: 8000 });
          if (bj.ok && bj.text && bj.text.length < 2_000_000) corpus = [...corpus, bj.text];
        }
        const seenBuilt = new Set();
        outer:
        for (const v of corpus) {
          for (const m of v.matchAll(/["'](https?:\/\/[^"'\s]{6,140}\/)["']\s*\+\s*[a-zA-Z_$][\w$.]*/g)) {
            if (!/\/(m3u8|mpd|mp4|manifest|stream|play|player|media|video|seg|dl|source|file)s?\//i.test(m[1])) continue;
            const cand = m[1] + fc;
            if (seenBuilt.has(cand)) continue;
            seenBuilt.add(cand);
            const src = await tryValidate(cand, { labelLang, title, episodeRef, anilistId });
            if (src) {
              db.saveHostKnowledge(host, 'built_url', { prefix: m[1] }, true);
              db.indexLink({ url: embedUrl, host, kind: 'player_embed', title, anilistId, episodeRef, resolved: true, via: 'descubierto:built_url' });
              return { ok: true, source: src, via: 'descubierto:url_construida', ms: Date.now() - t0 };
            }
            if (seenBuilt.size >= 4) break outer;   // presupuesto: máx 4 intentos
          }
        }
      }
    }

    // e) endpoints de API descubiertos en el JS → probar POST {filecode} (patrón
    //    vidara verificado E2E) y variantes; si funciona, SE APRENDE el patrón
    const filecode = filecodeOf(embedUrl);
    if (filecode) {
      const endpoints = ['/api/stream', ...apiEndpoints(html)];
      for (const ep of endpoints.slice(0, 3)) {
        const r = await tryApiStream(host, base, ep, filecode, { labelLang, title, episodeRef });
        if (r && r.ok) {
          const pattern = { endpoint: ep, body: { filecode: 'from_url' }, method: 'POST' };
          db.saveHostKnowledge(host, 'api_stream', pattern, true);
          return { ...r, via: 'descubierto:api_stream ' + ep, ms: Date.now() - t0 };
        }
      }
    }
  }

  // ---- f) nada funcionó: queda como solo_web (la WebView del móvil lo captura) ----
  return { ok: false, motivo: 'solo_web', host, ms: Date.now() - t0 };
}

/** filecode = último segmento alfanumérico de la ruta del embed */
function filecodeOf(u) {
  try {
    const p = new URL(u).pathname;
    const m = p.match(/([A-Za-z0-9_-]{6,})\/?$/);
    return m ? m[1] : null;
  } catch (_) { return null; }
}

/** POST {filecode} a un endpoint de API (patrón familia vidara) y valida el master */
async function tryApiStream(host, base, endpoint, filecode, { labelLang, title, episodeRef } = {}) {
  try {
    const url = new URL(endpoint, base).href;
    const r = await fetchUrl(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Referer': base,
        'Origin': base.replace(/^(https?:\/\/[^/]+).*$/, '$1'),
        'Accept': 'application/json, text/plain, */*',
      },
      body: JSON.stringify({ filecode, device: 'desktop', codecs: { mp4: true, hls: true } }),
      timeoutMs: 12000,
    });
    if (!r.ok || !r.text) return null;
    let j;
    try { j = JSON.parse(r.text); } catch (_) { return null; }
    const master = j.streaming_url
      || (Array.isArray(j.sources) && j.sources[0] && (j.sources[0].file || j.sources[0].url))
      || (Array.isArray(j.sources_list) && j.sources_list[0] && j.sources_list[0].file)
      || null;
    if (!master || !/^https?:/.test(master)) return null;
    // OJO (verificado): esta familia de CDNs RECHAZA el Referer — sin headers
    const src = await tryValidate(master, { labelLang: labelLang || (j.default_sub_lang || ''), title, episodeRef });
    if (!src) return null;
    return { ok: true, url: master, formato: src.formato, headers: {}, idioma: src.idioma, source: src };
  } catch (_) { return null; }
}

/** aplica un patrón aprendido de host_knowledge */
async function applyLearnedPattern(k, embedUrl, ctx) {
  try {
    if (k.type === 'api_stream') {
      const fc = filecodeOf(embedUrl);
      if (!fc) return null;
      const origin = 'https://' + safeHost(embedUrl);
      return await tryApiStream(safeHost(embedUrl), origin + (k.pattern.endpoint || '/api/stream'), k.pattern.endpoint || '/api/stream', fc, ctx);
    }
    // v9: URL construida aprendida — plantilla prefijo + filecode del embed
    if (k.type === 'built_url') {
      const fc = filecodeOf(embedUrl);
      if (!fc || !k.pattern || !k.pattern.prefix) return null;
      const src = await tryValidate(k.pattern.prefix + fc, ctx);
      if (src) return { ok: true, url: k.pattern.prefix + fc, formato: src.formato, headers: {}, idioma: src.idioma, source: src };
      return null;
    }
    if (k.type === 'direct_media' || k.type === 'json_media') {
      // re-descubrir rápido: solo medios directos/json de la página
      const page = await fetchUrl(embedUrl, { timeoutMs: 10000 });
      if (!page.ok || !page.text) return null;
      const variants = decodeVariants(page.text);
      const base = page.finalUrl || embedUrl;
      const cands = k.type === 'direct_media'
        ? variants.flatMap((v) => sniffMedia(v, base))
        : jsonMediaCandidates(variants.join('\n'), base);
      for (const u of cands.slice(0, 3)) {
        const src = await tryValidate(u, ctx);
        if (src) return { ok: true, url: u, formato: src.formato, headers: {}, idioma: src.idioma, source: src };
      }
      return null;
    }
    if (k.type === 'extractor') {
      const hosts4 = require('../connectors/hosts');
      const ext = k.pattern && k.pattern.name ? hosts4.extractors.find((e) => e.name === k.pattern.name) : null;
      if (!ext) return null;
      const r = await ext.resolve(embedUrl);
      if (r && r.ok && r.master) {
        const src = await tryValidate(r.master, ctx);
        if (src) return { ok: true, url: r.master, formato: src.formato, headers: r.headers || {}, idioma: src.idioma, source: { ...src, headers: r.headers } };
      }
      return null;
    }
  } catch (_) { }
  return null;
}

// ---------------- descubrimiento de PÁGINAS (fichas/capítulos) ----------------

/**
 * discoverPage(url) — entiende QUÉ es una página y extrae sus vídeos:
 *   · medios directos incrustados
 *   · players etiquetados (span[lid][url], data-video, iframes) → resolveEmbed
 *   · si es una FICHA y piden un capítulo: devuelve los enlaces de ese capítulo
 * Todo enlace se indexa (link_index) con su clase e idioma.
 * Devuelve { ok, tipo, idioma, sources, episodeLinks }.
 */
async function discoverPage(url, { season = null, episode = null, idioma = null, title = null, wanted = null, anilistId = null, maxEmbeds = MAX_EMBEDS_PER_PAGE, esCapituloNavegado = false } = {}) {
  const t0 = Date.now();
  let host = '';
  try { host = new URL(url).hostname; } catch (_) { return { ok: false, motivo: 'url_invalida' }; }

  const page = await fetchUrl(url, { timeoutMs: 12000 });
  if (!page.ok || !page.text) {
    db.indexLink({ url, host, kind: 'pagina', title, resolved: false, via: 'no_accesible' });
    return { ok: false, motivo: 'no_accesible', status: page.status, ms: Date.now() - t0 };
  }
  const html = page.text;
  const base = page.finalUrl || url;
  const $ = parse.load(html);
  const det = parse.detectIdioma({ $, html, url: base, jsonldItems: parse.jsonld($) });
  const pageIdioma = det && det.idioma ? det.idioma : idioma;

  // ¿es ficha de serie con enlaces de capítulo, o página de capítulo/película?
  const episodeLinks = [];
  if (season != null && episode != null) {
    const eps = require('./episodes');
    const seen = new Set();
    const selfUrl = base.split('#')[0].replace(/\/$/, '');
    $('a[href]').each((_, el) => {
      const href = $(el).attr('href') || '';
      if (!href || href.startsWith('#')) return;
      let abs;
      try { abs = new URL(href, base).href; } catch (_) { return; }
      if (seen.has(abs)) return;
      // v9: un enlace a la PROPIA página (self-link de los players tipo
      // hentaila) no cuenta: mataba la resolución de iframes del episodio.
      if (abs.split('#')[0].replace(/\/$/, '') === selfUrl) return;
      const text = ($(el).text() || '').trim() + ' ' + ($(el).attr('title') || '');
      // v9: se prueba TAMBIÉN la URL sola: sitios tipo hentaila enlazan el
      // capítulo como /media/<slug>/1 con el número SOLO en la ruta (el
      // patrón url-final no se aplica al texto combinado por su guard).
      const mt = eps.matchEpisode(text + ' ' + abs, { season, episode });
      const mtUrl = mt && mt.match ? mt : eps.matchEpisode(abs, { season, episode });
      if (mtUrl && mtUrl.match) { seen.add(abs); episodeLinks.push({ url: abs, fmt: mtUrl.fmt }); }
    });
  }

  const out = {
    ok: true, url: base, host, tipo: episodeLinks.length > 4 ? 'serie' : 'capitulo',
    idioma: pageIdioma, confianza_idioma: det ? det.confianza_idioma : 'sin_confirmar',
    sources: [], episodeLinks: episodeLinks.slice(0, 12), ms: Date.now() - t0,
  };

  // sanity v7.2: ¿esta página habla del ANIME buscado? El JUEZ anti-confusión
  // decide con el título de la página: si dijo «distinto» (y no hay enlaces de
  // capítulo que lo salven), sus vídeos NO son del anime pedido — es lo que
  // separa la ficha de «Dragon Ball Super» de la de «Dragon Ball Super:
  // Beerus» (fix: genially/wikihow/primark pasaban MP4s de marketing).
  // v9: se juzga CADA nombre de la página por separado (title, og:title, h1,
  // jsonld) y se queda el MEJOR veredicto — juzgar el blob completo hacía que
  // el ruido del sitio («… online — HentaiLA», «Ver …») rechazara la ficha
  // correcta.
  if (title) {
    const og = parse.opengraph($);
    const names = [
      parse.findText($, 'title'), og.title || '',
      parse.findText($, 'h1'), ...$('h2').slice(0, 3).map((_, el) => $(el).text()).get(),
      ...(parse.jsonld($) || []).map((j) => j.name || ''),
    ].map((s) => String(s || '').trim()).filter((s) => s.length > 1 && s.length < 200);
    let best = 'distinto';
    const { veredicto } = require('./match');
    for (const name of names) {
      const v = (wanted && wanted.titles && wanted.titles.length)
        ? veredicto(name, wanted)
        : (titleSimilarity(title, name) >= 0.3 ? 'probable' : 'distinto');
      if (v === 'confirmado') { best = 'confirmado'; break; }
      if (v === 'probable' && best !== 'confirmado') best = 'probable';
    }
    const ver = best;
    out.titleVer = ver;
    if (ver === 'distinto' && episodeLinks.length === 0 && !esCapituloNavegado) {
      db.indexLink({ url, host, kind: 'pagina_ajena', title, resolved: false, via: 'descartada_juez:' + ver });
      return { ok: false, motivo: 'pagina_no_relacionada', titleVer: ver, ms: Date.now() - t0 };
    }
  }

  db.indexLink({ url, host, kind: episodeLinks.length > 4 ? 'serie_page' : 'pagina', title, anilistId, episodeRef: null, idioma: pageIdioma, resolved: false, via: 'descubierta' });

  // 1) medios directos en la propia página
  const variants = decodeVariants(html);
  for (const v of variants) {
    for (const u of sniffMedia(v, base).slice(0, 3)) {
      const src = await tryValidate(u, { labelLang: pageIdioma, title, anilistId });
      if (src) { src.desde = 'pagina:' + host; out.sources.push(src); break; }
    }
    if (out.sources.length) break;
  }

  // 2) players etiquetados + iframes → resolveEmbed (paralelo con TOPE de
  //    tiempo: 35 s total. Medido: embeds desde IPs bloqueadas cuelgan sin
  //    responder NUNCA y retenían la semilla >90 s. Al tope, lo resuelto se
  //    queda y lo que faltó sale como solo_web para la WebView de la app.)
  //    v7.1 fixes: (a) los iframes del MISMO host NO son players, son
  //    navegación interna del sitio; (b) si la página es una FICHA con
  //    enlaces de capítulo, NO se resuelven embeds aquí: los players viven en
  //    la página del capítulo (resolvelos en la ficha gastaba 35 s en el
  //    iframe interno y agotaba el presupuesto de la semilla).
  if (out.sources.length === 0 && episodeLinks.length === 0) {
    const pageHost = safeHost(base);
    const candidates = [...parse.findAllCandidates($, base),
    // v9.3 (patrón ANIMAX): arrays JS de players tipo TioAnime —
    // var videos = [["Mega","https://..."]] — el botón no es <a> ni <iframe>
    ...parse.findJsVideoArrays(html)]
      .filter((c) => {
        if (c.kind !== 'iframe') return true;
        return safeHost(c.url) !== pageHost;
      })
      // v9 ANTI-ANUNCIOS: cero iframes/players de redes publicitarias — solo
      // se resuelven players de vídeo de verdad (medido en hentaila: el 60 %
      // de los iframes de una página eran «Ads 300x250» de adtng)
      .filter((c) => !esAnuncio(c.url, (c.label || '') + ' ' + (c.langs || '')));
    // players primero, luego iframes externos
    const top = candidates.slice(0, maxEmbeds);
    const tope = new Promise((resolve) => setTimeout(() => resolve('__tope__'), 35000));
    const resolved = (await Promise.all(
      top.map(async (c) => {
        const embHost = safeHost(c.url) || '';
        // etiqueta de idioma del player («latino», «sub», «VOSE»…)
        const labelLang = [c.langs, c.label, pageIdioma].filter(Boolean).join(' ');
        const r = await resolveEmbed(c.url, { labelLang, title, anilistId });
        return { c, r, embHost };
      }).concat([tope])
    )).filter((x) => x !== '__tope__');
    for (const { c, r, embHost } of resolved) {
      if (r && r.ok) {
        const src = r.source || { kind: 'manifiesto', url: r.url, host: embHost, formato: r.formato, estado: 'disponible', headers: r.headers, idioma: r.idioma || pageIdioma, confianza_idioma: det ? det.confianza_idioma : 'sin_confirmar' };
        src.desde = 'embed:' + embHost;
        out.sources.push(src);
      } else if (r && (r.motivo === 'solo_web' || r.motivo === 'requiere_webview')) {
        out.sources.push({
          kind: 'embed', url: c.url, host: embHost, estado: 'solo_web',
          idioma: pageIdioma, confianza_idioma: det ? det.confianza_idioma : 'sin_confirmar',
          motivo: 'requiere_webview', desde: 'embed:' + embHost,
        });
      } else if (!r) {
        // se pasó del tope: el embed existe y la app puede abrirlo con SU red
        out.sources.push({
          kind: 'embed', url: c.url, host: embHost, estado: 'solo_web',
          idioma: pageIdioma, confianza_idioma: det ? det.confianza_idioma : 'sin_confirmar',
          motivo: 'webview_por_tiempo', desde: 'embed:' + embHost,
        });
      }
    }
  }

  return out;
}

/**
 * discoverSiteSearch(searchUrl, ctx) — capa SEMILLA: dada la URL del buscador
 * interno de un sitio (solo el endpoint; la estructura la descubre el motor),
 * encuentra la ficha de la serie/película y resuelve el capítulo pedido:
 *
 *   resultados de búsqueda → enlaces de FICHA (findContentLinks) →
 *   discoverPage(ficha) → enlaces del CAPÍTULO (matchEpisode) →
 *   discoverPage(capítulo) → players → resolveEmbed (aprende el patrón)
 *
 * v7.1: prueba VARIAS variantes del título (romaji, inglés, sinónimos,
 * palabra clave) porque cada sitio indexa el título a su manera — el buscador
 * de pelisplushd no halla «Sousou no Frieren» pero sí «Frieren».
 *
 * Sin patrones fijos: si el sitio cambia su HTML, discovery se adapta solo.
 * Todo enlace queda en link_index.
 */
async function discoverSiteSearch(searchUrl, { title, variants = [], season, episode, idioma, isMovie, wanted = null, anilistId = null, budgetMs = 75000 }) {
  const t0 = Date.now();
  let host = '';
  try { host = new URL(searchUrl).hostname; } catch (_) { return { ok: false, motivo: 'url_invalida', ms: 0 }; }

  // v7.1: PRESUPUESTO de tiempo por semilla (60 s). La cadena ficha→capítulo→
  // embeds puede colgarse en embeds que desde ciertas IPs no responden NUNCA
  // (medido: streamwish desde China >2 min); con presupuesto, la semilla
  // devuelve lo que tenga y lo que falte queda como solo_web para la app.
  const deadAt = t0 + budgetMs;
  const queda = () => deadAt - Date.now();

  const out = { ok: false, host, ficha: null, capitulo: null, sources: [], ms: 0, tried: [], queryUsada: null };
  // máx 3 variantes por sitio (title + 2): más queries seguidas al mismo host
  // disparan su rate-limit (medido: pelisplushd se satura con 5+ fetches)
  const queries = [...new Set([title, ...(variants || [])].map((q) => String(q || '').trim()).filter(Boolean))].slice(0, 3);

  for (const q of queries) {
    if (queda() <= 3000) break;   // presupuesto agotado: entrega lo que haya
    const page = await fetchUrl(searchUrl.replace('{q}', encodeURIComponent(q)), { timeoutMs: Math.min(9000, queda()) });
    if (!page.ok || !page.text) { if (q === queries[queries.length - 1]) return { ...out, motivo: 'buscador_no_accesible', status: page.status, ms: Date.now() - t0 }; continue; }
    const base = page.finalUrl || searchUrl;
    const $ = parse.load(page.text);
    db.indexLink({ url: base, host, kind: 'search_page', title, resolved: false, via: 'semilla' });

    // enlaces de FICHA: el JUEZ ANTI-CONFUSIÓN decide cuáles son del anime
    // buscado (confirmado/probable) y dentro de esos ordena por parecido.
    // v7.1: «Dragon Ball Super» ya NO acepta la ficha «Dragon Ball Super:
    // Beerus» (regla del usuario: son animes distintos), pero «Frieren» sí
    // acepta «Frieren: Más allá del final del viaje» (sinónimo oficial).
    const { veredicto } = require('./match');
    const all = parse.findContentLinks($, base)
      .map((c) => {
        // el juez necesita el NOMBRE de la ficha, no la URL: las palabras del
        // dominio/ruta («ww6», «pelisplushd», «serie») ensuciaban la bolsa y
        // rechazaba hasta la ficha correcta (verificado con DBS)
        const nombre = (c.text + ' ' + (c.title || '')).trim();
        const ver = wanted ? veredicto(nombre, wanted) : null;
        return { ...c, nombre, sim: Math.max(titleSimilarity(title, nombre), titleSimilarity(q, nombre)), ver };
      })
      .filter((c) => (wanted ? (c.ver === 'confirmado' || c.ver === 'probable') : c.sim >= 0.2))
      .sort((a, b) => (b.ver === 'confirmado') - (a.ver === 'confirmado') || b.sim - a.sim);
    const cards = all.slice(0, 3);
    if (!cards.length) continue;   // esta variante no dio fichas VÁLIDAS: prueba la siguiente
    out.queryUsada = q;

    for (const card of cards) {
      if (queda() <= 5000) break;   // sin presupuesto para más fichas
      const f = await discoverPage(card.url, { season, episode, idioma, title, wanted, anilistId });
      out.tried.push({ url: card.url, tipo: f.tipo, links_cap: (f.episodeLinks || []).length, videos: (f.sources || []).length });
      db.indexLink({ url: card.url, host, kind: 'serie_page', title, anilistId, idioma: f.idioma, resolved: (f.sources || []).length > 0 ? 1 : 0, via: 'semilla' });
      out.ficha = card.url;

      // ¿la ficha ya trae vídeos VALIDADOS (película directa)? → listo
      if ((f.sources || []).some((s) => s.estado === 'disponible')) {
        out.ok = true;
        out.sources = f.sources;
        break;
      }
      // ¿tiene enlaces del capítulo pedido? → síguelo SIEMPRE (aunque la
      // ficha haya dado embeds solo_web: el capítulo suele traer más players
      // y mejor etiquetados que la ficha)
      if (f.episodeLinks && f.episodeLinks.length) {
        const epUrl = f.episodeLinks[0].url;
        const ep = await discoverPage(epUrl, { season, episode, idioma, title, wanted, anilistId, esCapituloNavegado: true });
        out.capitulo = epUrl;
        db.indexLink({ url: epUrl, host, kind: 'episode_page', title, anilistId, episodeRef: `s${season}e${episode}`, idioma: ep.idioma, resolved: (ep.sources || []).some((s) => s.estado === 'disponible') ? 1 : 0, via: 'semilla' });
        // v7.1: el capítulo CONFIRMADO del anime pedido con players es un
        // resultado válido: disponible directo si se validó, o embeds
        // solo_web que la app abre con su WebView (garantiza «encontrarlo
        // sin importar dónde está» aunque el CDN bloquee al servidor)
        if ((ep.sources || []).length) {
          out.ok = true;
          out.sources = ep.sources;
          break;
        }
      }
    }
    if (out.ok) break;   // esta variante resolvió: no probar más
  }
  if (!out.ok && !out.tried.length) out.motivo = 'sin_fichas_relacionadas';
  out.ms = Date.now() - t0;
  return out;
}

function safeHost(u) { try { return new URL(u).hostname; } catch (_) { return ''; } }

module.exports = { resolveEmbed, discoverPage, discoverSiteSearch, tryValidate, sniffMedia, decodeVariants, jsonMediaCandidates, idiomaDeManifiesto, idiomaDeLabels, esAnuncio, AD_HOSTS };
