#!/usr/bin/env node
// debug-recipe.js — reproduce runRecipe(pelisplus) paso a paso contra el sitio real
const recipes = require('../lib/recipes');
const parse = require('../lib/parse');
const { fetchUrl } = require('../lib/fetcher');
const engine = require('../lib/engine');

(async () => {
  const r = recipes.byName('pelisplus');
  console.log('receta:', r.name, 'search.url:', r.search.url, 'selector:', r.search.resultsSelector || '(ninguno)');
  const title = 'Dragon Ball Super: Beerus';
  const season = 1, episode = 1;

  // paso b) buscador del sitio
  const su = r.search.url.replace('{q}', encodeURIComponent(title));
  console.log('\n[1] GET', su);
  const page = await fetchUrl(su, { timeoutMs: 12000 });
  console.log('    ok:', page.ok, 'status:', page.status, 'bytes:', page.size, 'via:', page.via || 'undici');
  if (!page.ok) process.exit(1);
  const $ = parse.load(page.body.toString('utf8'));
  const base = r.base.replace(/\/+$/, '');

  // recipeResultLinks tal como en engine.js
  const out = [];
  const seen = new Set();
  if (r.search && r.search.resultsSelector) {
    try {
      $(r.search.resultsSelector).each((_, el) => {
        const href = $(el).attr('href') || $(el).find('a[href]').first().attr('href');
        if (!href) return;
        let abs; try { abs = new URL(href, base + '/').href; } catch (_) { return; }
        if (!abs.startsWith(base) || seen.has(abs)) return;
        seen.add(abs);
        out.push({ url: abs, text: $(el).text().trim().slice(0, 100) });
      });
    } catch (e) { console.log('    selector error:', e.message); }
  }
  if (!out.length) {
    const heuristic = parse.findContentLinks($, base).slice(0, 12).map((l) => ({ url: l.url, text: l.text }));
    out.push(...heuristic);
  }
  console.log('    links:', out.length);
  out.slice(0, 5).forEach((l) => console.log('     ·', l.url, '|', l.text.slice(0, 40)));

  // por cada link: fetch ficha y recipeFindEpisode
  for (const cand of out.slice(0, 4)) {
    console.log('\n[2] FICHA', cand.url);
    const ep = await fetchUrl(cand.url, { timeoutMs: 12000 });
    if (!ep.ok) { console.log('    ficha no accesible', ep.status); continue; }
    const ehtml = ep.body.toString('utf8');
    console.log('    bytes:', ehtml.length);
    // reproducir recipeFindEpisode con patrones
    const pats = [];
    if (r.episode && r.episode.pattern) pats.push(r.episode.pattern);
    pats.push('{serie}/temporada/{t}/capitulo/{c}', '{serie}/season/{t}/episode/{c}', '{serie}/{c}');
    let seriePath = '';
    try { seriePath = new URL(cand.url).pathname.replace(/\/+$/, ''); } catch (_) { }
    console.log('    seriePath:', seriePath);
    let found = null;
    for (const p of pats) {
      const t = p.replace(/\{serie\}/g, seriePath).replace(/\{t\}/g, String(season)).replace(/\{c\}/g, String(episode));
      let abs = null;
      try { abs = new URL(t, cand.url).href; } catch (_) { continue; }
      if (!/\d/.test(abs)) continue;
      const cond1 = ehtml.includes(seriePath);
      const cond2 = ehtml.includes(t.replace(/^\//, '')) || ehtml.includes(t);
      console.log(`    patrón "${p}" → ${abs} · includes seriePath=${cond1} · includes patrón=${cond2}`);
      if (cond1 && cond2 && !found) found = abs;
    }
    const re = new RegExp(`temporada\\/${season}[^a-z0-9]{0,3}cap(?:itulo)?\\/${episode}`, 'i');
    const m = ehtml.match(re);
    console.log('    regex directa:', m ? m[0] : 'no match');
    if (found) { console.log('    ✓ EPISODIO ENCONTRADO:', found); break; }
  }
})();
