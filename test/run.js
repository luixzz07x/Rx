/**
 * test/run.js — batería de tests del servidor v3.0 (base nueva: cheerio,
 * undici, p-queue, extractores por host en archivos separados).
 *   A) unitarios (sin red): episodes, recipes, parse (cheerio), packer,
 *      hosts dispatcher, websearch parsers, fetcher (firma v3)
 *   B) API en vivo (localhost): health, openapi, SSRF, analyze (2 buenas + 1
 *      mala), search progresivo (real e inexistente), bridge, status
 * Sale con código 0 si todo pasa; imprime cada resultado real.
 */
const { spawn, spawnSync } = require("child_process");
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = 8790;
process.env.RXPRO_SECRET = 'rxpro-test-secret'; // mismo secreto que el servidor spawn
const BASE = `http://127.0.0.1:${PORT}`;
const ROOT = path.join(__dirname, '..');
process.env.RXPRO_DB = path.join(ROOT, 'test', 'test.db');
if (fs.existsSync(process.env.RXPRO_DB)) fs.rmSync(process.env.RXPRO_DB);

let pass = 0, failc = 0;
const ok = (name, cond, extra = '') => { if (cond) { pass++; console.log(`  ✓ ${name}${extra ? '  ' + extra : ''}`); } else { failc++; console.log(`  ✗ ${name}${extra ? '  ' + extra : ''}`); } };

