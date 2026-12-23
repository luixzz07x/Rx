/**
 * lib/engine.js — MOTOR DE BÚSQUEDA v7 (ADAPTATIVO).
 *
 * Reescrito completo a pedido del usuario: «cada enlace es diferente, no usan
 * las mismas API ni estructura». Ya NO hay recetas fijas por sitio. El flujo:
 *
 *   0. link_index  — enlaces YA aprendidos para este título/capítulo (instantáneo)
 *   1. resolve_cache — resoluciones recientes validadas (TTL corto)
 *   2. búsqueda web ABIERTA — varias queries × 4 motores en paralelo
 *      (Bing/Google/SearX/DDG), incluidas queries «site:» de hosts que ya
 *      funcionaron antes (aprendidos de link_index)
 *   3. discovery.discoverPage sobre cada candidata EN PARALELO:
 *        · detecta si es ficha de serie → sigue el enlace del capítulo pedido
 *        · detecta si es página de capítulo/película → extrae players
 *        · resolveEmbed DESCUBRE la mecánica de cada embed (API propia,
 *          JSON, medios directos, packer…) y aprende el patrón en
 *          host_knowledge + indexa cada enlace en link_index (tu celular)
 *   4. ranking: idioma pedido > latino > castellano > sub > calidad
 *      El primero en el idioma pedido lleva recomendado:true.
 *
 * Todo se reporta como eventos (API idéntica a v6: la app no cambia).
 * Nada se simula: disponible == validado con GET real.
 */
const db = require('./db');
const generic = require('./generic');
const websearch = require('./websearch');
const episodes = require('./episodes');
const discovery = require('./discovery');
const { fixTitle } = require('./titlefix');
const { validateMedia } = require('./validate');
const hostHealth = require('./hostHealth');

const IDIOMA_RANK = { latino: 25, castellano: 15, sub: 12, subtitulado: 12, 'sub español': 12, es: 10, en: 4, ja: 3, japonés: 3, ingles: 3, inglés: 3 };

// SEMILLAS: salen del REGISTRO MAESTRO lib/catalog.js (76 fuentes contables:
// 28 sitios + 15 extractores + 25 hosts WebView + 6 motores + 2 APIs).
// Solo el endpoint de búsqueda; la estructura de cada sitio la DESCUBRE
// discovery.js al vuelo, así que si el sitio cambia el HTML no se toca nada.
// v9: la lista real se pide en cada búsqueda (seedUrls({adult})) porque el
// contenido +18 solo entra con sesión adulta verificada.
const catalog = require('./catalog');

function idiomaScore(tiene, pedido) {
  if (!tiene) return 0;
  if (String(tiene).toLowerCase() === String(pedido).toLowerCase()) return 40;
  const r = IDIOMA_RANK[String(tiene).toLowerCase().trim()];
  if (r) return r;
  if (tiene !== 'sin_confirmar') return 8;
  return 0;
}

function scoreSource(s, pedido) {
  return (s.estado === 'disponible' ? 50 : 0)
    + idiomaScore(s.idioma, pedido)
    + (s.confianza_idioma === 'confirmado' ? 8 : 0)
    + (s.kind === 'media_directo' ? 2 : 0)
    - hostHealth.penalty(safeHost(s.url));
}

/** queries para buscadores: naturales + site: de hosts que ya funcionaron.
 *  v9: isHentai cambia las queries a la jerga de los sitios +18.
 *  v9.1: el modo +18 es de VÍDEOS en general (hentai Y tubos adultos): las
 *  queries mezclan jerga hentai y genérica de vídeo para cubrir ambos. */
