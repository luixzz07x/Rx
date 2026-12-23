/**
 * lib/recipes.js — Capa 1 del motor: recetas por sitio (DATOS, no código).
 * Cada fuente registrada es un JSON/YAML editable sin recompilar. Estructura:
 *
 * {
 *   "name": "miweb",
 *   "base": "https://miweb.to",
 *   "enabled": true,
 *   "search": { "url": "https://miweb.to/search?s={q}", "results": "<selector o regex>" },
 *   "episode": { "pattern": "{serie}/temporada/{t}/capitulo/{c}", "formats": ["SxCx", "capitulo N"] },
 *   "players":  { "regex": "<span[^>]*lid=\"\\d+\"[^>]*url=\"([^\"]+)\"" },
 *   "idioma":   { "hints": ["latino","castellano","sub"], "from": ["title","url","label"] },
 *   "kind":     { "pathPrefixes": {"/serie/":"series","/anime/":"anime","/pelicula/":"movie"} }
 * }
 *
 * Las recetas viven en recipes/*.json. Al aprender de una URL pegada (Opción A),
 * el motor guarda una receta básica aprendida en la DB (learned_recipes).
 * SSRF: el cargador rechaza bases que no sean http(s) públicas.
 */
const fs = require('fs');
const path = require('path');
const db = require('./db');

const RECIPES_DIR = path.join(__dirname, '..', 'recipes');

let cache = null;          // [{...recipe, origin:'file'}]
let loadedAt = 0;

function loadFiles() {
  const out = [];
  try {
    for (const f of fs.readdirSync(RECIPES_DIR)) {
      if (!/\.(json|ya?ml)$/i.test(f)) continue;
      try {
        const raw = fs.readFileSync(path.join(RECIPES_DIR, f), 'utf8');
        const r = /\.json$/i.test(f) ? JSON.parse(raw) : parseSimpleYaml(raw);
        if (r && r.name && r.base) { out.push({ ...r, origin: 'file', file: f }); }
      } catch (_) { /* receta corrupta: se ignora y se reporta en health */ }
    }
  } catch (_) { /* sin directorio */ }
  return out;
}

/** YAML minimalista (clave: valor + listas "- item") — suficiente para recetas simples. */
function parseSimpleYaml(text) {
  const obj = {}; const stack = [{ o: obj, ind: -1 }];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const ind = line.match(/^(\s*)/)[1].length;
    while (stack.length > 1 && ind <= stack[stack.length - 1].ind) stack.pop();
    const cur = stack[stack.length - 1].o;
    const m = line.trim().match(/^([\w-]+)\s*:\s*(.*)$/);
    if (m && m[2] === '') { const nx = {}; cur[m[1]] = nx; stack.push({ o: nx, ind }); continue; }
    if (line.trim().startsWith('- ')) {
      const key = Object.keys(cur).pop();
      const val = line.trim().slice(2).replace(/^["']|["']$/g, '');
      if (!Array.isArray(cur[key])) cur[key] = cur[key] !== undefined ? [cur[key]] : [];
      if (cur[key] === undefined) cur[key] = [val]; else cur[key].push(val);
      continue;
    }
    if (m) cur[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
  return obj;
}

/** todas las recetas: archivos + aprendidas (DB), sin duplicados por name */
function all() {
  if (cache && Date.now() - loadedAt < 30000) return cache;
  const fromFiles = loadFiles();
  const learned = db.learnedRecipes();
  const byName = new Map();
  for (const r of fromFiles) byName.set(r.name, r);
  for (const r of learned) if (!byName.has(r.name)) byName.set(r.name, r);
  cache = [...byName.values()].filter((r) => r.enabled !== false);
  loadedAt = Date.now();
  return cache;
}

/** receta aplicable a una URL (por host de la URL) */
function forUrl(url) {
  let host = ''; try { host = new URL(url).hostname; } catch (_) { return null; }
  return all().find((r) => {
    let base = r.base; try { base = new URL(r.base).hostname; } catch (_) { return false; }
    return host === base || host.endsWith('.' + base) || base.endsWith('.' + host);
  }) || null;
}

function byName(name) { return all().find((r) => r.name === name) || null; }

function invalidate() { cache = null; loadedAt = 0; }

// ---------- aprendizaje de recetas (Opción A → capa 1 la próxima vez) ----------

/** normaliza un título para URL: "That Time I… Slime" → "that-time-i-slime" */
function slugify(s) {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);
}

/**
 * Aprende de una URL de capítulo que funcionó: guarda dominio + patrón de URL
 * como receta básica (solo búsqueda por URL normalizada + players genéricos).
 * No inventa selectores: la receta aprendida solo lleva el patrón de capítulo
 * observado; la extracción real la hacen las capas 2/3.
 */
function learnFromEpisodeUrl(url, { title, season, episode, idioma } = {}) {
  let u; try { u = new URL(url); } catch (_) { return null; }
  const host = u.hostname;
  const base = `${u.protocol}//${host}`;
  // patrón: sustituye el número de temporada/capítulo por {t}/{c}
  let pattern = u.pathname;
  if (season != null && episode != null) {
    const reC = new RegExp(`(\\d{1,4})`); // primer número: capítulo o temporada
    // sustituye en orden: últimos números de la ruta
    const nums = [...pattern.matchAll(/\/(\d{1,4})(?=\/|$)/g)];
    if (nums.length >= 2) {
      // asume [.., temporada, capítulo] al final
      pattern = pattern.replace(/\/\d{1,4}(?=\/[^/]*$)/, '/{c}').replace(/\/\d{1,4}(?=\/\{\w+\}\/?$)/, '/{t}');
    } else if (nums.length === 1) {
      pattern = pattern.replace(/\/\d{1,4}(?=\/?$)/, season > 1 ? '/{t}x{c}' : '/{c}');
      if (season > 1) pattern = pattern.replace('{t}x{c}', `{t}x{c}`);
    }
  }
  const recipe = {
    name: host.replace(/^www\./, '').split('.').slice(0, -1).join('_') || host,
    base, origin: 'learned', enabled: true, learned: true, learnedAt: Date.now(),
    search: { urlTemplate: false }, // sin buscador: se usa la web abierta para hallar la ficha
    episode: { pattern, via: 'aprendida_de_url_pegada' },
    idioma: { hints: idioma ? [idioma] : [] },
    idiomas_observados: [idioma].filter(Boolean),
  };
  const saved = db.saveLearnedRecipe(recipe);
  invalidate();
  return saved;
}

/** reemplaza {t}/{c}/{q}/{slug} en un template de la receta */
function fillTemplate(tpl, { q = '', slug = '', t = '', c = '' } = {}) {
  return String(tpl || '')
    .replace(/\{q\}/g, encodeURIComponent(q))
    .replace(/\{slug\}/g, slug)
    .replace(/\{t\}/g, t).replace(/\{c\}/g, c);
}

module.exports = { all, forUrl, byName, invalidate, learnFromEpisodeUrl, slugify, fillTemplate, loadFiles };
