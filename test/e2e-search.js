#!/usr/bin/env node
/**
 * test/e2e-search.js — prueba E2E REAL del motor v6 contra la web abierta.
 * Uso: node test/e2e-search.js "Título" [season] [episode] [idioma]
 * Corre el pipeline completo: fixTitle → recetas → web abierta → validación.
 */
const engine = require('../lib/engine');

const title = process.argv[2] || 'That Time I Got Reincarnated as a Slime';
const season = +(process.argv[3] || 1);
const episode = +(process.argv[4] || 1);
const idioma = process.argv[5] || 'latino';

(async () => {
  const t0 = Date.now();
  const events = [];
  const { sources } = await engine.searchEpisode({ title, season, episode, idioma }, (type, payload) => {
    events.push({ type, ...payload });
  });
  console.log(`\n== E2E: ${title} ${season}x${episode} (${idioma}) — ${Date.now() - t0} ms ==`);
  for (const e of events) {
    if (e.type === 'etapa') console.log(`· etapa: ${e.etapa}`);
    else if (e.type === 'titulo_corregido') console.log(`  título: "${e.original}" → "${e.corregido}" (${e.via})`);
    else if (e.type === 'coverage' && e.recipe) console.log(`  receta ${e.recipe}: ${e.ok ? 'OK' : 'fallo en ' + e.paso + ' (' + (e.motivo || '') + ')'} ${e.ms}ms`);
    else if (e.type === 'coverage' && e.paso === 'web_abierta') console.log(`  web: ${e.engine} ${e.ok ? '✓' : '✗'} ${e.ms}ms ${String(e.url).slice(0, 70)}`);
    else if (e.type === 'coverage' && e.etapa === 'busqueda_web_abierta') console.log(`  web cobertura: ${JSON.stringify(e.motores ? e.motores.map(m => m.q + ' → ' + (m.coverage || []).map(c => c.engine + ':' + (c.ok ? 'ok' : 'no')).join(',')) : []).slice(0, 300)}`);
    else if (e.type === 'done') console.log(`· done: ${e.total} fuentes, ranking=${e.ranking}, recomendado=${e.recomendado ? e.recomendado.idioma : '-'}`);
  }
  console.log('\n== FUENTES ==');
  for (const s of sources.slice(0, 10)) {
    console.log(`  [${s.estado}] ${s.formato} · ${s.idioma || '?'} (${s.confianza_idioma}) · score=${s.score} ${s.recomendado ? '★RECOMENDADO ' : ''}· ${String(s.url).slice(0, 90)}`);
  }
  const disp = sources.filter((s) => s.estado === 'disponible').length;
  console.log(`\nRESULTADO: ${disp} reproducibles de ${sources.length} — ${disp > 0 ? 'ÉXITO' : 'FALLO'}`);
  process.exit(disp > 0 ? 0 : 1);
})();