function buildQueries(finalTitle, season, episode, idioma, isMovie, isHentai) {
  const t = String(finalTitle || '').trim();
  const qs = [];
  if (isHentai) {
    qs.push(`${t} hentai latino`, `${t} hentai online sub español`, `${t} video completo +18`, `${t} ver online`);
  } else if (isMovie) {
    qs.push(`${t} película completa español latino`, `${t} ver online audio latino`, `${t} película online gratis`);
  } else {
    qs.push(`${t} temporada ${season} capítulo ${episode} latino`,
      `${t} capítulo ${episode} audio latino`,
      `${t} ${season}x${episode} español latino online`);
  }
  // hosts que ya dieron vídeo antes: búscalos directamente
  const learnedHosts = (db.linkIndexStats().hosts || []).filter((h) => h.resueltos > 0).slice(0, 3).map((h) => h.host);
  for (const h of learnedHosts) {
    qs.push(isHentai ? `${t} video site:${h}` : isMovie ? `${t} película site:${h}` : `${t} capítulo ${episode} site:${h}`);
  }
  return qs.slice(0, 6);
}

/**
 * Búsqueda completa de un capítulo o película. push(type, payload) emite eventos.
 * v9: allowAdult=true (solo con sesión +18 verificada) añade las semillas
 * hentai al recorrido; si no, el contenido adulto ni se toca.
 */
