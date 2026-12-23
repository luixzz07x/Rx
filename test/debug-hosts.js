#!/usr/bin/env node
// debug-hosts.js — prueba los extractores de capa 4 contra embeds reales
const hosts = require('../connectors/hosts');

const embeds = process.argv.slice(2);
(async () => {
  for (const e of embeds.length ? embeds : [
    'https://voe.sx/e/g2ke646zip6y',
    'https://streamwish.to/e/xrq2zjb6fd5q',
    'https://vidhidepro.com/v/02drl52hr85u',
    'https://vidara.to/e/XqAAjmZh1HScp',
  ]) {
    let host = '';
    try { host = new URL(e).hostname; } catch (_) { continue; }
    const t0 = Date.now();
    const res = await hosts.resolve(host, e);
    console.log(`\n${host} (${Date.now() - t0}ms):`);
    if (res && res.ok) {
      console.log('  ✓ RESUELTO:', res.formato, String(res.url).slice(0, 90));
      console.log('  via:', res.via, 'headers:', JSON.stringify(res.headers || {}).slice(0, 120));
    } else {
      console.log('  ✗', res && res.motivo, '· via:', res && res.via);
    }
  }
})();
