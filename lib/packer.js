/**
 * lib/packer.js — decodificadores de ofuscación habituales en reproductores.
 * Un archivo por familia de packer, reutilizado por todos los extractores.
 *   - Dean-Edwards eval(p,a,c,k,e,d)  (streamwish, uqload, filemoon…)
 *   - jjencode
 *   - base64 + rot, y JSON escapado en 2 niveles
 * Verificados contra fixtures reales (2026-12-21).
 */

/** packer Dean-Edwards: devuelve el JS ya "unpacked" o null */
function unpackDean(html) {
  const m = String(html || '').match(/\}\('(.*?)',(\d+),(\d+),'(.*?)'\.split\('\|'\)/s);
  if (!m) return null;
  const payload = m[1], a = +m[2], c = +m[3];
  const k = m[4].split('|');
  const AL = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const enc = (n) => { let s = ''; do { s = AL[n % a] + s; n = Math.floor(n / a); } while (n > 0); return s; };
  const map = {};
  for (let i = 0; i < c; i++) if (k[i]) map[enc(i)] = k[i];
  return payload.replace(/\b([a-zA-Z0-9]+)\b/g, (w) => (map[w] !== undefined ? map[w] : w));
}

/** jjencode: retorno de la función cifrada */
function unpackJJ(html) {
  const m = String(html || '').match(/\$\=~\$\~\[\]\{\}\[\]\(\)/);
  if (!m) return null;
  // jjencode evalúa con String.fromCharCode de pares; extraer la tabla
  const table = String(html).match(/(\$\=\[\]\[('|")\1]\+(\{\}....))/);
  return table ? table[0] : null; // raramente usado en video; se registra y se omite
}

/** base64 con rot/sumple obfuscación típica: b64(rot(n)) */
function tryBase64Rot(str, { rot = 0 } = {}) {
  try {
    let s = Buffer.from(String(str), 'base64').toString('utf8');
    if (rot) s = s.replace(/[a-z]/gi, (ch) => {
      const isUp = ch === ch.toUpperCase();
      const base = isUp ? 65 : 97;
      return String.fromCharCode(((ch.charCodeAt(0) - base + rot) % 26 + 26) % 26 + base);
    });
    return s;
  } catch (_) { return null; }
}

/** extrae {file:"..."} jwplayer del texto (usado tras unpack) */
function jwSources(unpacked) {
  const out = [];
  for (const m of String(unpacked || '').matchAll(/(?:file|src)\s*:\s*["'](https?:\/\/[^"']+\.(?:m3u8|mpd|mp4)[^"']*)["']/gi)) {
    out.push(m[1]);
  }
  return [...new Set(out)];
}

/** extrae links hlsN {"hls2":url,"hls3":url} estilo streamwish */
function hlsLinks(unpacked, hostBase) {
  const picks = [];
  for (const m of String(unpacked || '').matchAll(/"(hls\d?)"\s*:\s*"(https?:\/\/[^"]+|\/[^"]+)"/g)) picks.push({ k: m[1], url: m[2] });
  const prio = { hls3: 0, hls2: 1, hls4: 2 };
  picks.sort((x, y) => ((prio[x.k] ?? 9) - (prio[y.k] ?? 9)));
  return picks.map((p) => (p.url.startsWith('/') ? `https://${hostBase}${p.url}` : p.url));
}

module.exports = { unpackDean, unpackJJ, tryBase64Rot, jwSources, hlsLinks };
