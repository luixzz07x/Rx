/**
 * lib/esaliases.js — traducciones ES↔EN/romaji que usan los SITIOS LATINOS
 * para títulos populares de anime. AniList solo trae sinónimos oficiales
 * (inglés/francés/alemán…), pero los sitios latinos publican con su propio
 * nombre en español y el juez anti-confusión los acepta gracias a esta tabla
 * (se carga sola en match.wantedFromFix; keys = AniList ID o título norm).
 *
 * Regla: SOLO nombres reales verificados en los sitios latinos (pelisplushd,
 * monoschinos, animeyt…). Nada inventado. Al encontrar un alias, se une al
 * wanted para que veredicto() lo trate como sinónimo oficial.
 */
const { norm } = require('./titlefix');

// por AniList ID (estable aunque cambie el título)
const BY_ANILIST_ID = {
  // Tensei Shitara Slime Datta Ken (TenSura)
  101290: ['aquella vez que me converti en slime', 'aquella vez que me converti en slime tensura', 'tensei shitara slime datta ken'],
  // Sousou no Frieren
  154587: ['frieren mas alla del final del viaje', 'frieren y la jornada al final'],
  // Dragon Ball Super
  21175: ['dragon ball super'],
  // Shingeki no Kyojin
  16498: ['ataque a los titanes', 'ataque de los titanes', 'shingeki no kyojin'],
  // Kimetsu no Yaiba
  101922: ['guardianes de la noche', 'kimetsu no yaiba', 'matar a los demonios'],
  // Jujutsu Kaisen
  101517: ['jujutsu kaisen', 'hechicero de guerra'],
  // Boku no Hero Academia
  31964: ['mi hero academia', 'boku no hero academia', 'mi academia de heroes'],
  // One Punch Man
  20958: ['one punch man', 'un golpe man'],
  // Naruto Shippuden
  20: ['naruto shippuden'],
  // Steins;Gate
  9253: ['steins gate', ['la puerta de steins']],
};

// por título normalizado (fallback si no hay ID)
const BY_TITLE = {
  'that time i got reincarnated as a slime': ['aquella vez que me converti en slime'],
  'tensei shitara slime datta ken': ['aquella vez que me converti en slime'],
  'sousou no frieren': ['frieren mas alla del final del viaje'],
  'frieren beyond journey s end': ['frieren mas alla del final del viaje'],
};

/** alias en español para un anime (por AniList ID o título normalizado).
 *  v9.3: se fusiona el DICCIONARIO LATINO del servidor ANIMAX 2.2.0
 *  (seed/dicc-latin.json, 273 equivalencias verificadas): «ataque a los
 *  titanes»→shingeki no kyojin, «los caballeros del zodiaco»→saint seiya,
 *  incluso personajes («tanjiro»→kimetsu no yaiba). El usuario busca en
 *  español; los sitios indexan por romaji/inglés: este diccionario une
 *  ambos mundos (base gana en colisión de clave). */
function esAliasesFor(anilistId, titles) {
  const out = new Set();
  if (anilistId && BY_ANILIST_ID[anilistId]) for (const a of BY_ANILIST_ID[anilistId]) out.add(a);
  for (const t of titles || []) {
    const n = norm(t);
    if (BY_TITLE[n]) for (const a of BY_TITLE[n]) out.add(a);
  }
  return [...out];
}

// cargar y fusionar el diccionario ANIMAX (best-effort: sin él todo sigue)
try {
  const fs = require('fs');
  const path = require('path');
  const DICC = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'seed', 'dicc-latin.json'), 'utf8'));
  let fusionadas = 0;
  for (const [k, v] of Object.entries(DICC)) {
    const key = norm(k);
    if (!key) continue;
    if (!BY_TITLE[key]) { BY_TITLE[key] = Array.isArray(v) ? v : [v]; fusionadas++; }
  }
  // expone el diccionario fusionado para diagnóstico
  esAliasesFor.dicc = fusionadas;
} catch (_) { /* sin diccionario: la tabla base sigue */ }

module.exports = { esAliasesFor };
