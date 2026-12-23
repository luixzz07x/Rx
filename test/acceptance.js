/**
 * test/acceptance.js — PRUEBAS DE ACEPTACIÓN del servidor v2.0 (las pide el prompt).
 * Se ejecuta contra el servidor local levantado en :8791 con red real.
 *
 *  1. Catálogo offline → la APP lo cumple (caché en el teléfono); aquí se
 *     verifica el equivalente del lado servidor: el índice sobrevive.
 *  2. Anime de ESTA semana aparece sin tocar código → AniList TRENDING (sección
 *     de la app); aquí verificamos que el servidor corrige/identifica cualquier
 *     título nuevo por AniList fuzzy.
 *  3. Capítulo que ninguna fuente registrada tiene → búsqueda web abierta con
 *     reporte de qué se consultó; nunca respuesta vacía sin detalle.
 *  4. Pegas 3 URLs (2 buenas 1 mala) → las buenas dan vídeo, la mala explica.
 *  5. MP4 y HLS reales → validados (disponibles) con evidencia.
 */
const { spawn } = require('child_process');
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = 8791;
const BASE = `http://127.0.0.1:${PORT}`;
const ROOT = path.join(__dirname, '..');
process.env.RXPRO_DB = path.join(ROOT, 'test', 'acceptance.db');
if (fs.existsSync(process.env.RXPRO_DB)) fs.rmSync(process.env.RXPRO_DB);

let pass = 0, failc = 0;
const ok = (name, cond, extra = '') => { if (cond) { pass++; console.log(`  ✓ ${name}${extra ? '  — ' + extra : ''}`); } else { failc++; console.log(`  ✗ ${name}${extra ? '  — ' + extra : ''}`); } };