async function searchEpisode({ title, season, episode, idioma, kind, allowAdult = false }, push) {
  const t0 = Date.now();
  const sources = [];
  const isMovie = kind === 'movie';
  const isHentai = kind === 'hentai';
  const seenUrls = new Set();
  const addSource = (s) => {
    if (!s || !s.url) return;
    const key = s.url.split('?')[0];
    if (seenUrls.has(key)) return;
    seenUrls.add(key);
    sources.push(s);
  };

  // ---- 0) corrección de título (solo anime) ----
  push('etapa', { etapa: 'corrigiendo_titulo', title });
  const fix = await fixTitle(title, kind);
  const finalTitle = fix.corregido || title;
  // v7.1: identidad del ANIME para el juez anti-confusión. wanted reúne todos
  // los títulos legítimos (romaji/inglés/nativo/sinónimos AniList o IMDb).
  // «Dragon Ball Super» no acepta fichas de «DBS: Beerus» pero «Frieren»
  // sí acepta «Sousou no Frieren».
  const { wantedFromFix } = require('./match');
  const wanted = wantedFromFix(fix, finalTitle, title);
  const anilistId = (fix.anilist && fix.anilist.id) || null;
  push('titulo_corregido', {
    original: fix.original, corregido: finalTitle, confianza: fix.confianza, via: fix.via,
    anilist: fix.anilist ? { id: fix.anilist.id, title: fix.anilist.title, episodes: fix.anilist.episodes } : null,
  });

  // ---- 1) índice de enlaces aprendidos (link_index: instantáneo) ----
  // v7.1: anclado al AniList ID cuando existe: el mismo anime pedido con
  // otro nombre («Frieren» vs «Sousou no Frieren») reutiliza lo aprendido.
  push('etapa', { etapa: 'indice_aprendido' });
  const learned = db.findIndexedLinks(finalTitle, { season, episode: isMovie ? null : episode, anilistId, limit: 6 })
    .filter((l) => l.resolved || l.kind === 'media');

  // ---- 1.0) v9 GUARDA +18: si el título pedido es adulto y la búsqueda no
  // viene con sesión +18 verificada, no se busca NADA. Un menor puede pedir
  // un título hentai con kind engañoso: esta guarda lo cierra antes de tocar
  // ninguna capa (catálogo local, caché, índice y semillas se saltan).
  {
    const lc0 = require('./localcatalog');
    const entry0 = lc0.findEntry(anilistId, finalTitle) || lc0.findEntry(null, title);
    if (entry0 && entry0.isAdult && !allowAdult && !isHentai) {
      push('coverage', { fuente: 'guarda_adulta', ok: false, motivo: 'titulo_adulto_sin_sesion', nota: 'Este título es +18: la búsqueda requiere sesión adulta verificada (/api/v1/adult/verify)' });
      push('sources', { sources: [] });
      push('done', {
        total: 0, ms_total: Date.now() - t0, bloqueado_adulto: true,
        ranking: 'bloqueado', aviso_idioma: 'Título +18: verifica la edad para buscarlo (POST /api/v1/adult/verify {nacimiento, confirma})',
      });
      return { sources: [], ms: Date.now() - t0, bloqueado_adulto: true };
    }
  }

  if (learned.length) {
    push('coverage', { fuente: 'indice_aprendido', ok: true, enlaces: learned.length, ms: 0 });
    for (const l of learned.slice(0, 3)) {
      const src = await discovery.tryValidate(l.url, { labelLang: l.idioma, title: finalTitle, episodeRef: `s${season}e${episode}`, anilistId });
      if (src) addSource({ ...src, desde: 'indice_aprendido' });
    }
  }

  // ---- 1.5) v8: CATÁLOGO LOCAL — si este capítulo ya se resolvió antes,
  // se entrega INSTANTÁNEO desde la SQLite del teléfono (0 red). Es la
  // respuesta a «ahora dura 90 segundos»: la segunda búsqueda del mismo
  // capítulo sale en milisegundos ----
  const lc = require('./localcatalog');
  lc.bump(anilistId, finalTitle);   // popularidad real: lo que TÚ buscas
  const known = lc.knownEpisode(anilistId, finalTitle, season, episode);
  if (known && known.resolved && known.embeds && known.embeds.length) {
    for (const em of known.embeds) {
      if (!em || !em.url) continue;
      addSource({
        url: em.url, host: em.host, kind: 'embed', estado: 'disponible',
        idioma: em.idioma || idioma, confianza_idioma: 'probable',
        desde: 'catalogo_local', ms: 0,
      });
    }
    push('coverage', { fuente: 'catalogo_local', ok: true, ms: 0, ficha: known.page_url, nota: 'capítulo ya resuelto antes: entrega instantánea' });
  }

  // ---- 2) caché de resoluciones (TTL corto), anclada al AniList ID ----
  const cacheKey = anilistId
    ? `anilist:${anilistId}::${season}x${episode || 1}::${idioma}::${kind || 'anime'}`
    : `${(finalTitle || '').toLowerCase()}::${season}x${episode || 1}::${idioma}::${kind || 'anime'}`;
  const cached = db.resolveCacheGet(cacheKey);
  if (cached && cached.sources && cached.sources.length) {
    for (const s of cached.sources) {
      // solo se sirven las validadas recientemente; solo_web NO se sirve como disponible
      if (s.estado === 'disponible') addSource({ ...s, desde_cache: true });
    }
    if (sources.length) push('coverage', { fuente: 'cache_resoluciones', ok: true, ms: 0, fuentes: sources.length });
  }

    // ---- 3) DOS CAPAS EN PARALELO: semillas (buscadores internos de sitios
    //      latinos, estructura descubierta al vuelo) + búsqueda web abierta ----
    if (!sources.some((s) => s.estado === 'disponible')) {
      push('etapa', { etapa: 'semillas_y_web' });
      // v9.2 META 15 s: el motor ya no espera NADA que no necesite esperar.
      //   · SALIDA TEMPRANA: en cuanto aparece un vídeo VALIDADO en el
      //     idioma pedido, la búsqueda se cierra y se entrega (chequeo cada
      //     300 ms). Bug real v9.1: el winWatch existía pero no estaba en la
      //     carrera de cierre — un vídeo encontrado a los 35 s esperaba a
      //     que murieran las 24 semillas muertas (~65 s en total).
      //   · TODAS las capas en PARALELO: semillas + ola 1 web desde t=0,
      //     ola 2 (variantes) a los +12 s, ola 3 (genéricas) a los +28 s —
      //     antes la exploración web esperaba a que todas las semillas
      //     terminaran (65 s) y las olas corrían en serie (3×60 s).
      const wantIdioma = idioma || 'latino';
      const hayDisponible = () => sources.some((s) => s.estado === 'disponible');
      const hayEnIdioma = () => sources.some((s) => s.estado === 'disponible' && s.idioma === wantIdioma);
      const queries = buildQueries(finalTitle, season, episode, idioma, isMovie || isHentai, isHentai);
      const variants = buildTitleVariants(fix, finalTitle, title);
      const espera = (ms) => new Promise((r) => setTimeout(r, ms));

      // SALIDA TEMPRANA (la promesa que gobierna el cierre)
      let winIv = null;
      const winEnIdioma = new Promise((resolve) => {
        winIv = setInterval(() => { if (hayEnIdioma()) resolve('win'); }, 300);
      });
      const stopWinWatch = () => { if (winIv) { clearInterval(winIv); winIv = null; } };

      // A) SEMILLAS: buscadores internos de los sitios, TODAS en paralelo.
      //    Cada una reporta su coverage y agrega fuentes al vuelo; ninguna
      //    espera a las demás (STREAMING: la app ve el progreso en vivo).
      const seedList = isHentai
        ? catalog.seedUrls({ adult: 'only' })
        : catalog.seedUrls({ adult: !!allowAdult });
      const seedPromises = seedList.map((tpl) => {
      const t1 = Date.now();
      return discovery.discoverSiteSearch(tpl, { title: finalTitle, variants, season, episode, idioma, isMovie, wanted, anilistId })
        .then((r) => {
          const ms = Date.now() - t1;
          push('coverage', {
            paso: 'semilla', host: safeHost(tpl), ok: r.ok, ms,
            motivo: r.motivo || null, ficha: r.ficha || null, capitulo: r.capitulo || null,
            videos: (r.sources || []).length,
          });
          if (r.ok) {
            for (const src of r.sources) addSource(src);
          }
          return { tpl, r, ms };
        })
        .catch(() => {
          push('coverage', { paso: 'semilla', host: safeHost(tpl), ok: false, ms: Date.now() - t1, motivo: 'semilla_error' });
          return null;
        });
    });

    // ---- explorador de la web abierta (v9.2, reutilizado por cada ola) ----
    const vistosWeb = new Set();
    const explorarWeb = async (queries, etiqueta, preResults = null) => {
      if (hayEnIdioma()) return 0;   // ya ganó otra capa: no gastar red
      const perQ = preResults || await Promise.all(queries.map(async (qtext) => {
        const ws = await websearch.search(qtext, { limit: 14 });
        return { q: qtext, coverage: ws.coverage, results: ws.results };
      }));
      if (hayEnIdioma()) return 0;   // ganó mientras buscábamos en los motores
      const candidates = [];
      for (const pq of perQ) {
        for (const c of pq.results) {
          if (vistosWeb.has(c.url)) continue;
          vistosWeb.add(c.url);
          candidates.push(c);
        }
      }
      if (!isMovie && !isHentai) {
        candidates.sort((a, b) => {
          const ma = episodes.matchEpisode(a.title + ' ' + a.url, { season, episode }).match ? 0 : 1;
          const mb = episodes.matchEpisode(b.title + ' ' + b.url, { season, episode }).match ? 0 : 1;
          return ma - mb;
        });
      }
      push('coverage', {
        etapa: etiqueta, queries: queries.length, candidatos: candidates.length,
        motores: perQ.map((x) => ({ q: x.q, ok: (x.coverage || []).filter((c) => c.ok).length })),
      });
      const antes = sources.length;
      const top = candidates.slice(0, 8);
      // tope de 45 s por ola (v9.2: 60 → 45: la meta es entregar, no esperar)
      const tope = new Promise((resolve) => setTimeout(() => resolve([]), 45000));
      const pages = (await Promise.race([
        Promise.all(top.map(async (c) => {
          const t1 = Date.now();
          try {
            const pg = await discovery.discoverPage(c.url, {
              season, episode: isMovie ? null : episode, idioma, title: finalTitle, wanted, anilistId,
            });
            return { c, pg, ms: Date.now() - t1 };
          } catch (_) { return null; }
        })),
        tope,
      ])).filter(Boolean);

      for (const p of pages) {
        push('coverage', { paso: 'web', url: p.c.url, engine: p.c.engine, ok: p.pg.ok, ms: p.ms, tipo: p.pg.tipo || p.pg.motivo, videos: (p.pg.sources || []).length, capitulo_links: (p.pg.episodeLinks || []).length });
        if (!p.pg.ok) continue;
        for (const s of p.pg.sources) addSource(s);
        if (!isMovie && !isHentai && p.pg.episodeLinks && p.pg.episodeLinks.length && !hayDisponible()) {
          const target = p.pg.episodeLinks[0].url;
          push('coverage', { paso: 'ficha_serie', url: target, nota: 'siguiendo enlace del capítulo' });
          const ep = await discovery.discoverPage(target, { season, episode, idioma, title: finalTitle, wanted, anilistId });
          push('coverage', { paso: 'capitulo', url: target, ok: ep.ok, videos: (ep.sources || []).length, ms: ep.ms });
          for (const s of ep.sources || []) addSource(s);
        }
      }
      return sources.length - antes;
    };

    // B) OLA 1: la web se lanza YA, EN PARALELO con las semillas (v9.1
    //    esperaba a que TODAS las semillas terminaran antes de explorar:
    //    el título difícil pagaba 65 s solo de espera).
    const ola1 = (async () => {
      const perQ = await Promise.all(queries.map(async (qtext) => {
        const ws = await websearch.search(qtext, { limit: 14 });
        return { q: qtext, coverage: ws.coverage, results: ws.results };
      }));
      if (hayEnIdioma()) return;   // las semillas ya ganaron mientras buscábamos
      await explorarWeb(queries, 'busqueda_web_ola_1', perQ);
    })();

    // C) OLAS ESCALONADAS 2 y 3: se lanzan a los +12 s / +28 s si todavía
    //    no hay vídeo en el idioma pedido — EN PARALELO con todo lo demás,
    //    no en serie (v9.1 las corría una tras otra: 3 olas = hasta 180 s;
    //    ahora las tres viven a la vez y el título difícil se resuelve en
    //    la mitad de tiempo).
    const ola2 = (async () => {
      await espera(12000);
      if (hayEnIdioma() || variants.length <= 1) return;
      push('etapa', { etapa: 'ola_2_variantes' });
      const qs2 = [];
      for (const v of variants.slice(0, 4)) {
        if (v.toLowerCase() === String(finalTitle || '').toLowerCase()) continue;
        qs2.push(isHentai ? `${v} hentai` : `${v} capítulo ${episode} latino`, `${v} ver online español`);
      }
      if (qs2.length) await explorarWeb(qs2.slice(0, 6), 'busqueda_web_ola_2');
    })();
    const ola3 = (async () => {
      await espera(28000);
      if (hayEnIdioma()) return;
      push('etapa', { etapa: 'ola_3_genericas' });
      const tq = String(finalTitle || '').trim();
      await explorarWeb(
        isHentai ? [`${tq} video completo`, `${tq} ver online`]
          : [`${tq} ${season}x${episode} ver online`, `${tq} español latino video`],
        'busqueda_web_ola_3');
    })();

    // D) CIERRE: sale en cuanto haya vídeo VALIDADO en el idioma pedido
    //    (meta 15 s — la promesa winEnIdioma gana la carrera), si no cuando
    //    todo termine; tope duro de 150 s de seguridad. Lo que las capas
    //    lentas encuentren después queda indexado para la próxima (capa 0).
    const hardTope = espera(150000).then(() => 'hard');
    const todo = Promise.allSettled([...seedPromises, ola1, ola2, ola3]).then(() => 'all');
    await Promise.race([winEnIdioma, todo, hardTope]);
    stopWinWatch();
  }

  // ---- 4) v9 ÚLTIMO RECURSO: fichas del catálogo local como solo_web ----
  // «encuentra lo que el usuario pidió sin importar dónde está»: si el crawler
  // ya registró en qué sitios existe este título, se entregan esas fichas
  // como solo_web — la app las abre con SU WebView (su red) y captura el
  // vídeo. Nunca una búsqueda termina en blanco si el título está indexado.
  if (!sources.length) {
    const lc2 = require('./localcatalog');
    const entry = lc2.findEntry(anilistId, finalTitle) || lc2.findEntry(null, title);
    if (entry && entry.id) {
      const fichas = lc2.fichasOf(entry.id) || [];
      for (const f of fichas.slice(0, 4)) {
        addSource({
          url: f.url, host: f.host, kind: 'pagina', estado: 'solo_web',
          idioma: f.idioma || idioma, confianza_idioma: 'probable',
          desde: 'catalogo_fichas', motivo: 'ficha del título indexada por el crawler',
        });
      }
      if (fichas.length) push('coverage', { fuente: 'catalogo_fichas', ok: true, fichas: fichas.length, nota: 'semillas y web no validaron vídeo: se entregan las fichas indexadas (la app las abre con su WebView)' });
    }
  }

  // ---- 5) ranking + recomendado ----
  for (const s of sources) s.score = scoreSource(s, idioma);
  sources.sort((a, b) => (b.score || 0) - (a.score || 0));
  const want = idioma || 'latino';
  // recomendado: el mejor en el idioma pedido; si NO existe ninguno en ese
  // idioma pero hay vídeos validados, se recomienda el primero igual (v9:
  // antes quedaba recomendado:null cuando el único vídeo era sub/castellano
  // y el usuario pedía latino — la app no sabía qué abrir por defecto).
  // v9.1: si tampoco hay validados pero hay solo_web (la app los abre con SU
  // WebView), se señala el primero — nunca queda la lista sin guía.
  const top1 = sources.find((s) => s.estado === 'disponible' && s.idioma === want)
    || sources.find((s) => s.estado === 'disponible' && want === 'latino' && s.idioma === 'latino')
    || sources.find((s) => s.estado === 'disponible')
    || sources.find((s) => s.estado === 'solo_web');
  if (top1) {
    top1.recomendado = true;
    if (top1.idioma && top1.estado === 'disponible' && top1.idioma !== want) top1.aviso_idioma = `No se encontró en ${want}: esto es ${top1.idioma}`;
    if (top1.estado === 'solo_web') top1.aviso_webview = 'Ábrelo con la WebView de la app (su red pasa los bloqueos del servidor)';
  }

  // ---- 6) persistir lo aprendido ----
  const disp = sources.filter((s) => s.estado === 'disponible');
  if (disp.length) {
    db.resolveCachePut(cacheKey, disp.map(({ score, ...rest }) => rest));
    try {
      const fix2 = await fixTitle(title, kind);
      if (fix2.anilist) {
        const catId = db.upsertCatalog({ external_id: `anilist:${fix2.anilist.id}`, source: 'anilist', kind: 'anime', title: fix2.anilist.title, aliases: fix2.anilist.synonyms, year: fix2.anilist.year, episodes: fix2.anilist.episodes });
        let epId = (db.findEpisodeByRef(catId, season, episode) || {}).id;
        if (!epId) {
          db.upsertCatalog({ external_id: `anilist:${fix2.anilist.id}`, source: 'anilist', kind: 'anime', title: fix2.anilist.title, episodesList: [{ season, episode }] });
          epId = (db.findEpisodeByRef(catId, season, episode) || {}).id;
        }
        if (epId) for (const s of disp) db.saveSource(epId, s);
      }
    } catch (_) { /* índice best-effort */ }
    // v8: guardar también en el CATÁLOGO LOCAL (para la app/web instantánea)
    try {
      const entry = lc.findEntry(anilistId, finalTitle);
      if (entry) {
        const entry2 = entry.id ? entry : lc.findEntry(anilistId, title);
        if (entry2 && entry2.id) {
          lc.saveResolvedEpisode(entry2.id, {
            season, episode,
            pageUrl: (disp[0] && disp[0].desde_ficha) || (disp.find((s) => s.page_url) || {}).page_url || null,
            embeds: disp.slice(0, 8).map((s) => ({ url: s.url, host: s.host, idioma: s.idioma, estado: s.estado })),
            resolved: true, via: 'engine',
          });
        }
      }
    } catch (_) { /* catálogo local best-effort */ }
  }

  // v7 FIX: la app cierra el polling al ver «done» — «sources» debe llegar
  // ANTES. El engine emite la lista completa aquí y el server ya no la re-emite.
  push('sources', { sources: sources.map(({ score, ...rest }) => rest) });

  const confirmado = disp.some((s) => s.idioma === idioma && s.confianza_idioma === 'confirmado');
  const ms = Date.now() - t0;
  const capa = sources.length === 0 ? null
    : (known && known.resolved ? 'catalogo_local'
      : (cached && cached.sources && cached.sources.length ? 'cache'
        : (top1 ? (String(top1.desde || '').startsWith('embed:') || String(top1.desde || '').startsWith('pagina:')
          ? 'semilla' : (top1.desde === 'catalogo_fichas' ? 'catalogo_fichas' : 'web')) : null)));
  push('done', {
    total: sources.length, ms_total: ms,
    meta_15s: ms <= 15000 ? 'cumplida' : 'excedida',
    capa_ganadora: capa,
    ranking: `${idioma} confirmado > ${idioma} probable > latino > castellano > sub > calidad`,
    recomendado: top1 ? { url: top1.url, idioma: top1.idioma } : null,
    aviso_idioma: confirmado ? null : `${idioma} no confirmado; cada fuente lleva su idioma real detectado`,
  });
  return { sources, ms: Date.now() - t0 };
}

