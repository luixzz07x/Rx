#!/usr/bin/env node
// debug: cadena completa de la receta pelisplus para DB Super Beerus 1x1
const recipes = require('../lib/recipes');
const parse = require('../lib/parse');
const { fetchUrl } = require('../lib/fetcher');
const hosts = require('../connectors/hosts');

(async () => {
  const r = recipes.byName('pelisplus');
  const base = r.base.replace(/\/+$/, '');

  // 1) search
  const su = r.search.url.replace('{q}', encodeURIComponent('Dragon Ball Super: Beerus'));
  const page = await fetchUrl(su, { timeoutMs: 12000 });
  console.log('[1] search:', page.ok ? 'OK' : 'FALLA ' + page.status);
  if (!page.ok) process.exit(1);
  const $ = parse.load(page.text);
  const links = [];
  $(r.search.resultsSelector).each((_, el) => {
    const href = $(el).attr('href');
    if (href && !links.includes(href)) links.push(href);
  });
  console.log('[2] links:', links.slice(0, 5));

  // 2) ficha
  const fichaUrl = new URL(links.find((l) => l.includes('beerus')) || links[0], base + '/').href;
  console.log('[3] ficha:', fichaUrl);
  const ficha = await fetchUrl(fichaUrl, { timeoutMs: 12000 });
  console.log('[4] ficha fetch:', ficha.ok ? 'OK' : 'FALLA ' + ficha.status);
  if (!ficha.ok) process.exit(1);
  const epUrl = fichaUrl.replace(/\/+$/, '') + '/temporada/1/capitulo/1';
  const has = ficha.text.includes('/temporada/1/capitulo/1');
  console.log('[5] ficha incluye episodio 1x1:', has);

  // 3) página del capítulo
  const ep = await fetchUrl(epUrl, { timeoutMs: 12000 });
  console.log('[6] página capítulo:', ep.ok ? 'OK' : 'FALLA ' + ep.status);
  if (!ep.ok) process.exit(1);
  const $$ = parse.load(ep.text);
  const players = [];
  $$('span[lid][url]').each((_, el) => players.push($$(el).attr('url')));
  console.log('[7] players:', players);

  // 4) resolver el primer player
  for (const p of players.slice(0, 2)) {
    let host = '';
    try { host = new URL(p).hostname; } catch (_) { continue; }
    console.log('[8] resolviendo', host, '…');
    const res = await hosts.resolve(host, p);
    console.log('    →', res.ok ? '✓ ' + String(res.url).slice(0, 70) : '✗ ' + res.motivo);
  }
})();
