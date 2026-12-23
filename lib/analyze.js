/**
 * lib/analyze.js — Opción A: analizar URLs pegadas (v3.0 sobre cheerio).
 * Flujo por URL:
 *   1. clasificar (media directo / manifiesto / embed / página)
 *   2. media/manifiesto → validar (solo lo validado llega al reproductor)
 *   3. embed → capa 4 por host; si es solo_web → puente móvil (capa 3)
 *   4. página → receta del sitio (capa 1) → genérico (capa 2)
 *   5. aprender: dominio + patrón de capítulo → receta básica para la próxima
 * Cada resultado dice qué paso falló y por qué. Nada de "se analizó" a ciegas.
 */
const { fetchUrl } = require('./fetcher');
const { validateMedia, kindOfUrl } = require('./validate');
const generic = require('./generic');
const parse = require('./parse');
const hosts = require('../connectors/hosts');
const recipes = require('./recipes');
const episodes = require('./episodes');

async function analyzeOne(url, { idioma = 'latino', season = null, episode = null } = {}) {
  const item = { url, estado: 'invalida', pasos: [] };
  if (!/^https?:\/\//i.test(url)) { item.motivo = 'no_es_http'; return item; }
  let u; try { u = new URL(url); } catch (_) { item.motivo = 'url_invalida'; return item; }
  item.host = u.hostname;
  item.kind = kindOfUrl(url);

  try {
    // ---- 1) media directo / manifiesto ----
    if (item.kind === 'manifiesto' || item.kind === 'media_directo') {
      const v = await validateMedia(url);
      item.pasos.push({ paso: 'validar', ok: v.estado === 'disponible', estado: v.estado, formato: v.formato });
      item.estado = v.estado === 'disponible' ? 'disponible' : v.estado;
      item.formato = v.formato; item.evidencia = v.evidencia;
      if (v.estado === 'disponible') {
        const pistas = v.formato === 'hls' && v.bodyText ? generic.idiomaDeManifiesto(v.bodyText) : [];
        item.idioma = (pistas[0] && pistas[0].idioma) || idioma;
        item.confianza_idioma = pistas.length ? pistas[0].confianza : 'sin_confirmar';
        item.media = { url, formato: v.formato, evidencia: v.evidencia };
      }
      return item;
    }

    // ---- 2) embed de host conocido (capa 4) ----
    if (item.kind === 'embed' || hosts.extractorFor(item.host) || hosts.isSoloWeb(item.host)) {
      const res = await hosts.resolve(item.host, url);
      item.pasos.push({ paso: 'capa4_host', host: item.host, ok: !!(res && res.ok), motivo: res && res.motivo, via: res && res.via });
      if (res && res.ok) {
        item.estado = 'disponible';
        item.formato = res.formato;
        item.media = { url: res.url, formato: res.formato, headers: res.headers || {}, evidencia: res.validacion };
        item.idioma = idioma; item.confianza_idioma = 'sin_confirmar';
        item.nota = 'idioma sin evidencia en el embed: etiquetado por defecto';
      } else if (res && res.known) {
        item.estado = 'solo_web';
        item.motivo = res.motivo;
      } else {
        item.estado = 'no_resuelto';
        item.motivo = (res && res.motivo) || 'host_desconocido';
      }
      return item;
    }

    // ---- 3) página: receta (capa 1) → genérico (capa 2) ----
    const rec = recipes.forUrl(url);
    if (rec) {
      item.receta = rec.name;
      const eff = rec.episode && rec.episode.url ? rec.episode.url : url;
      const page = await fetchUrl(eff, { timeoutMs: 12000 });
      if (page.ok && page.body) {
        const base = page.finalUrl || url;
        const $ = parse.load(page.body.toString('utf8'));
        const players = [];
        if (rec.players && rec.players.selector) {
          try {
            $(rec.players.selector).each((_, el) => {
              const pu = $(el).attr(rec.players.attr || 'url') || $(el).attr('href') || $(el).attr('data-url');
              if (!pu) return;
              try { players.push(new URL(pu, base).href); } catch (_) { }
            });
          } catch (_) { }
        }
        if (!players.length) players.push(...parse.findAllCandidates($, base).map((p) => p.url));
        item.pasos.push({ paso: 'receta_players', receta: rec.name, ok: players.length > 0, n: players.length });
        const media = [];
        for (const p of players.slice(0, 12)) {
          let host = ''; let abs = p;
          try { abs = new URL(p, base).href; host = new URL(abs).hostname; } catch (_) { continue; }
          const res = await hosts.resolve(host, abs);
          if (res && res.ok) media.push({ url: res.url, formato: res.formato, headers: res.headers || {}, host, evidencia: res.validacion });
          else if (res && res.known) media.push({ url: abs, formato: null, headers: {}, host, solo_web: true, motivo: res.motivo });
        }
        if (media.length) {
          item.estado = 'disponible';
          item.media_lista = media;
          item.idioma = idioma; item.confianza_idioma = 'sin_confirmar';
          item.url_final = base;
          item.pasos.push({ paso: 'capa4_players', ok: true, n: media.length });
          return item;
        }
      } else {
        item.pasos.push({ paso: 'receta_descarga', ok: false, status: page.status });
      }
    }

    // genérico (capa 2)
    const pg = await generic.analyzePage(url, { dispatcher: hosts, maxDepth: 2, timeoutMs: 12000, idiomaPedido: idioma });
    item.pasos.push({ paso: 'generico', ok: pg.ok, estado: pg.estado, media: pg.media.length, embeds: pg.embeds.length });
    if (pg.ok && (pg.media.length || pg.embeds.length)) {
      item.estado = 'disponible';
      item.url_final = pg.url;
      item.idioma = pg.idioma.idioma || null;
      item.confianza_idioma = pg.idioma.confianza_idioma;
      item.media_lista = [...pg.media, ...pg.embeds];
      const refEp = episode != null ? { season, episode } : (episodes.parseEpisodeRef(url) || {});
      if (refEp && refEp.episode) {
        const learned = recipes.learnFromEpisodeUrl(pg.url, { season: refEp.season || 1, episode: refEp.episode, idioma: pg.idioma.idioma });
        if (learned) item.receta_aprendida = learned.name;
      }
    } else {
      item.estado = pg.ok ? 'sin_media' : pg.estado;
      item.motivo = pg.ok ? 'pagina_sin_videos_reproducibles' : (pg.status ? motivoDeFetch(pg.status) : 'pagina_no_accesible');
      if (pg.ok && pg.idioma) item.idioma = pg.idioma.idioma;
    }
    return item;
  } catch (e) {
    item.estado = 'error';
    item.motivo = String(e && e.message || e).slice(0, 140);
    return item;
  }
}

/** traduce un status HTTP a motivo legible */
function motivoDeFetch(status) {
  if (status === 0) return 'dominio_bloqueado_o_inexistente';
  if (status === 403 || status === 401) return 'http_' + status + '_acceso_denegado';
  if (status === 404) return 'http_404_no_existe';
  if (status === 429) return 'http_429_demasiadas_peticiones';
  if (status === 522 || status === 503) return 'servidor_caido_http_' + status;
  if (status) return 'http_' + status;
  return 'sin_respuesta';
}

/** analiza varias URLs (máx 20), en paralelo con p-queue (concurrencia 3) */
async function analyzeUrls(urls, opts = {}) {
  const unique = [...new Set((urls || []).map((s) => String(s).trim()).filter((s) => /^https?:\/\//i.test(s)))].slice(0, 20);
  const mod = require('p-queue');
  const PQueue = mod.default || mod;
  const q = new PQueue({ concurrency: 3 });
  const results = await q.addAll(unique.map((u) => async () => analyzeOne(u, opts)));
  return results;
}

module.exports = { analyzeOne, analyzeUrls };
