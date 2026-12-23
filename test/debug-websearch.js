#!/usr/bin/env node
// debug: ¿qué devuelve la búsqueda web para este capítulo?
const websearch = require('../lib/websearch');
const q = process.argv[2] || 'Dragon Ball Super: Beerus temporada 1 capítulo 1';
websearch.search(q, { limit: 15 }).then((ws) => {
  console.log('coverage:', JSON.stringify(ws.coverage));
  for (const r of ws.results) console.log(`  [${r.engine}] ${r.url}`);
});