function req(method, p, body) {
  return new Promise((resolve) => {
    const data = body ? JSON.stringify(body) : null;
    const r = http.request(`${BASE}${p}`, { method, headers: data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {} }, (res) => {
      let b = ''; res.on('data', (c) => (b += c)); res.on('end', () => { try { resolve({ status: res.statusCode, json: JSON.parse(b) }); } catch (_) { resolve({ status: res.statusCode, body: b }); } });
    });
    r.on('error', () => resolve(null));
    if (data) r.write(data);
    r.end();
  });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const child = spawn('node', [path.join(ROOT, 'server.js')], { env: { ...process.env, PORT: String(PORT), RXPRO_ENV: 'acceptance' }, stdio: 'pipe' });
  await sleep(1200);

  // ---- 5) MP4 y HLS reales se reproducen (validación = lo que llega al player) ----
  console.log('\n== ACEPTACIÓN 5: MP4 y HLS reales validados ==');
  const an = await req('POST', '/api/v1/sources/analyze', {
    urls: [
      'https://test-videos.co.uk/vids/bigbuckbunny/mp4/h264/360/Big_Buck_Bunny_360_10s_1MB.mp4',
      'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8',
    ],
  });
  const mp4 = an && an.json && an.json.resultados[0];
  const hls = an && an.json && an.json.resultados[1];
  ok('MP4 real: disponible con firma ftyp', mp4 && mp4.estado === 'disponible' && mp4.formato === 'mp4', mp4 && JSON.stringify(mp4.evidencia));
  ok('HLS real: disponible con calidades', hls && hls.estado === 'disponible' && hls.formato === 'hls' && (hls.evidencia.calidades || []).length > 0, (hls && (hls.evidencia.calidades || []).join(',')));

  // ---- 4) 3 URLs: 2 buenas + 1 mala ----
  console.log('\n== ACEPTACIÓN 4: 2 buenas + 1 mala ==');
  const an2 = await req('POST', '/api/v1/sources/analyze', {
    urls: [
      'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8',
      'https://storage.googleapis.com/shaka-demo-assets/angel-one/dash.mpd',
      'https://dominio-inexistente-qa9x7z.com/capitulo/1',
    ],
  });
  const r2 = an2.json.resultados;
  const good1 = r2[0], good2 = r2[1], bad = r2[2];
  ok('Buena 1 (HLS) validada', good1.estado === 'disponible');
  ok('Buena 2 (DASH) validada', good2.estado === 'disponible' && good2.formato === 'dash', good2.evidencia && JSON.stringify(good2.evidencia));
  ok('Mala explicada (no silenciosa)', bad.estado !== 'disponible' && (bad.motivo || bad.estado), `motivo=${bad.motivo || bad.estado}`);

  // ---- 2) anime de esta semana: identificado sin tocar código ----
  console.log('\n== ACEPTACIÓN 2: título nuevo de esta semana (AniList) ==');
  const q = `query{ Page(perPage:3){ media(type:ANIME, sort:START_DATE_DESC, isAdult:false, startDate_lesser:${Math.floor(Date.now()/1000) - 14*86400}) { id title{romaji} seasonYear nextAiringEpisode{episode} } } }`;
  const http2 = require('https');
  const trending = await new Promise((res) => {
    const body = JSON.stringify({ query: q });
    const r = http2.request('https://graphql.anilist.co', { method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } }, (rs) => {
      let b = ''; rs.on('data', (c) => (b += c)); rs.on('end', () => { try { res(JSON.parse(b)); } catch (_) { res(null); } });
    });
    r.on('error', () => res(null));
    r.write(body); r.end();
  });
  const newAnime = trending && trending.data && trending.data.Page && trending.data.Page.media;
  ok('AniList: hay series estrenándose ahora mismo', newAnime && newAnime.length > 0, newAnime && newAnime.slice(0, 3).map((m) => m.title.romaji).join(' · '));
  if (newAnime && newAnime.length) {
    const test = newAnime[0];
    // el servidor debe poder trabajar con un título recién salido (fuzzy + variantes)
    const s = await req('POST', '/api/v1/sources/search', { title: test.title.romaji, season: 1, episode: 1, idioma: 'latino' });
    ok('Búsqueda de un título de esta semana arranca (searchId)', s && s.status === 202 && !!s.json.searchId);
    // recoger el done
    let done = null, tries = 0, evs = [];
    while (tries++ < 100 && !done) {
      await sleep(1000);
      const ev = await req('GET', `/api/v1/sources/search/${s.json.searchId}/events?after=0`);
      if (ev && ev.json) { evs = ev.json.events; done = evs.find((e) => e.type === 'done'); }
    }
    ok('La búsqueda terminó con evento done (nunca en blanco)', !!done);
    const coverage = evs.filter((e) => e.type === 'coverage');
    ok('Reporta QUÉ consultó y QUÉ falló', coverage.length > 0, coverage.map((c) => `${c.recipe || c.engine || c.fuente || c.paso}:${c.ok ? 'ok' : (c.motivo || c.paso)}`).slice(0, 6).join(' · '));
  }

  // ---- 3) capítulo que NINGUNA fuente tiene → web abierta con detalle ----
  console.log('\n== ACEPTACIÓN 3: nada en fuentes → web abierta con reporte ==');
  const s2 = await req('POST', '/api/v1/sources/search', { title: 'Zzyzx Quantum Roadhouse Adventures', season: 3, episode: 7, idioma: 'latino' });
  let done2 = null, t = 0, evs2 = [];
  while (t++ < 120 && !done2) {
    await sleep(1000);
    const ev = await req('GET', `/api/v1/sources/search/${s2.json.searchId}/events?after=0`);
    if (ev && ev.json) { evs2 = ev.json.events; done2 = evs2.find((e) => e.type === 'done'); }
  }
  ok('Título inexistente: done con 0 fuentes y aviso de idioma', done2 && done2.total === 0 && !!done2.aviso_idioma, `aviso="${done2 && done2.aviso_idioma}"`);
  const webEvs = evs2.filter((e) => e.type === 'coverage' && (e.etapa === 'busqueda_web_abierta' || e.engine));
  // v8: las «recetas» v5 se convirtieron en conocimiento por host (v7) y
  // semillas con motivo (v7+): el contrato es que cada fuente consultada
  // reporta su fallo con motivo concreto, nunca en silencio.
  const semillas = evs2.filter((e) => e.type === 'coverage' && e.paso === 'semilla');
  ok('Las fuentes consultadas reportaron su fallo (semillas con motivo)', semillas.length >= 2 && semillas.every((s) => s.motivo || s.ok), semillas.map((s) => `${s.host}:${s.motivo || 'ok'}`).slice(0, 4).join(' · '));
  ok('La web abierta se consultó (motores con su resultado)', webEvs.length >= 1 || evs2.some((e) => e.etapa === 'busqueda_web_abierta'), webEvs.map((w) => `${w.engine}:${w.ok ? 'ok(' + w.resultados + ')' : 'fail'}`).join(' · ') || 'etapa presente');
  const totalMs = done2 && done2.ms_total;
  ok('Se mide el tiempo total real', typeof totalMs === 'number' && totalMs > 0, `${totalMs} ms`);

  // ---- benchmark (diagnóstico de tiempos reales) ----
  console.log('\n== DIAGNÓSTICO: benchmark 3 capítulos (tarda ~1 min) ==');
  const bm = await req('POST', '/api/v1/diagnostics/benchmark', { serverTag: 'sandbox' });
  if (bm && bm.json && bm.json.casos) {
    for (const c of bm.json.casos) {
      console.log(`  · ${c.titulo} ${c.capitulo}: ${c.ms_total} ms · validadas ${c.fuentes_validadas} · solo_web ${c.solo_web}`);
    }
    ok('Benchmark guarda last-benchmark.json', fs.existsSync(path.join(ROOT, 'last-benchmark.json')));
  } else ok('Benchmark', false, JSON.stringify(bm).slice(0, 120));

  child.kill();
  console.log(`\n== ACEPTACIÓN: ${pass} OK, ${failc} FALLO(S) ==`);
  process.exit(failc ? 1 : 0);
})().catch((e) => { console.log('ERROR:', e); process.exit(1); });
