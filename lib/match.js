/**
 * lib/match.js — JUEZ ANTI-CONFUSIÓN v7.1 (pedido explícito del usuario).
 *
 * «Dragón Ball Super NO es lo mismo que Dragón Ball Super: Beerus» pero
 * «Frieren» SÍ es «Sousou no Frieren». Reglas verificadas contra AniList
 * (2026-12-22: DBS=21175, DBS:Beerus=206814, DBS:Broly=101302 son fichas
 * distintas; Sousou no Frieren=154587 tiene «Frieren: Más allá del final del
 * viaje» como sinónimo oficial).
 *
 * veredicto(texto_candidato, entrada_buscada) →
 *   'confirmado'  el texto ES un título/sinónimo oficial de la entrada
 *   'probable'   misma bolsa de palabras de contenido (fuzzy por palabra)
 *   'distinto'   hay palabra de contenido que sobra o falta (otro anime)
 *
 * Para películas (sin AniList) se usa la misma bolsa contra el título del
 * usuario + el canónico de IMDb («Interestelar» ↔ «Interstellar» pasan por
 * cercanía Levenshtein; «Beerus» vs «Super» NO pasa porque no se parecen).
 */
const { norm } = require('./titlefix');

// palabras que no distinguen animes (artículos, partículas, genéricos del sitio)
// v9: + «episodio/episode» (los H1 de los sitios hentai lo llevan pegado al
// título) y la marca del sitio — medidos en títulos reales de hentaila
const STOP = new Set(['the', 'a', 'an', 'no', 'ni', 'wo', 'wa', 'de', 'del', 'la', 'el', 'los', 'las', 'un', 'una', 'en', 'online', 'hd', 'ver', 'gratis', 'sub', 'espanol', 'espanol', 'latino', 'castellano', 'serie', 'series', 'pelicula', 'peliculas', 'anime', 'temporada', 'capitulo', 'episodio', 'episode', 'ova', 'ona', 'tv', 'movie', 'special', 'movie', 'of', 'and', 'to', 'ii', 'part', 'hentaila', 'hentai']);

/** palabras de contenido de un texto (normalizadas, sin stopwords).
 *  v7.1: len ≥ 1 — «Z» (Dragon Ball Z) es palabra de contenido real; el
 *  filtro >1 la tiraba y «Z» pasaba como «Super» (fix del caso 18). */
function contentWords(s) {
  return norm(s).split(' ').filter((w) => w.length > 0 && !STOP.has(w));
}

/** igualdad fuzzy de palabra (Levenshtein tolerante: «interestelar»≈«interstellar») */
function wordClose(w1, w2) {
  if (w1 === w2) return true;
  if (w1.length >= 5 && w2.length >= 5) {
    const maxDist = Math.max(2, Math.floor(Math.max(w1.length, w2.length) * 0.25));
    return levenshtein(w1, w2) <= maxDist;
  }
  return false;
}

function levenshtein(s1, s2) {
  const a = String(s1); const b = String(s2);
  if (a === b) return 0;
  const m = a.length; const n = b.length;
  if (!m || !n) return Math.max(m, n);
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  let cur = new Array(n + 1);
  for (let i = 1; i <= m; i++) {
    cur[0] = i;
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    const tmp = prev; prev = cur; cur = tmp;
  }
  return prev[n];
}

/** limpia el nombre de una ficha de sitio: quita etiquetas de tipo («Serie»,
 *  «Película»), ratings («8.2/10»), años y saltos — lo que deja es el título
 *  puro que el juez puede comparar (fix real medido contra pelisplushd:
 *  las cards llegan como «Serie \n\n Dragon Ball Super\n 8.2/10»). */