function safeHost(u) { try { return new URL(u).hostname; } catch (_) { return ''; } }

/**
 * variantes de un título para buscadores de sitios: título final, sinónimos
 * de AniList y la palabra más distintiva (>=4 letras, no stopword). Fix real:
 * pelisplushd no halla «Sousou no Frieren» pero sí «Frieren».
 */
function buildTitleVariants(fix, finalTitle, originalTitle) {
  const STOP = new Set(['the', 'no', 'de', 'la', 'el', 'del', 'that', 'time', 'got', 'and', 'wa', 'wo', 'ni', 'movie', 'tv', 'season']);
  const out = [];
  const seen = new Set();
  const add = (s) => {
    const t = String(s || '').trim();
    if (t && t.length > 1 && !seen.has(t.toLowerCase())) { seen.add(t.toLowerCase()); out.push(t); }
  };
  // 1) LA PALABRA CLAVE primero: los buscadores internos de los sitios suelen
  //    indexar por la palabra distintiva («Frieren», «Beerus»…), no por el
  //    título completo en romaji. Fix real del caso «Sousou no Frieren».
  const words = String(finalTitle || '').split(/\s+/).filter((w) => w.length >= 4 && !STOP.has(w.toLowerCase()));
  if (words.length) {
    words.sort((a, b) => b.length - a.length);
    add(words[0]);
  }
  // 2) títulos completos + variantes de titlefix (incluida la canónica de IMDb
  //    para películas: «Interstellar» cuando el usuario escribió «Interestelar»)
  add(finalTitle);
  add(originalTitle);
  for (const s of ((fix && fix.variants) || [])) add(s);
  // 3) sinónimos de AniList (español/inglés primero — es lo que usan los sitios latinos)
  if (fix && fix.anilist) {
    const syns = [...(fix.anilist.synonyms || [])];
    syns.sort((a, b) => {
      const ae = /[áéíóúñ¿¡]/i.test(a) || /\b(de|del|la|el|más|viaje|capítulo)\b/i.test(a);
      const be = /[áéíóúñ¿¡]/i.test(b) || /\b(de|del|la|el|más|viaje|capítulo)\b/i.test(b);
      return (be ? 1 : 0) - (ae ? 1 : 0);
    });
    for (const s of syns) add(s);
  }
  // 4) v9 LATINO: los alias con el nombre EXACTO que usan los sitios latinos
  //    («Aquella vez que me convertí en slime», «Ataque a los Titanes»…) van
  //    como variantes de búsqueda: el buscador interno de cada sitio matchea
  //    con SU nombre, no con el romaji. (esaliases: solo nombres verificados)
  try {
    const { esAliasesFor } = require('./esaliases');
    const titles = [finalTitle, originalTitle, ...(fix && fix.variants || []), ...(fix && fix.anilist && fix.anilist.synonyms || [])];
    for (const a of esAliasesFor(fix && fix.anilist ? fix.anilist.id : null, titles)) add(a);
  } catch (_) { }
  return out.slice(0, 8);
}

module.exports = { searchEpisode, scoreSource, buildQueries, buildTitleVariants };
