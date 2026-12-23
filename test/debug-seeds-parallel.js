#!/usr/bin/env node
/**
 * test/debug-seeds-parallel.js — reproduce el pipeline del engine (28 semillas
 * EN PARALELO con las mismas variantes) y traza por qué pelisplushd no reporta.
 */
const discovery = require('../lib/discovery');
const { fixTitle } = require('../lib/titlefix');
const { wantedFromFix } = require('../lib/match');
const catalog = require('../lib/catalog');
const { fetchUrl } = require('../lib/fetcher');

(async () => {
  const title = process.argv[2] || 'Dragon Ball Super';
  const fix = await fixTitle(title, 'anime');
  const w = wantedFromFix(fix, fix.corregido, title);
  // las mismas variantes que buildTitleVariants
  const words = title.split(/\s+/).filter((x) => x.length >= 4);
  words.sort((a, b) => b.length - a.length);
  const variants = [words[0], title, 'Dragonball Super'].filter(Boolean);

  console.log('variantes:', JSON.stringify(variants), '· wanted:', w.titles.length, 'títulos');
  const t0 = Date.now();

  const seeds = catalog.seedUrls();
  const done = new Set();
  const iv = setInterval(() => {
    if (done.size) console.log(`  [+${Math.round((Date.now() - t0) / 1000)}s] reportadas ${done.size}/28:`, [...done].slice(-3).join(', '));
    if (done.size >= seeds.length || Date.now() - t0 > 130000) clearInterval(iv);
  }, 15000);

  const rs = await Promise.allSettled(seeds.map(async (tpl) => {
    const t1 = Date.now();
    try {
      const r = await discovery.discoverSiteSearch(tpl, { title, variants, season: 1, episode: 1, idioma: 'latino', isMovie: false, wanted: w, anilistId: fix.anilist ? fix.anilist.id : null });
      done.add(tpl.replace(/https?:\/\//, '').split('/')[0]);
      return { tpl, ok: r.ok, motivo: r.motivo, ms: Date.now() - t1, ficha: r.ficha, videos: (r.sources || []).length };
    } catch (e) {
      done.add('ERR:' + tpl.slice(8, 25));
      return { tpl, ok: false, motivo: 'ex:' + e.message, ms: Date.now() - t1 };
    }
  }));

  clearInterval(iv);
  console.log(`\n== RESULTADO a los ${Math.round((Date.now() - t0) / 1000)}s ==`);
  for (const r of rs) {
    const v = r.value;
    if (!v) continue;
    const host = v.tpl.replace(/https?:\/\//, '').split('/')[0];
    if (/pelisplushd/.test(host) || v.ok || v.videos) {
      console.log(`  ${host.padEnd(24)} ok:${String(v.ok).padEnd(6)} videos:${v.videos} · ${v.motivo || 'ganó'} · ${v.ms}ms · ${String(v.ficha || '').slice(0, 60)}`);
    }
  }
  process.exit(0);
})();
