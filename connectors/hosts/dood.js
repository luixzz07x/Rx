/**
 * connectors/hosts/dood.js — embeds dood.to → playmogo.com (301 verificado).
 * Flujo clásico dood: pass_md5 → CDN URL → +10 chars random + ?token=&expiry=.
 * VERIFICADO 2026-12-21: video/mp4 ftyp isom (206 Range OK); el CDN exige el
 * Referer EXACTO del embed.
 */
const { fetchUrl } = require('../../lib/fetcher');
const { validateMedia } = require('../../lib/validate');

const name = 'dood';
const match = (host) => /dood|dstream|ds2play|d000d|playmogo|doods/i.test(host);

function makeSalt() {
  const t = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let s = '';
  for (let i = 0; i < 10; i++) s += t.charAt(Math.floor(Math.random() * t.length));
  return s;
}

async function resolve(embedUrl) {
  const t0 = Date.now();
  let u = String(embedUrl);
  if (u.includes('dood.to')) u = u.replace('dood.to', 'playmogo.com');
  const page = await fetchUrl(u, { timeoutMs: 10000 });
  if (!page.ok || !page.body) return { ok: false, error: 'ficha_no_accesible', ms: Date.now() - t0 };
  const html = page.body.toString('utf8');
  const pm = html.match(/\/pass_md5\/[a-z0-9\/-]+\/[a-z0-9]+/i);
  if (!pm) return { ok: false, error: 'sin_pass_md5', ms: Date.now() - t0 };
  const pmUrl = `https://${new URL(u).hostname}${pm[0]}`;
  const data = await fetchUrl(pmUrl, { headers: { Referer: u }, timeoutMs: 10000 });
  if (!data.ok || !data.body) return { ok: false, error: 'pass_md5_sin_respuesta', ms: Date.now() - t0 };
  const cdn = data.body.toString('utf8').trim();
  if (!/^https?:\/\//.test(cdn)) return { ok: false, error: 'pass_md5_invalido', ms: Date.now() - t0 };
  const token = (pm[0].match(/([a-z0-9]+)$/i) || [])[1] || '';
  const finalUrl = `${cdn}${makeSalt()}?token=${token}&expiry=${Date.now()}`;
  const v = await validateMedia(finalUrl, 'dood', { Referer: u });
  if (v.estado === 'disponible' && v.formato === 'mp4') {
    return { ok: true, mp4: finalUrl, validacion: v, headers: { Referer: u }, ms: Date.now() - t0 };
  }
  return { ok: false, error: 'mp4_no_valido', ms: Date.now() - t0 };
}

module.exports = { name, match, resolve };