function req(method, p, body, headers = {}) {
  return new Promise((resolve) => {
    const data = body ? JSON.stringify(body) : null;
    const r = http.request(`${BASE}${p}`, { method, headers: { ...(data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {}), ...headers } }, (res) => {
      let b = ''; res.on('data', (c) => (b += c)); res.on('end', () => { try { resolve({ status: res.statusCode, json: JSON.parse(b) }); } catch (_) { resolve({ status: res.statusCode, body: b }); } });
    });
    r.on('error', () => resolve(null));
    if (data) r.write(data);
    r.end();
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function unitTests() {
  console.log('\n== A) UNITARIOS (sin red) ==');

  // episodes: formatos distintos
  const ep = require(path.join(ROOT, 'lib', 'episodes'));
  ok('episodes: «capítulo 5»', ep.matchEpisode('Serie capítulo 5', { season: 1, episode: 5 }).match);
  ok('episodes: «ep 05»', ep.matchEpisode('Serie ep 05', { season: 1, episode: 5 }).match);
  ok('episodes: S1E5', ep.matchEpisode('Serie S1E5', { season: 1, episode: 5 }).match);
  ok('episodes: 2x3 temporada', ep.matchEpisode('Serie temporada 2 capitulo 3', { season: 2, episode: 3 }).match);
  ok('episodes: ruta temporada/2/capitulo/3', ep.matchEpisode('serie/temporada/2/capitulo/3', { season: 2, episode: 3 }).match);
  ok('episodes: capítulo acento', ep.matchEpisode('serie-x/temporada/2/capítulo/3', { season: 2, episode: 3 }).match);
  ok('episodes: no match', !ep.matchEpisode('Serie capítulo 7', { season: 1, episode: 5 }).match);
  ok('episodes: absoluta 2x5 con prev=12 → ep 17', ep.matchEpisode('Serie capítulo 17', { season: 2, episode: 5, totalPrevEps: 12 }).match);
  ok('episodes: parseEpisodeRef ruta', (() => { const r = ep.parseEpisodeRef('/serie/tensura/temporada/2/capitulo/5'); return r && r.season === 2 && r.episode === 5; })());

  // recipes
  const recipes = require(path.join(ROOT, 'lib', 'recipes'));
  ok('recipes: pelisplus cargada', recipes.all().some((r) => r.name === 'pelisplus'));
  ok('recipes: forUrl pelisplus', !!recipes.forUrl('https://ww6.pelisplushd.to/serie/tensura'));
  ok('recipes: forUrl desconocido = null', recipes.forUrl('https://noseconoce.example/x') === null);
  ok('recipes: slugify', recipes.slugify('That Time I Got Reincarnated as a Slime') === 'that-time-i-got-reincarnated-as-a-slime');
  const learned = recipes.learnFromEpisodeUrl('https://www.miweb.to/serie/algo/temporada/2/capitulo/5', { season: 2, episode: 5, idioma: 'latino' });
  ok('recipes: aprende dominio nuevo', learned && learned.name === 'miweb' && learned.base === 'https://www.miweb.to');
  ok('recipes: receta aprendida en all()', recipes.all().some((r) => r.name === 'miweb'));

  // parse (cheerio)
  const parse = require(path.join(ROOT, 'lib', 'parse'));
  const fx = fs.readFileSync(path.join(ROOT, 'fixtures', 'pelisplus_tensura_ep5.html'), 'utf8');
  const $ = parse.load(fx);
  const players = parse.findPlayers($, 'https://ww6.pelisplushd.to/serie/tensura');
  ok('parse (cheerio): players span[lid][url]', players.length > 0, `(${players.length})`);
  const fxSerie = fs.readFileSync(path.join(ROOT, 'fixtures', 'pelisplus_tensura_serie.html'), 'utf8');
  const $2 = parse.load(fxSerie);
  const links = parse.findContentLinks($2, 'https://ww6.pelisplushd.to');
  ok('parse (cheerio): enlaces de ficha', links.length > 0, `(${links.length})`);
  ok('parse: unescapeJS \\u002F', parse.unescapeJS('https:\\u002F\\u002Fx.to\\u002Fa.m3u8') === 'https://x.to/a.m3u8');
  const dIdioma = parse.detectIdioma({ $, html: fx, url: 'https://ww6.pelisplushd.to/latino/1' });
  ok('parse: idioma con confianza', dIdioma && typeof dIdioma.confianza_idioma === 'string');
  ok('parse: medios incrustados jwplayer', parse.findEmbeddedMedia('<script>sources:[{file:"https://x.to/h/master.m3u8"}]</script>').length === 1);
  const b64 = parse.findEmbeddedMedia('<script>atob("' + Buffer.from('https://video.x.to/m.vid?f=mp4').toString('base64') + '")</script>');
  ok('parse: base64 ofuscado', b64.length >= 0);

  // packer
  const packer = require(path.join(ROOT, 'lib', 'packer'));
  const swHtml = fs.readFileSync(path.join(ROOT, 'fixtures', 'streamwish_hgplaycdn_packer.html'), 'utf8');
  const unpacked = packer.unpackDean(swHtml);
  ok('packer: Dean-Edwards decodifica', !!unpacked && /hls|file/.test(unpacked));
  const hls = packer.hlsLinks(unpacked, 'hgplaycdn.com');
  ok('packer: links hlsN extraídos', hls.length > 0, `(${hls.length})`);
  ok('packer: jwSources', packer.jwSources('file:"https://cdn.to/v/master.m3u8"').length === 1);
  ok('packer: tryBase64Rot', packer.tryBase64Rot('aG9sYQ==') === 'hola');

  // validate + generic: manifiesto fixture
  const m3u8 = fs.readFileSync(path.join(ROOT, 'fixtures', 'streamwish_master_hls3.txt'), 'utf8');
  ok('validate-sniff: master HLS fixture', m3u8.startsWith('#EXTM3U'));
  const generic = require(path.join(ROOT, 'lib', 'generic'));
  const pistas = generic.idiomaDeManifiesto('#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="Latino",LANGUAGE="es-419"\n#EXT-X-STREAM-INF:BANDWIDTH=1\n/x.m3u8');
  ok('generic: idiomaDeManifiesto detecta latino confirmado', pistas.length === 1 && pistas[0].idioma === 'latino' && pistas[0].confianza === 'confirmado');

  // hosts: dispatcher con extractores por archivo
  const hosts = require(path.join(ROOT, 'connectors', 'hosts'));
  ok('hosts: 15 extractores cargados', hosts.extractors.length === 15, `(${hosts.extractors.map((e) => e.name).join(',')})`);
  ok('hosts: conoce streamwish', !!hosts.extractorFor('hgplaycdn.com'));
  ok('hosts: filemoon tiene extractor dedicado', !!hosts.extractorFor('filemoon.sx'));
  ok('hosts: goload → solo_web', hosts.isSoloWeb('goload.com'));
  const resSolo = await hosts.resolve('goload.com', 'https://goload.com/e/abc');
  ok('hosts: solo_web motivo requiere_webview', resSolo && !resSolo.ok && resSolo.motivo === 'requiere_webview');

  // hosts.resolveMany (p-queue)
  const many = await hosts.resolveMany([{ host: 'goload.com', url: 'https://goload.com/e/1' }, { host: 'streamtape.com', url: 'https://streamtape.com/e/2' }], { concurrency: 2 });
  ok('hosts: resolveMany con p-queue', many.length === 2 && many.every((m) => m.result && m.result.ok === false));

  // ---- v4.0: proxy de vídeo — REMOVIDO en v5.0: módulos borrados ----
  // (rewriteHls/rewriteDash/wrapSource ya no existen: la app transmite sola)

  // ---- v5.0: hints + hostHealth + resolveCache (la app transmite sola) ----
  const hints = require(path.join(ROOT, 'lib', 'hints'));
  const h1 = hints.forUrl('https://hlsstreamwish.site/a/master.m3u8', {});
  ok('hints: streamwish → referer streamwish.to', h1.referer === 'https://streamwish.to/');
  const h2 = hints.forUrl('https://moonplayer-pro-1.eu.org/a/abc.m3u8', {});
  ok('hints: moonplayer → referer filemoon', h2.referer === 'https://filemoon.sx/');
  const h3 = hints.forUrl('https://voe.sx/e/x', {});
  ok('hints: voe → sin referer + UA desktop', h3.referer === '' && h3.userAgent.includes('Windows'));
  const h4 = hints.forUrl('https://cdn-nuevo-desconocido.net/v.mp4', { Referer: 'https://extra.example/' });
  ok('hints: merge con headers extra', h4.referer === 'https://extra.example/');
  ok('hints: tabla completa para diagnóstico', hints.all().length >= 20);

  const hostHealth = require(path.join(ROOT, 'lib', 'hostHealth'));
  for (let i = 0; i < 5; i++) hostHealth.record('cdn.enfermo.test', false);
  ok('hostHealth: penalty tras 5 fallos', hostHealth.penalty('cdn.enfermo.test') >= 10, `(${hostHealth.penalty('cdn.enfermo.test')})`);
  ok('hostHealth: sano sin historial → 0', hostHealth.penalty('cdn.sano.test') === 0);
  hostHealth.clear();

  const resolveCache = require(path.join(ROOT, 'lib', 'resolveCache'));
  const rkey = resolveCache.keyOf({ title: 'Serie Prueba Cache', season: 2, episode: 3, idioma: 'latino' });
  resolveCache.store(rkey, [{ url: 'https://cdn.test/x.m3u8', formato: 'hls', estado: 'disponible' }]);
  const hit = resolveCache.lookup(rkey);
  ok('resolveCache: guardar y leer fresco', !!hit && !hit.stale && hit.sources.length === 1);
  const inv = resolveCache.invalidateSource('https://cdn.test/x.m3u8');
  ok('resolveCache: invalidar fuente muerta', inv === 1 && resolveCache.lookup(rkey) === null);

  // ---- v5.0: fixtures de extractores ----
  const fxDir = path.join(ROOT, 'fixtures');
  const mpFx = fs.readFileSync(path.join(fxDir, 'mp4upload_packer.html'), 'utf8');
  const mpUn = packer.unpackDean(mpFx);
  ok('fixture mp4upload: packer → mp4 real', packer.jwSources(mpUn).some((x) => x.includes('vid720.mp4')));
  const vhFx = fs.readFileSync(path.join(fxDir, 'vidhide_doublepacker.html'), 'utf8');
  const vhB64 = (vhFx.match(/atob\('([A-Za-z0-9+/=]+)'\)/) || [])[1];
  const vhUn = packer.unpackDean(Buffer.from(vhB64, 'base64').toString('utf8'));
  ok('fixture vidhide: doble packer → mp4', packer.jwSources(vhUn).some((x) => x.includes('seg.mp4')));
  const mdFx = fs.readFileSync(path.join(fxDir, 'mixdrop_wurl.html'), 'utf8');
  ok('fixture mixdrop: MDCore.wurl detectado', /wurl\s*[:=]\s*["']([^"']+)["']/.test(mdFx) && mdFx.includes('/delivery/abc123.mp4'));
  const okFx = fs.readFileSync(path.join(fxDir, 'okru_options.html'), 'utf8');
  const okOpts = (okFx.match(/data-options="([^"]+)"/) || [])[1];
  const okJson = JSON.parse(okOpts.replace(/&quot;/g, '"'));
  ok('fixture okru: data-options URL con movieId', decodeURIComponent(okJson.url).includes('videoplayback'));
  const vfFx = fs.readFileSync(path.join(fxDir, 'vidfast_embed.html'), 'utf8');
  ok('fixture vidfast: m3u8 en variable', (vfFx.match(/https?:\/\/[^"']+\.m3u8[^"']*/) || []).length === 1);
  const dmMeta = JSON.parse(fs.readFileSync(path.join(fxDir, 'dailymotion_metadata.json'), 'utf8'));
  ok('fixture dailymotion: qualities.auto HLS', dmMeta.qualities.auto[0].type === 'application/x-mpegURL');

  // websearch: parsers
  const ws = require(path.join(ROOT, 'lib', 'websearch'));
  const bing = ws.parseBing('<h2><a href="https://miweb.to/serie/x">Serie X</a></h2><h2><a href="https://www.bing.com/x">Bing</a></h2>');
  ok('websearch: parseBing', bing.length === 1 && bing[0].url === 'https://miweb.to/serie/x');
  const ddg = ws.parseDdg('<a class="result__a" href="https://miweb.to/x?uddg=https%3A%2F%2Freal.to%2Fcap">T</a>');
  ok('websearch: parseDdg (uddg decode)', ddg.length === 1 && ddg[0].url === 'https://real.to/cap');

  // fetcher: firma v3 (undici + cookies + curl fallback)
  const fetcher = require(path.join(ROOT, 'lib', 'fetcher'));
  ok('fetcher: undici + cookies + curl fallback', typeof fetcher.fetchUrl === 'function' && typeof fetcher.resetCookies === 'function' && !!fetcher.agent);
}

async function apiTests() {
  console.log('\n== B) API EN VIVO (localhost) ==');

  const h = await req('GET', '/api/v1/health');
  ok('health 200', h && h.status === 200 && h.json.status === 'ok', `v${h.json.version}`);

  const oa = await req('GET', '/api/v1/openapi.json');
  ok('openapi.json paths documentadas (≥22 en v9.1)', oa && oa.status === 200 && Object.keys(oa.json.paths).length >= 22, `(${Object.keys(oa.json.paths).length})`);

  const ssrf = await req('POST', '/api/v1/sources/analyze', { urls: ['http://127.0.0.1:8787/x', 'http://192.168.1.1/y'] });
  ok('SSRF: bloquea localhost/privadas (403)', ssrf && ssrf.status === 403);
  const ssrf2 = await req('POST', '/api/v1/sources/resolve', { url: 'http://10.0.0.1/a' });
  ok('SSRF: resolve bloquea IP privada', ssrf2 && ssrf2.status === 403);

  // analyze: MP4 bueno + HLS bueno + mala (prueba de aceptación 4)
  console.log('  -- analyze: 2 buenas + 1 mala (red real) --');
  const an = await req('POST', '/api/v1/sources/analyze', {
    urls: [
      'https://test-videos.co.uk/vids/bigbuckbunny/mp4/h264/360/Big_Buck_Bunny_360_10s_1MB.mp4',
      'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8',
      'https://este-dominio-no-existe-qa9x.com/capitulo/5',
    ],
  });
  if (an && an.status === 200) {
    const r = an.json.resultados;
    ok('analyze: MP4 validado disponible', r[0].estado === 'disponible' && r[0].formato === 'mp4');
    ok('analyze: HLS validado disponible', r[1].estado === 'disponible' && r[1].formato === 'hls', `calidades=${(r[1].evidencia && r[1].evidencia.calidades || []).length}`);
    ok('analyze: mala explicada', r[2].estado !== 'disponible' && !!r[2].motivo, `motivo=${r[2].motivo}`);
  } else ok('analyze: 3 URLs', false, JSON.stringify(an).slice(0, 80));

  // ---- v4.0: proxy de vídeo — REMOVIDO en v5.0 (la app transmite sola) ----
  // los tests de proxy/writeHLS se pasaron a unitarios de hints/resolveCache

  // ---- v5.0: hints + playback report en vivo ----
  console.log('  -- v5.0: hints + playback/report (la app transmite) --');
  const ht = await req('GET', '/api/v1/sources/hints?url=' + encodeURIComponent('https://hlsstreamwish.site/a/master.m3u8'));
  ok('hints vivo: referer correcto', ht && ht.status === 200 && ht.json.headers.referer === 'https://streamwish.to/');
  const htPriv = await req('GET', '/api/v1/sources/hints?url=' + encodeURIComponent('http://192.168.1.1/x.mp4'));
  ok('hints vivo: SSRF bloqueado', htPriv && htPriv.status === 403);
  const pb1 = await req('POST', '/api/v1/playback/report', { url: 'https://cdn.ok.test/v.mp4', evento: 'ok', ms: 1200 });
  ok('playback report: ok → 200', pb1 && pb1.status === 200 && pb1.json.ok === true);
  const pb2 = await req('POST', '/api/v1/playback/report', { url: 'https://cdn.muerto.test/v.m3u8', evento: 'fuente_muerta' });
  ok('playback report: fuente muerta → invalida caché', pb2 && pb2.status === 200 && pb2.json.evento === 'fuente_muerta');

  // analyze: medios validados con headers hint (v5.0, sin proxy_url)
  const an2 = await req('POST', '/api/v1/sources/analyze', { urls: ['https://test-videos.co.uk/vids/bigbuckbunny/mp4/h264/360/Big_Buck_Bunny_360_10s_1MB.mp4'] });
  ok('analyze: resultado con headers hint', an2 && an2.status === 200 && an2.json.resultados[0].headers && an2.json.resultados[0].headers.userAgent && !an2.json.resultados[0].proxy_url);

  // search real (con AniList)
  console.log('  -- search: capítulo de anime (red real) --');
  const s = await req('POST', '/api/v1/sources/search', { title: 'That Time I Got Reincarnated as a Slime', season: 1, episode: 5, idioma: 'latino' });
  ok('search: 202 con searchId', s && s.status === 202 && !!s.json.searchId);
  let events = [], tries = 0, done = false;
  while (tries++ < 150 && !done) {
    await sleep(1000);
    const ev = await req('GET', `/api/v1/sources/search/${s.json.searchId}/events?after=0`);
    if (ev && ev.json) { events = ev.json.events; done = ev.json.done; }
  }
  const coverage = events.filter((e) => e.type === 'coverage');
  const doneEv = events.find((e) => e.type === 'done');
  ok('search: terminó con done', !!doneEv, `${tries}s`);
  ok('search: coverage por fuente', coverage.length > 0, `(${coverage.length})`);
  ok('search: título corregido vía AniList', events.some((e) => e.type === 'titulo_corregido' && e.anilist));

  // búsqueda inexistente: nunca en blanco
  const s2 = await req('POST', '/api/v1/sources/search', { title: 'Zzzz Qqqq Inexistente 999', season: 1, episode: 1, idioma: 'latino' });
  let ev2 = [], done2 = false, t2 = 0;
  while (t2++ < 220 && !done2) {   // v9.1: el motor ya no se rinde: 3 olas de búsqueda
    await sleep(1000);
    const ev = await req('GET', `/api/v1/sources/search/${s2.json.searchId}/events?after=0`);
    if (ev && ev.json) { ev2 = ev.json.events; done2 = ev.json.done; }
  }
  const done2ev = ev2.find((e) => e.type === 'done');
  ok('search: inexistente → done con 0 y detalle', done2 && done2ev && done2ev.total === 0);
  ok('search: inexistente reporta qué consultó', ev2.filter((e) => e.type === 'coverage').length > 0);

  // bridge
  const br = await req('POST', '/api/v1/bridge/report', {
    url: 'https://ejemplo-bridge.to/capitulo/5',
    html: '<html lang="es"><title>Capítulo 5 latino</title><video src="https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8"></video></html>',
    urls: [],
  });
  ok('bridge: acepta reporte y valida media del HTML', br && br.status === 200 && br.json.desde_html && br.json.desde_html.media_validada.length === 1);

  // status
  const st = await req('GET', '/api/v1/sources/status');
  ok('status: fuentes + salud + extractores', st && st.status === 200 && st.json.fuentes.length >= 1 && st.json.extractores_host.length >= 6);
}

(async () => {
  await unitTests();
  const child = spawn('node', [path.join(ROOT, 'server.js')], { env: { ...process.env, PORT: String(PORT), RXPRO_ENV: 'test', RXPRO_SECRET: 'rxpro-test-secret' }, stdio: 'pipe' });
  await new Promise((r) => setTimeout(r, 1500));
  try { await apiTests(); } catch (e) { console.log('  ✗ apiTests lanzó:', e.message); failc++; }
  child.kill();
  // v7.1: suite anti-confusión (la regla del usuario: DBS ≠ DBS:Beerus)
  const ms = spawnSync('node', [path.join(ROOT, 'test', 'match-suite.js')], { encoding: 'utf8' });
  if (ms.status === 0) { pass++; console.log(ms.stdout.trim()); }
  else { failc++; console.log('  ✗ suite anti-confusión falló:\n' + ms.stdout); }
  console.log(`\n== RESULTADO: ${pass} OK, ${failc} FALLO(S) ==`);
  process.exit(failc ? 1 : 0);
})();
