/**
 * lib/titlefix.js — corrección de títulos (pedido explícito del usuario):
 * corrige typos ("tensei shitara datta slime") usando el buscador fuzzy de AniList
 * y genera variantes para buscadores de sitios (con guiones, sin artículos).
 * Nivel de confianza por paso: si AniList fuzzy responde con match claro lo
 * declaramos "confirmado"; si no, devolvemos la mejor variante como "probable".
 */
const { postJson, getJson } = require('./fetcher');

const norm = (s) => (s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();

// sinónimos conocidos de romanización/alias (no inventa: son alias oficiales de AniList,
// transliteraciones estándar o el título con el que el sitio latino lo publica —
// verificado 2026-12-21 en pelisplushd: "Aquella vez que me convertí en Slime")
const KNOWN_ALIASES = {
  'tensei shitara datta slime': ['tensei shitara slime datta ken', 'that time i got reincarnated as a slime', 'aquella vez que me convertí en slime'],
  'tensura': ['tensei shitara slime datta ken', 'aquella vez que me convertí en slime'],
  'rent a girlfriend': ['kanojo okarishimasu', 'rent a girlfriend', 'kanojo, okarishimasu'],
  'rent a novia': ['rent a girlfriend', 'kanojo okarishimasu'],
};

async function anilistFuzzy(q) {
  // Page(search:) es fuzzy de verdad: "tensei shitara datta slime" → Tensura
  const query = `query ($q: String) { Page(perPage: 5) { media(search: $q, type: ANIME) { id title { romaji english native } synonyms episodes seasonYear } } }`;
  const r = await postJson('https://graphql.anilist.co', { query, variables: { q } }, { timeoutMs: 9000 });
  if (r.ok && r.json && r.json.data && r.json.data.Page) return r.json.data.Page.media;
  return [];
}

/**
 * Corrige y expande un título de usuario.
 * v6.0: kind='movie'|'series'|'drama' → SIN AniList fuzzy (era el bug que
 * «cambiaba el nombre de la película»); solo variantes para buscadores.
 * Devuelve { original, corregido?, confianza, via, variants[], anilist? }.
 */
async function fixTitle(userTitle, kind) {
  const out = { original: userTitle, confianza: 'sin_confirmar', via: 'sin_corregir', variants: [] };
  const q = norm(userTitle);
  if (!q) return out;

  // películas/series: NO fuzzy de AniList (el usuario tiene razón: cambia el título)
  if (kind === 'movie' || kind === 'series' || kind === 'drama') {
    out.confianza = 'sin_corregir';
    const base = userTitle;
    const vset = new Set([base, base.replace(/\s+/g, '-'), norm(base).replace(/\s+/g, '-')]);
    out.variants = [...vset].filter(Boolean).slice(0, 6);
    // v7: título canónico vía IMDb suggest (sin clave, ~100 ms). Los sitios
    // latinos suelen indexar la película por su título original en inglés
    // («Interstellar», no «Interestelar»). NO corrige el título del usuario:
    // solo añade la variante de búsqueda.
    try {
      const t = norm(base).replace(/\s+/g, '_');
      if (t) {
        const r = await getJson(`https://v2.sg.media-imdb.com/suggestion/${t.charAt(0)}/${encodeURIComponent(t)}.json`, { timeoutMs: 6000 });
        if (r.ok && r.json && Array.isArray(r.json.d) && r.json.length !== 0 && r.json.d.length) {
          const canonical = String((r.json.d[0] || {}).l || '').trim();
          if (canonical && norm(canonical) !== norm(base)) {
            out.variants.push(canonical);
            out.via = 'sin_corregir+variante_imdb';
          }
        }
      }
    } catch (_) { /* best-effort: la variante es opcional */ }
    return out;
  }

  // 1) alias conocido
  const aliasHit = KNOWN_ALIASES[q];
  if (aliasHit) { out.corregido = aliasHit[0]; out.confianza = 'confirmado'; out.via = 'alias_conocido'; out.variants = aliasHit.slice(1); }

  // 2) AniList fuzzy (siempre, para confirmar o corregir)
  let media = [];
  try { media = await anilistFuzzy(userTitle); } catch (_) { /* se registra en cobertura */ }
  if (media.length) {
    const best = media[0];
    const titleMain = best.title.romaji || best.title.english || best.title.native;
    // coincidencia fuerte: el título normalizado del usuario está contenido (o viceversa) o hay sinónimo
    const cand = [titleMain, best.title.english, best.title.native, ...(best.synonyms || [])].map(norm).filter(Boolean);
    const strong = cand.some((c) => c === q || c.includes(q) || q.includes(c)) || q.split(' ').filter((w) => w.length > 3).every((w) => cand.some((c) => c.includes(w)));
    if (strong) {
      out.anilist = { id: best.id, title: titleMain, native: best.title.native, synonyms: best.synonyms || [], episodes: best.episodes, year: best.seasonYear, corrected: titleMain.toLowerCase() !== q };
      if (out.via === 'sin_corregir' || out.confianza !== 'confirmado') {
        out.corregido = titleMain;
        out.confianza = 'confirmado';
        out.via = 'anilist_fuzzy';
      }
    } else if (!out.corregido) {
      // match débil: lo proponemos como probable, sin afirmar
      out.corregido = titleMain;
      out.confianza = 'probable';
      out.via = 'anilist_fuzzy_debil';
    }
  }

  // 3) variantes de búsqueda para sitios (verificado: PelisPlus no halla títulos con espacios)
  // fusiona: base + alias conocidos (incluida la variante española del sitio) + synonyms de AniList.
  // Ordena por utilidad: español/inglés primero (los que el sitio indexa), resto al final.
  const base = out.corregido || userTitle;
  const vset = new Set([base, base.replace(/\s+/g, '-'), norm(base).replace(/\s+/g, '-')]);
  (out.variants || []).forEach((s) => { vset.add(s); vset.add(s.replace(/\s+/g, '-')); });
  (out.anilist && out.anilist.synonyms || []).forEach((s) => { vset.add(s); vset.add(s.replace(/\s+/g, '-')); });
  const esEn = (s) => /[a-zá-úñ ]/i.test(s) && !/[\u3000-\u9fff\u0e00-\u0e7f\u3040-\u30ff]/.test(s);
  const plain = [...vset].filter((s) => esEn(s));
  const exotic = [...vset].filter((s) => !esEn(s));
  out.variants = [...plain, ...exotic.slice(0, 2)].filter(Boolean).slice(0, 8);

  return out;
}

module.exports = { fixTitle, norm, anilistFuzzy, KNOWN_ALIASES };
