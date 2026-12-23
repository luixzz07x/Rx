#!/usr/bin/env node
// debug-seed.js — paso a paso de discoverSiteSearch sobre pelisplushd
const discovery = require('../lib/discovery');

(async () => {
  const r = await discovery.discoverSiteSearch('https://ww6.pelisplushd.to/search?s=' + encodeURIComponent('Dragon Ball Super: Beerus'), {
    title: 'Dragon Ball Super: Beerus', season: 1, episode: 1, idioma: 'latino', isMovie: false,
  });
  console.log('ok:', r.ok, '· motivo:', r.motivo, '· host:', r.host);
  console.log('ficha:', r.ficha);
  console.log('capitulo:', r.capitulo);
  console.log('tried:', JSON.stringify(r.tried, null, 1).slice(0, 600));
  console.log('sources:', r.sources.length);
  r.sources.forEach((s) => console.log('  [' + (s.idioma || '?') + '/' + s.estado + '] ' + String(s.url).slice(0, 70)));

  // si no hubo suerte: descubrir la ficha a mano para ver el detalle
  if (!r.ok && r.ficha) {
    const f = await discovery.discoverPage(r.ficha, { season: 1, episode: 1, idioma: 'latino', title: 'Dragon Ball Super: Beerus' });
    console.log('\n== ficha manual ==');
    console.log('ok:', f.ok, 'tipo:', f.tipo, 'sim:', f.titleSim, 'idioma:', f.idioma);
    console.log('episodeLinks:', (f.episodeLinks || []).slice(0, 3));
    console.log('sources:', (f.sources || []).length);
    if (f.episodeLinks && f.episodeLinks.length) {
      const ep = await discovery.discoverPage(f.episodeLinks[0].url, { season: 1, episode: 1, idioma: 'latino', title: 'Dragon Ball Super: Beerus' });
      console.log('\n== capítulo manual ==');
      console.log('ok:', ep.ok, 'motivo:', ep.motivo, 'sim:', ep.titleSim, 'tipo:', ep.tipo);
      console.log('sources:', (ep.sources || []).length);
      (ep.sources || []).forEach((s) => console.log('  [' + (s.idioma || '?') + '/' + s.estado + '] ' + (s.desde || '') + ' ' + String(s.url).slice(0, 60)));
    }
  }
})().catch((e) => console.log('ERR', e.message));
