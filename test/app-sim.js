#!/usr/bin/env node
/**
 * test/app-sim.js — SIMULACIÓN EXACTA de EpisodeActivity (la app real).
 * Hace lo MISMO que ServerApi.searchEpisode + el polling de la app:
 *   1) POST /api/v1/sources/search {title, season, episode, idioma, kind}
 *   2) GET  /api/v1/sources/search/:id/events?after=N  cada 900 ms
 *   3) imprime las etapas tal como aparecen en «Preguntando a RxServer…»
 *   4) pinta los 3 resultados como los muestra la ficha del capítulo
 */
const BASE = process.env.RXPRO_BASE || 'http://127.0.0.1:8787';
const title = process.argv[2] || 'Dragon Ball Super: Beerus';
const season = +(process.argv[3] || 1);
const episode = +(process.argv[4] || 1);
const idioma = process.argv[5] || 'latino';
const kind = process.argv[6] || 'anime';

const ETAPAS = {
  corrigiendo_titulo: 'Corrigiendo título…',
  indice_aprendido: 'Consultando enlaces aprendidos de tu celular…',
  semillas_y_web: 'Buscando en los sitios de anime y toda la web…',
  busqueda_web_abierta: 'Buscando en toda la web abierta…',
};

function prettySource(s) {
  const lang = s.idioma === 'latino' ? 'Español latino' : s.idioma === 'sub' ? 'Subtitulado' : (s.idioma || 'Sin confirmar');
  const fmt = (s.formato || '?').toUpperCase();
  const host = s.host || '';
  return `${lang} · ${fmt} · ${host}`;
}

(async () => {
  console.log(`\n┌─────────────────────────────────────────────────────`);
  console.log(`│ RXPRO APP SIM — como EpisodeActivity en tu teléfono`);
  console.log(`│ ${title} ${season}x${episode} · idioma: ${idioma} · kind: ${kind}`);
  console.log(`└─────────────────────────────────────────────────────\n`);

  // 1) lanzar búsqueda
  const r1 = await fetch(`${BASE}/api/v1/sources/search`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title, season, episode, idioma, kind, serverTag: 'simulacion' }),
  });
  if (!r1.ok) { console.log('✗ el servidor rechazó la búsqueda HTTP', r1.status); process.exit(1); }
  const { searchId } = await r1.json();
  console.log('• Preguntando a RxServer… (searchId ' + searchId + ')\n');

  // 2) polling de eventos como la app
  const t0 = Date.now();
  let after = 0;
  let done = false;
  let finalSources = [];
  let all = [];
  const seenEtapas = new Set();
  while (!done && Date.now() - t0 < 150000) {
    await new Promise((r) => setTimeout(r, 900));
    const r2 = await fetch(`${BASE}/api/v1/sources/search/${searchId}/events?after=${after}`);
    if (!r2.ok) continue;
    const j = await r2.json();
    for (const ev of j.events || []) {
      after = Math.max(after, ev.seq || 0);
      if (ev.type === 'etapa') {
        const txt = ETAPAS[ev.etapa] || ev.etapa;
        if (!seenEtapas.has(txt)) { seenEtapas.add(txt); console.log('  · ' + txt); }
      } else if (ev.type === 'titulo_corregido' && ev.corregido && ev.corregido !== title) {
        console.log(`  · Título: ${ev.corregido} (vía ${ev.via})`);
      } else if (ev.type === 'coverage' && ev.paso === 'semilla') {
        console.log(`    ${ev.host}: ${ev.ok ? '✓ ' + ev.videos + ' videos' : '· ' + (ev.motivo || 'sin resultados') + (ev.videos ? ' pero ' + ev.videos + ' videos' : '')}`);
      } else if (ev.type === 'sources') {
        all = ev.sources || [];
      } else if (ev.type === 'done') {
        done = true;
        finalSources = all.length ? all : (ev.sources || all);
        console.log(`  · Encontradas ${ev.total} fuentes en ${Math.round((Date.now() - t0) / 1000)}s`);
      } else if (ev.type === 'error') {
        done = true;
        console.log('  ✗ error del servidor:', ev.message);
      }
    }
    if (j.done && !done) { done = true; finalSources = all; }
  }

  // 3) pintar como la ficha de episodio (Recomendado primero)
  const disp = finalSources.filter((s) => s.estado === 'disponible');
  const soloWeb = finalSources.filter((s) => s.estado === 'solo_web');
  console.log('\n┌─ FICHA DEL CAPÍTULO (como la verías en la app) ─');
  if (!disp.length) {
    console.log('│ El servidor no encontró fuentes reproducibles ahora.');
    console.log('│ (en tu teléfono con tu IP los sitios latinos responden; aquí el');
    console.log('│  sandbox tiene IP china y varios los bloquean a ratos)');
  }
  let n = 1;
  for (const s of disp.slice(0, 3)) {
    console.log(`│`);
    console.log(`│ ${s.recomendado ? '★ RECOMENDADO' : n + ')'} Servidor RxPro`);
    console.log(`│   ${title} (${s.idioma === 'latino' ? 'Español latino' : s.idioma || 'Sin confirmar'})`);
    console.log(`│   ${prettySource(s)}`);
    n++;
  }
  if (soloWeb.length) {
    console.log(`│`);
    console.log(`│ Embeds de respaldo (abribles con la WebView de la app):`);
    for (const s of soloWeb.slice(0, 4)) {
      console.log(`│   · ${s.host} · ${s.idioma === 'latino' ? 'Español latino' : s.idioma || 'sin confirmar'} · ${String(s.url).slice(0, 55)}`);
    }
  }
  console.log('└──────────────────────────────────────────────');
  process.exit(disp.length ? 0 : 2);
})();
