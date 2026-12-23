/**
 * lib/validate.js — validación real de medios y manifiestos.
 * Solo media_directo | manifiesto VALIDADOS se envían al reproductor.
 * Detecta el truco verificado 2026-12-21: segmentos PNG-falso con MPEG-TS dentro
 * (offset 70) y extensiones camufladas (.txt/.woff2/.image).
 */
const { fetchUrl } = require('./fetcher');

const REFERERS = {
  // verificado hoy: el CDN de streamwish exige referer del espejo player
  streamwish: 'https://hgplaycdn.com/',
};

function kindOfUrl(url) {
  const u = String(url);
  if (/\.m3u8(\?|$)/i.test(u) || /\.mpd(\?|$)/i.test(u) || /master\.txt(\?|$)/i.test(u) || /urlset/i.test(u)) return 'manifiesto';
  if (/\.mp4(\?|$)/i.test(u)) return 'media_directo';
  if (/\.(mkv|webm|m4v)(\?|$)/i.test(u)) return 'media_directo';
  if (/\/e\/|\/v\/|\/embed|streamtape|waaw|voe|filelions|streamwish|wolfstream|megaf /i.test(u)) return 'embed';
  return 'pagina';
}

async function validateMedia(url, conector, refererOverride) {
  const referer = refererOverride || REFERERS[conector] || null;
  const headers = referer ? { Referer: referer } : {};
  const r = await fetchUrl(url, { headers, timeoutMs: 12000, maxRedirects: 3 });
  const out = { estado: 'no_encontrado', evidencia: null };
  if (!r.ok || !r.body) { out.estado = r.status === 403 || r.status === 401 ? 'bloqueada' : 'no_encontrado'; out.status = r.status; return out; }
  const b = r.body;

  // manifiesto HLS
  const head = b.slice(0, 64).toString('utf8');
  if (head.startsWith('#EXTM3U')) {
    out.estado = 'disponible'; out.formato = 'hls';
    const txt = b.toString('utf8');
    out.bodyText = txt; // para detectar pistas de idioma (EXT-X-MEDIA) fuera
    out.evidencia = { tipo: 'm3u8', calidades: [...txt.matchAll(/RESOLUTION=(\d+x\d+)/g)].map((m) => m[1]) };
    // variante → segmento → firma TS-en-PNG
    const variant = (txt.match(/^(index-f\d[^#\s]*\.(?:txt|m3u8))$/m) || [])[1];
    if (variant) {
      const base = url.substring(0, url.lastIndexOf('/') + 1);
      const vres = await fetchUrl(base + variant, { headers, timeoutMs: 12000 });
      if (vres.ok && vres.body && vres.body.toString('utf8').startsWith('#EXTM3U')) {
        const vtxt = vres.body.toString('utf8');
        out.evidencia.variant = variant;
        out.evidencia.duracion = Math.round([...vtxt.matchAll(/#EXTINF:([\d.]+),/g)].reduce((s, m) => s + parseFloat(m[1]), 0));
        out.evidencia.segmentos = vtxt.split('\n').filter((l) => l && !l.startsWith('#')).length;
        const hostOfMaster = new URL(base).hostname;
        let seg = (vtxt.match(/^https?:\/\/\S+$/m) || [])[0];
        if (!seg) { const rel = (vtxt.match(/^\/\S+$/m) || [])[0]; if (rel) seg = `https://${hostOfMaster}${rel}`; }
        if (seg) {
          const sres = await fetchUrl(seg, { headers, timeoutMs: 12000 });
          if (sres.ok && sres.body && sres.body.length > 200) {
            out.evidencia.segmento = sniffSegment(sres.body);
          }
        }
      }
    }
    return out;
  }

  // MP4 directo: firma ftyp
  if (b.length > 12 && b.slice(4, 8).toString('ascii') === 'ftyp') {
    out.estado = 'disponible'; out.formato = 'mp4';
    out.evidencia = { tipo: 'mp4', firma: 'ftyp', bytes: b.length };
    return out;
  }
  // DASH: manifiesto XML <MPD …>
  {
    const headTxt = b.slice(0, 512).toString('utf8');
    if (headTxt.includes('<MPD')) {
      const txt = b.toString('utf8');
      out.estado = 'disponible'; out.formato = 'dash';
      out.evidencia = { tipo: 'mpd', representaciones: [...txt.matchAll(/<Representation/g)].length };
      return out;
    }
  }
  // MPEG-TS directo (sync 0x47 cada 188)
  if (b[0] === 0x47 && b[188] === 0x47) {
    out.estado = 'disponible'; out.formato = 'ts';
    out.evidencia = { tipo: 'mpegts', bytes: b.length };
    return out;
  }
  out.estado = 'invalido'; out.evidencia = { tipo: 'desconocido' };
  return out;
}

function sniffSegment(buf) {
  const isPng = buf[0] === 0x89 && buf[1] === 0x50;
  const off = isPng ? 70 : 0;
  const tsSync = buf[off] === 0x47 && buf[off + 188] === 0x47 && buf[off + 2 * 188] === 0x47;
  return { bytes: buf.length, png_contenedor: isPng, mpegts: tsSync, nota: isPng && tsSync ? 'TS dentro de PNG falso (offset 70)' : undefined };
}

module.exports = { validateMedia, kindOfUrl, sniffSegment, REFERERS };
