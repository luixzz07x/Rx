/**
 * lib/episodes.js — entendimiento de formatos de capítulo.
 * «capítulo 5», «ep 05», «S1E5», «1x5», «cap 5», numeración por temporada o
 * absoluta. Devuelve todos los matches con el formato detectado; nunca adivina
 * cuál es el bueno: el llamador valida la página.
 */
const EP_PATTERNS = [
  // SxxExx / S1E5 / s01e05
  { re: /(?:^|[^a-z0-9])s(\d{1,2})\s?[e-]\s?(\d{1,4})(?:[^0-9]|$)/i, season: 1, ep: 2, fmt: 'SxE' },
  // 1x5 / 1x05 — cuidado: no confundir con fechas ni resoluciones; exige separador de palabra tras el número
  { re: /(?:^|[^a-z0-9])(\d{1,2})x(\d{1,3})(?:[^0-9]|$)/, season: 1, ep: 2, fmt: 'TxC' },
  // temporada N capitulo M / temporada N capítulo M / temporada/2/capitulo/3
  { re: /temporada[\/\s]*(\d{1,2})[^0-9]{0,3}cap(?:itulo|itulo|[ií]tulo)?[^0-9]{0,3}(\d{1,4})(?:[^0-9]|$)/i, season: 1, ep: 2, fmt: 'temporada-capitulo' },
  // capitulo 5 / capítulo 5 / cap 5 / ep 5 / episode 5 / episodio 5
  { re: /(?:cap(?:itul|ítulo|ulo)?|ep(?:isodio|isode)?)\.?\s*\.?\s*(\d{1,4})(?:[^0-9]|$)/i, season: 0, ep: 1, fmt: 'capitulo' },
  // /5 al final de una RUTA
  { re: /\/(\d{1,4})\/?$/, season: 0, ep: 1, fmt: 'url-final', url: true },
];

/**
 * Dados temporada+capítulo pedidos y un texto (título de página, URL, label),
 * dice si el texto corresponde a ese capítulo. soporta numeración absoluta:
 * si el sitio usa absoluta (anime) y season>1, el capítulo absoluto puede
 * ser distinto — se devuelve también absoluteMatch para que el llamador decida.
 */
function matchEpisode(text, { season, episode, totalPrevEps }) {
  const s = String(text || '');
  for (const p of EP_PATTERNS) {
    if (p.url && !/^https?:|^\//.test(s)) continue; // patrón de URL solo contra rutas/URLs
    const m = s.match(p.re);
    if (!m) continue;
    const ep = parseInt(m[p.ep], 10);
    const se = p.season ? parseInt(m[p.season], 10) : null;
    if (p.season && se === season && ep === episode) return { match: true, fmt: p.fmt, season: se, episode: ep, absolute: false };
    if (p.season && se !== season) {
      // ¿numeración absoluta? cap S2E5 con totalPrevEps=12 → episodio 17
      if (totalPrevEps && ep === (season - 1) * totalPrevEps + episode) return { match: true, fmt: p.fmt + '+absoluta', season: se, episode: ep, absolute: true };
      continue;
    }
    if (!p.season && ep === episode) return { match: true, fmt: p.fmt, season: null, episode: ep, absolute: false };
    if (!p.season && totalPrevEps && ep === (season - 1) * totalPrevEps + episode) return { match: true, fmt: p.fmt + '+absoluta', season: null, episode: ep, absolute: true };
  }
  return { match: false };
}

/** extrae temporada/capítulo de un texto, sea cual sea el formato */
function parseEpisodeRef(text) {
  const s = String(text || '');
  // rutas con temporada/N/capitulo|M primero (más específico), luego el resto
  const path = s.match(/temporada\/(\d{1,2})\/cap(?:itulo|itulo)?\/(\d{1,4})/i);
  if (path) return { season: parseInt(path[1], 10), episode: parseInt(path[2], 10), fmt: 'temporada-capitulo', absolute: false };
  for (const p of EP_PATTERNS) {
    if (p.url && !/^https?:|^\//.test(s)) continue;
    const m = s.match(p.re);
    if (!m) continue;
    if (!p.season) {
      return { season: 1, episode: parseInt(m[p.ep], 10), fmt: p.fmt, absolute: p.fmt === 'url-final' };
    }
    return {
      season: parseInt(m[p.season], 10),
      episode: parseInt(m[p.ep], 10),
      fmt: p.fmt, absolute: false,
    };
  }
  return null;
}

/** genera variantes de consulta de un capítulo para buscadores */
function queryVariants(title, season, episode) {
  const t = String(title || '').trim();
  return [
    `${t} temporada ${season} capítulo ${episode}`,
    `${t} ${season}x${episode}`,
    `${t} S${season}E${episode}`,
    `${t} episodio ${episode}`,
    season === 1 ? `${t} capítulo ${episode}` : null,
  ].filter(Boolean);
}

module.exports = { matchEpisode, parseEpisodeRef, queryVariants, EP_PATTERNS };
