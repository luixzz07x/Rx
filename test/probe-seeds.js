#!/usr/bin/env node
/**
 * test/probe-seeds.js — PRUEBA EN VIVO de todos los sitios candidatos a
 * fuente. Solo entra al registro el que responde (o al menos resuelve DNS).
 * Nada de inventar dominios: esto mide y graba.
 */
const { fetchUrl } = require('../lib/fetcher');

const CANDIDATOS = [
  // [nombre, url de búsqueda con {q}]
  ['pelisplushd', 'https://ww6.pelisplushd.to/search?s={q}'],
  ['pelisplushd-mirror', 'https://pelisplushd.to/search?s={q}'],
  ['pelisplus', 'https://pelisplus.co/search?s={q}'],
  ['monoschinos', 'https://monoschinos.com/?s={q}'],
  ['animeflv', 'https://www3.animeflv.net/browse?q={q}'],
  ['jkanime', 'https://jkanime.net/?s={q}'],
  ['pelisflix', 'https://pelisflix.how/search?s={q}'],
  ['pelisflix2', 'https://pelisflix2.how/search?s={q}'],
  ['doramasyt', 'https://doramasyt.com/buscar?q={q}'],
  ['animeyt', 'https://www.animeyt.to/search?q={q}'],
  ['hianime', 'https://hianime.to/search?keyword={q}'],
  ['animepahe', 'https://animepahe.com/api?q={q}'],
  ['anitaku(gogo)', 'https://anitaku.to/search.html?keyword={q}'],
  ['okanime', 'https://okanime.com/?s={q}'],
  ['otakustv', 'https://otakustv.com/api/v2/animes/search?title={q}'],
  ['doramasflix', 'https://doramasflix.how/search?s={q}'],
  ['estrenosdoramas', 'https://www.estrenosdoramas.net/?s={q}'],
  ['mundodoramas', 'https://mundodoramas.club/buscar?q={q}'],
  ['mavanimes', 'https://mavanimes.tv/?s={q}'],
  ['animelatinohd', 'https://animelatinohd.com/?s={q}'],
  ['gnula', 'https://gnula.nu/?s={q}'],
  ['miradetodo', 'https://miradetodo.li/?s={q}'],
  ['cuevana3', 'https://cuevana3.ch/?s={q}'],
  ['viewasian', 'https://viewasian.tv/search?q={q}'],
  ['dramacool', 'https://dramacool.com.pa/search?q={q}'],
  ['plusdede', 'https://plusdede.net/buscar?q={q}'],
  ['animeunity', 'https://animeunity.so/search?keyword={q}'],
  ['pelismedia', 'https://pelismedia.tv/?s={q}'],
];

(async () => {
  const q = 'dragon ball';
  const out = [];
  const jobs = CANDIDATOS.map(async ([name, tpl]) => {
    const t0 = Date.now();
    const url = tpl.replace('{q}', encodeURIComponent(q));
    let status = 'muerto';
    let http = 0;
    let bytes = 0;
    let ms = Date.now() - t0;
    try {
      const r = await fetchUrl(url, { timeoutMs: 9000 });
      http = r.status;
      bytes = r.size || 0;
      if (r.ok && r.text && r.text.length > 2000) status = 'operativa';
      else if (r.ok) status = 'vacia';
      else if (r.status === 403 || r.status === 401 || r.status === 429) status = 'bloqueada_aqui';
      else if (r.status >= 400) status = 'http_' + r.status;
      else status = 'sin_respuesta';
      ms = Date.now() - t0;
    } catch (e) {
      status = 'sin_dns';
    }
    return { name, url: tpl, status, http, bytes, ms };
  });
  const rs = await Promise.all(jobs);
  rs.sort((a, b) => (a.status === 'operativa' ? -1 : 1) - (b.status === 'operativa' ? -1 : 1));
  for (const r of rs) {
    console.log(String(r.status).padEnd(14), String(r.http).padEnd(4), String(r.ms).padStart(5) + 'ms', String(r.bytes).padStart(7) + 'b ', r.name, r.url.replace('{q}', '…'));
    if (r.status === 'operativa' || r.status === 'bloqueada_aqui' || r.status === 'vacia') out.push(r);
  }
  console.log('\nUTILIZABLES (operativa/bloqueada_aqui/vacia):', out.length, 'de', CANDIDATOS.length);
  require('fs').writeFileSync(__dirname + '/probe-results.json', JSON.stringify(rs, null, 1));
})();
