#!/usr/bin/env node
/**
 * test/match-suite.js — SUITE ANTI-CONFUSIÓN (la regla del usuario):
 * «Dragon Ball Super NO es Dragon Ball Super: Beerus», pero «Frieren» SÍ es
 * «Sousou no Frieren». Cada caso usa el wanted REAL que genera el engine
 * (AniList + sinónimos + alias ES de sitios latinos).
 */
const { fixTitle } = require('../lib/titlefix');
const { veredicto, wantedFromFix } = require('../lib/match');

async function main() {
  const mk = async (t) => { const fx = await fixTitle(t, 'anime'); return wantedFromFix(fx, fx.corregido || t, t); };
  const wDBS = await mk('Dragon Ball Super');
  const wBeerus = await mk('Dragon Ball Super: Beerus');
  const wFr = await mk('Sousou no Frieren');
  const wSlime = await mk('That Time I Got Reincarnated as a Slime');
  const wDaima = await mk('Dragon Ball Daima');
  const wGT = await mk('Dragon Ball GT');
  const wDBZ = await mk('Dragon Ball Z');

  const cases = [
    // buscado DBS: su ficha sí, el resto de la familia NO
    ['Serie Dragon Ball Super 8.2/10', wDBS, 'no-distinto'],
    ['Serie Dragon Ball Super: Beerus 9.6/10', wDBS, 'distinto'],
    ['Serie Dragon Ball Daima 8.5/10', wDBS, 'distinto'],
    ['Serie Dragon Ball GT', wDBS, 'distinto'],
    ['Serie Dragon Ball Z', wDBS, 'distinto'],
    // buscado Beerus: su ficha sí, el resto NO
    ['Serie Dragon Ball Super: Beerus', wBeerus, 'no-distinto'],
    ['Serie Dragon Ball Super', wBeerus, 'distinto'],
    ['Serie Dragon Ball Daima', wBeerus, 'distinto'],
    // sinónimos legítimos SÍ
    ['Frieren: Más allá del final del viaje', wFr, 'no-distinto'],
    ['Sousou no Frieren', wFr, 'no-distinto'],
    ['Sousou no Frieren 2ª temporada', wFr, 'no-distinto'],
    ['Aquella vez que me convertí en Slime', wSlime, 'no-distinto'],
    ['Tensei shitara Slime Datta Ken', wSlime, 'no-distinto'],
    ['Ver Dragon Ball Super', wDBS, 'no-distinto'],
    // Daima, GT y Z como búsqueda: su propia ficha sí, las otras no
    ['Serie Dragon Ball Daima', wDaima, 'no-distinto'],
    ['Serie Dragon Ball Super', wDaima, 'distinto'],
    ['Serie Dragon Ball GT', wGT, 'no-distinto'],
    ['Serie Dragon Ball Super', wGT, 'distinto'],
    ['Serie Dragon Ball Z', wDBZ, 'no-distinto'],
  ];

  let pass = 0;
  const fails = [];
  for (const [ficha, w, esperado] of cases) {
    const v = veredicto(ficha, w);
    if ((v === 'distinto') === (esperado === 'distinto')) pass++;
    else fails.push(`${ficha} → ${v} (esperaba ${esperado})`);
  }
  console.log(`== anti-confusión: ${pass}/${cases.length} ==`);
  fails.forEach((f) => console.log('  ✗ ' + f));
  process.exit(pass === cases.length ? 0 : 1);
}
main().catch((e) => { console.log('ERROR', e.message); process.exit(1); });