function cleanCardName(s) {
  return String(s || '')
    .replace(/\s+/g, ' ')
    .replace(/\b(serie|series|anime|pelicula|peliculas|peli|movie|dorama|drama|especial|ova|ona)\b\s*[:\-]?\s*/gi, ' ')
    .replace(/\b\d+(\.\d+)?\s*\/\s*10\b/gi, ' ')
    .replace(/\b\d+(\.\d+)?\s*\/\s*\d+\b/gi, ' ')   // «8.2/1», «9/10», «temporada 2/12»…
    .replace(/\b\d{4}\b/g, ' ')
    .replace(/\s*\b\d+(\.\d+)?\b\s*/g, ' ')          // números sueltos que sobran del rating
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * wanted = { titles: [romaji, english, native, *synonyms] } (de AniList o del
 * usuario+IMDb). Juzga si un texto (ficha de sitio, título de página…) habla
 * del MISMO anime/película.
 */
function veredicto(text, wanted) {
  const t = norm(cleanCardName(text));
  if (!t || !wanted || !wanted.titles || !wanted.titles.length) return 'distinto';
  const wantedNorm = wanted.titles.map(norm).filter(Boolean);

  // 1) el texto ES un título/sinónimo oficial (aquí viven los sinónimos
  //    legítimos: «Frieren: Más allá del final del viaje» ES sinónimo de
  //    Sousou no Frieren; «DBS Beerus» NO es sinónimo de DBS)
  if (wantedNorm.includes(t)) return 'confirmado';

  // 2) bolsa de palabras de contenido IDÉNTICA en ambas direcciones con
  //    igualdad fuzzy por palabra. «Sousou no Frieren» ↔ «Frieren»:
  //    {frieren} ⊆ {sousou, frieren} pero falta «sousou» al otro lado →
  //    NO pasa por aquí (correcto: pasa por la regla 1, es el romaji).
  //    «Dragon Ball Super» ↔ «Dragon Ball Super: Beerus»: sobra «beerus» →
  //    DISTINTO. «Interestelar» ↔ «Interstellar»: cercanas → mismo.
  const tw = contentWords(t);   // OJO: bolsa de la ficha LIMPIA (t), no del
  if (!tw.length) return 'distinto';   // texto crudo — el rating «8.5/10» dejaba
                                        // un «10» que rompía la regla 3b
  for (const w of wantedNorm) {
    const ww = contentWords(w);
    if (!ww.length) continue;
    const aToB = tw.every((x) => ww.some((y) => wordClose(x, y)));
    const bToA = ww.every((x) => tw.some((y) => wordClose(x, y)));
    if (aToB && bToA) return 'probable';
  }

  // 3) uno contiene al otro + palabras extra de contenido → fichas DISTINTAS
  //    (en AMBAS direcciones: pidió «DBS» y la ficha es «DBS: Beerus» sobra
  //    beerus; pidió «DBS: Beerus» y la ficha es «DBS» falta beerus — ambas
  //    son animes distintos). Es la regla que separa la familia Dragon Ball.
  for (const w of wantedNorm) {
    if (t !== w && (t.includes(w) || w.includes(t))) {
      const extras = t.includes(w)
        ? tw.filter((x) => !contentWords(w).some((y) => wordClose(x, y)))        // sobran en la ficha
        : contentWords(w).filter((x) => !tw.some((y) => wordClose(x, y)));       // faltan en la ficha
      if (extras.length) return 'distinto';
    }
  }

  // 3b) v7.1 (fix «Dragon Ball Daima» aceptado como «Dragon Ball Super»):
  //     CAMBIO de palabra de contenido = otro anime. Vale con la MAYORÍA del
  //     resto emparejada (ratio ≥0.5, sin exigir mismo nº de palabras: Daima
  //     {dragon,ball,daima} vs Beerus {dragon,ball,super,beerus} empareja
  //     2/4=0.5 y daima↔super/beerus no se parecen → distinto). Las
  //     traducciones completas («Aquella vez que me convertí en Slime» vs
  //     «That Time I Got Reincarnated as a Slime») emparejan 1/6=0.17 y NO
  //     disparan esta regla: pasan a la 4 como probable.
  for (const w of wantedNorm) {
    const ww = contentWords(w);
    if (ww.length < 2) continue;
    const matched = tw.filter((x) => ww.some((y) => wordClose(x, y))).length;
    const ratio = matched / Math.max(1, ww.length);
    if (ratio < 0.5) continue;
    const noMatchFicha = tw.filter((x) => !ww.some((y) => wordClose(x, y)));
    const noMatchTitulo = ww.filter((x) => !tw.some((y) => wordClose(x, y)));
    if (noMatchFicha.length && noMatchTitulo.length) return 'distinto';
  }

  // 4) nada claro: si comparte AL MENOS la mitad de las palabras de contenido
  //    con algún título, es «probable»; si no, «distinto».
  let best = 0;
  for (const w of wantedNorm) {
    const ww = contentWords(w);
    if (!ww.length) continue;
    const hit = tw.filter((x) => ww.some((y) => wordClose(x, y))).length;
    best = Math.max(best, Math.min(hit / ww.length, hit / Math.max(1, tw.length)));
  }
  return best >= 0.5 ? 'probable' : 'distinto';
}

/** construye wanted desde fixTitle (anilist) o usuario+imdb (películas) */
function wantedFromFix(fix, finalTitle, originalTitle) {
  const titles = [];
  const add = (s) => { const v = String(s || '').trim(); if (v && !titles.includes(v)) titles.push(v); };
  add(finalTitle); add(originalTitle);
  if (fix && fix.anilist) {
    add(fix.anilist.title);
    if (fix.anilist.native) add(fix.anilist.native);
    for (const s of fix.anilist.synonyms || []) add(s);
  }
  for (const s of (fix && fix.variants) || []) add(s);
  // v7.1: alias en español que usan los SITIOS LATINOS (AniList no los lista;
  //  verificado: pelisplushd publica «Aquella vez que me convertí en Slime»)
  const { esAliasesFor } = require('./esaliases');
  const anilistId = fix && fix.anilist ? fix.anilist.id : null;
  for (const a of esAliasesFor(anilistId, titles)) add(a);
  return { titles, anilistId };
}

module.exports = { veredicto, wantedFromFix, cleanCardName, contentWords, wordClose, levenshtein };
