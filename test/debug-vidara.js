#!/usr/bin/env node
// Prueba: POST /api/stream del hop vidara → streaming_url
const { fetchUrl } = require('../lib/fetcher');

(async () => {
  const hop = 'https://ogbnequ.co/e/XqAAjmZh1HScp';
  const filecode = hop.split('/e/')[1];
  const body = JSON.stringify({ filecode, device: 'desktop', codecs: { mp4: true, hls: true } });
  const r = await fetchUrl('https://ogbnequ.co/api/stream', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Referer': hop,
      'Origin': 'https://ogbnequ.co',
    },
    body,
    timeoutMs: 12000,
    mobileUa: false,
  });
  console.log('status:', r.status, 'ok:', r.ok);
  if (r.text) console.log('respuesta:', r.text.slice(0, 500));
})().catch((e) => console.log('ERR', e.message));
