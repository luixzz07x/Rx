// ─────────────────────────────────────────────────────────────
// ANIMAX · STREAMING (mini-servicio independiente · puerto 3031)
//
// EL FIX DEL VIDEO ENTRECORADO:
// Antes TODOS los segmentos .ts de HLS y los rangos Range de los
// MP4 pasaban por la route handler /api/v1/stream de Next.js en
// modo DEV: cada petición cargaba ~300-800 ms de overhead del
// framework. hls.js consume un segmento cada 2-6 s; si cada
// segmento tarda más de lo que dura, el búfer se vacía y el
// video se congela cada 1-2 segundos (exactamente el bug).
//
// Este servicio es un proxy de BYTES puro sobre Bun.serve:
//   · Cero overhead de framework: de red a red en ~1-5 ms.
//   · Bun fetch trae pool de conexiones con keep-alive nativo.
//   · Los hosts que rechazan la huella TLS de Bun van por curl
//     con stdout EN VIVO (sin esperas de sondeo: se lee el primer
//     chunk y el resto fluye directo a la respuesta).
//   · Playlist m3u8 reescrita: los segmentos pasan por AQUÍ
//     (via gateway: /api/v1/stream?XTransformPort=3031&url=…).
//   · Range/206 con síntesis de Content-Range (fix Chromium).
//   · Extractores de embed autocontenidos (Mp4Upload, YourUpload,
//     StreamTape, Dood, Ok.ru, familia packer, genérico).
//
// Endpoints (el gateway enruta por ?XTransformPort=3031):
//   GET  /api/v1/stream?url={video|embed}&ref={referer}&raw=1
//   GET  /salud
// ─────────────────────────────────────────────────────────────

import * as fs from "fs";

const PUERTO = 3031;
const arranque = Date.now();
const RAIZ = "/home/z/my-project";

/* ── Stats ── */
const stats = {
  peticiones: 0,
  segmentos: 0,
  playlists: 0,
  embeds: 0,
  errores: 0,
};

/* ── UAs (misma lista que la app) ─────────────────────────────
 * FIX STALLS: antes se rotaba el UA en CADA petición y los CDNs
 * que ligan sus tokens al User-Agent respondían 403 intermitentes
 * → el búfer se vaciaba → el video se congelaba cada 1-2 s. Ahora
 * hay AFINIDAD DE UA POR HOST (TTL 30 min): cada host conserva SU
 * UA durante toda la sesión de streaming — para el CDN somos el
 * mismo navegador de principio a fin. */
const UAS = [
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36",
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0.0.0 Safari/537.36",
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.3 Safari/605.1.15",
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:123.0) Gecko/20100101 Firefox/123.0",
];
let uaIdx = 0;

const UA_TTL = 30 * 60 * 1000;
const uaPorHost = new Map<string, { ua: string; exp: number }>();

/** UA del host con afinidad 30 min; sin host → rotación pura. */
function UA(host = ""): string {
  if (host) {
    const e = uaPorHost.get(host);
    if (e && Date.now() < e.exp) return e.ua;
  }
  uaIdx = (uaIdx + 1) % UAS.length;
  const ua = UAS[uaIdx];
  if (host) uaPorHost.set(host, { ua, exp: Date.now() + UA_TTL });
  return ua;
}

/** Hostname de una URL ("" si no se puede parsear — best effort). */
function hostDe(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
}

/* ══════════════════════════════════════════════════════════════
 * WHITELIST DE HOSTS · compartida con la app por archivo
 * (db/hosts-aprendidos.json). La app (workers de Next) y este
 * servicio leen/escriben el mismo archivo: así el host que el
 * scraping aprende hoy lo sirve el proxy mañana.
 * ══════════════════════════════════════════════════════════════ */

const ARCHIVO_HOSTS = `${RAIZ}/db/hosts-aprendidos.json`;

const HOSTS_ESTATICOS = new Set<string>(
  [
    // reproductores/CDNs de video (espejo de hosts.ts de la app)
    "mp4upload.com", "yourupload.com", "vidcache.net", "streamtape.com", "streamtape.to",
    "stape.net", "dood.to", "doodstream.com", "dood.la", "dood.wf", "dood.yt", "ds2play.com",
    "d000d.com", "d0000d.com", "ok.ru", "voe.sx", "voe-un-block.com", "player.zilla-networks.com",
    "mega.nz", "1fichier.com", "transfer.it", "fembed.com", "streamsb.net", "vidmoly.net",
    "filemoon.sx", "mixdrop.co", "mixdrop.top", "streamlare.io", "byseapuix.com",
    "sfastwish.com", "hgcloud.to", "embedwish.com", "bysekoze.com", "byselapuix.com",
    "ryderjet.com", "uqload.com", "uqload.cx", "uqload.io", "animeav1.uns.bio", "uns.bio",
    "hqq.tv", "hqq.to", "my.mail.ru", "mail.ru", "jkanime.net", "zilla-networks.com",
    "mxdrop.to", "sendvid.com", "vidhidehub.com", "vidhide.com", "vidhidevip.com", "luluvid.com",
    "savefiles.com", "hglink.to", "listeamed.net", "bysezoxexe.com", "burstcloud.co",
    "flaswish.com", "ghbrisk.com", "dhtpre.com", "4meplayer.com", "p2pstream.vip",
    "upns.pro", "embedsb.com", "streamwish.net", "voeunblocked.com",
    "uqload.vc", "mxdrop.click", "filemoon.to", "streamtape.net", "doodstream.co",
    "t.me", "telegram.me", "telegram.org", "telesco.pe",
    "mxcontent.net", "dramiyos-cdn.com", "vidhidecdn.com", "vhcdn.com", "cdnwish.com",
    "megacloud.tv", "cdnyard.org", "movieshunt.tv", "mhcdn.net", "desixclip.net",
    "bigwish.cc", "moonplayer.sbs", "goloadcdn.com",
    // CDNs HLS/MP4 genéricos vistos en la red hispana
    "vidstr.net", "vidpro.net", "dxplay.cc", "bwstreamvid.com", "embtaku.pro", "vidhidepro.com",
  ].map((h) => h.replace(/^www\./, ""))
);

let hostsAprendidos = new Set<string>();
let mtimeHosts = 0;
function recargarHostsSiCambio(): void {
  try {
    const st = fs.statSync(ARCHIVO_HOSTS);
    if (st.mtimeMs === mtimeHosts) return;
    mtimeHosts = st.mtimeMs;
    const datos = JSON.parse(fs.readFileSync(ARCHIVO_HOSTS, "utf8")) as { hosts?: string[] };
    hostsAprendidos = new Set((datos.hosts ?? []).filter((h) => typeof h === "string"));
  } catch { /* sin archivo: solo estáticos */ }
}

function aprenderHosts(urls: string[]): void {
  let nuevos = false;
  for (const u of urls) {
    if (!u || !/^https?:\/\//.test(u)) continue;
    try {
      const h = new URL(u).hostname.replace(/^www\./, "");
      if (h && !hostsAprendidos.has(h)) {
        hostsAprendidos.add(h);
        nuevos = true;
      }
    } catch { /* ignora */ }
  }
  if (nuevos) {
    try {
      fs.mkdirSync(`${RAIZ}/db`, { recursive: true });
      fs.writeFileSync(ARCHIVO_HOSTS, JSON.stringify({ hosts: [...hostsAprendidos] }, null, 2));
      mtimeHosts = fs.statSync(ARCHIVO_HOSTS).mtimeMs;
    } catch { /* sin permiso: queda en RAM */ }
  }
}

/** ¿Está permitido hacer proxy de este host? El stream llega de
 *  la propia app (streamUrl construido por el backend) o de un
 *  playlist ya reescrito, así que los hosts aprendidos cubren. */
function hostPermitido(host: string): boolean {
  const h = (host || "").toLowerCase().replace(/^www\./, "");
  if (HOSTS_ESTATICOS.has(h)) return true;
  for (const p of HOSTS_ESTATICOS) if (h === p || h.endsWith("." + p)) return true;
  if (hostsAprendidos.has(h)) return true;
  for (const p of hostsAprendidos) if (h === p || h.endsWith("." + p)) return true;
  return false;
}

/* ══════════════════════════════════════════════════════════════
 * CLASIFICACIÓN POR HOST: "fetch" (Bun sirve) | "curl" (huella
 * TLS rechazada). TTL 6 h. Sin gastar una petición condenada.
 * ══════════════════════════════════════════════════════════════ */

const CLASIF_TTL = 6 * 3600 * 1000;
const clasif = new Map<string, { modo: "fetch" | "curl"; exp: number }>();

function clasificacionHost(hostname: string): "fetch" | "curl" | null {
  const e = clasif.get(hostname);
  if (!e) return null;
  if (Date.now() > e.exp) {
    clasif.delete(hostname);
    return null;
  }
  return e.modo;
}
function marcarHost(hostname: string, modo: "fetch" | "curl"): void {
  clasif.set(hostname, { modo, exp: Date.now() + CLASIF_TTL });
}

/* ══════════════════════════════════════════════════════════════
 * EXTRACTORES DE EMBED (autocontenidos — copia probada del
 * agregador + del route original, sin dependencias)
 * ══════════════════════════════════════════════════════════════ */

const PLACEHOLDER = [
  /test-videos\.co\.uk/i,
  /\/static\/hero\.mp4/i,
  /big[_-]?buck[_-]?bunny/i,
  /sample[_-]?video/i,
  /w3schools\.com\/images/i,
  /commondatastorage\.googleapis\.com\/gtv-videos-bucket\/sample/i,
];
function esPlaceholder(url: string): boolean {
  return PLACEHOLDER.some((p) => p.test(url));
}

/** Desempaqueta eval(p,a,c,k,e,d) (Dean Edwards) 1-5 niveles. */
function desempaquetar(html: string): string {
  let actual = html;
  for (let i = 0; i < 5; i++) {
    const m = actual.match(
      /return p\}\('([\s\S]*?)',\s*(\d+)\s*,\s*(\d+)\s*,\s*'([\s\S]*?)'\.split\('\|'\)/
    );
    if (!m) break;
    const [, p, aS, cS, kS] = m;
    const a = parseInt(aS, 10);
    const c = parseInt(cS, 10);
    const k = kS.split("|");
    if (!p || !a || !c) break;
    let texto = p;
    for (let idx = c - 1; idx >= 0; idx--) {
      const val = idx < k.length ? k[idx] : "";
      if (!val) continue;
      const token = idx.toString(a);
      if (token) texto = texto.replace(new RegExp(`\\b${token}\\b`, "g"), val);
    }
    texto = texto.replace(/\\'/g, "'").replace(/\\"/g, '"');
    if (texto === actual) break;
    actual = texto;
  }
  return actual;
}

/** Busca un link directo .mp4/.m3u8 en texto. */
function buscarDirecto(texto: string): { url: string; tipo: "mp4" | "m3u8" } | null {
  if (!texto) return null;
  const patrones = [
    /(?:file|src|url|source|video)\s*[:=]\s*["'](https?:\/\/[^"'\s\\]+\.(?:m3u8|mp4)(?:\?[^"'\s\\]*)?)["']/i,
    /["'](\/\/[a-z0-9.\-]+\.[a-z]{2,}\/[^"'\s\\]+\.(?:mp4|m3u8)(?:\?[^"'\s\\]*)?)["']/i,
    /["'](https?:\/\/[^"'\s\\]+\.m3u8(?:\?[^"'\s\\]*)?)["']/,
    /["'](https?:\/\/[^"'\s\\]+\.mp4(?:\?[^"'\s\\]*)?)["']/,
    /["'](https?:\/\/[^"'\s\\]+\/chunklist[^"'\s\\]*)["']/,
  ];
  for (const p of patrones) {
    const m = texto.match(p);
    if (m?.[1]) {
      let url = m[1];
      if (url.startsWith("//")) url = `https:${url}`;
      if (!/^https?:\/\//.test(url)) continue;
      if (esPlaceholder(url)) continue;
      if (/\.(?:js|css|png|jpe?g|gif|svg|woff)(\?|$)/i.test(url)) continue;
      return { url, tipo: /\.m3u8(\?|$)|\/chunklist/i.test(url) ? "m3u8" : "mp4" };
    }
  }
  return null;
}

/* ── HTTP texto: fetch primero, curl si el host está clasificado ── */
async function pedirTexto(url: string, referer?: string, timeoutMs = 8000, maxBytes = 1_000_000): Promise<string | null> {
  const host = hostDe(url);
  const modo = clasificacionHost(host);

  const viaFetch = async (): Promise<string | null> => {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const r = await fetch(url, {
        signal: ctrl.signal,
        redirect: "follow",
        headers: {
          "User-Agent": UA(host),
          Accept: "*/*",
          ...(referer ? { Referer: referer } : {}),
        },
      });
      if (!r.ok) return null;
      const txt = await r.text();
      if (/^<html|403 Forbidden|Just a moment/i.test(txt.slice(0, 100))) return null;
      return txt.slice(0, maxBytes);
    } catch {
      return null;
    } finally {
      clearTimeout(t);
    }
  };

  const viaCurl = async (): Promise<string | null> => {
    try {
      const p = Bun.spawn(
        [
          "curl", "-sL", "--max-time", String(Math.ceil(timeoutMs / 1000)),
          "-A", UA(host), "-H", "Accept: */*",
          ...(referer ? ["-e", referer] : []),
          "--compressed", url,
        ],
        { stdout: "pipe", stderr: "ignore" }
      );
      const salida = await new Response(p.stdout).text();
      const code = await p.exited;
      if (code !== 0 || salida.length === 0) return null;
      if (/^<html|403 Forbidden|Just a moment/i.test(salida.slice(0, 100))) return null;
      return salida.slice(0, maxBytes);
    } catch {
      return null;
    }
  };

  if (modo === "curl") return viaCurl();
  const t1 = await viaFetch();
  if (t1 != null) {
    marcarHost(host, "fetch");
    return t1;
  }
  marcarHost(host, "curl");
  return viaCurl();
}

/* ── Extractor completo de un embed → directo ── */
async function extraerDirecto(url: string): Promise<{ url: string; tipo: "mp4" | "m3u8"; referer?: string } | null> {
  if (/\.m3u8(\?|$)/i.test(url)) return esPlaceholder(url) ? null : { url, tipo: "m3u8" };
  if (/\.mp4(\?|$)/i.test(url)) return esPlaceholder(url) ? null : { url, tipo: "mp4" };

  const html = await pedirTexto(url, url, 9000);
  if (!html) return null;
  stats.embeds++;

  // Mp4Upload: URL directa :puerto/d/…/video.mp4
  let m = html.match(/https?:\/\/[a-z0-9.\-]*mp4upload\.com:\d+\/d\/[a-z0-9]+\/video\.mp4[^"'\s]*/i);
  if (m) return { url: m[0], tipo: "mp4", referer: url };

  // YourUpload: file: 'https://…mp4'
  m = html.match(/file\s*:\s*['"]([^'"]+\.mp4[^'"]*)['"]/i);
  if (m) return { url: m[1], tipo: "mp4", referer: url };

  // StreamTape: robotlink → get_video
  const rt = html.match(/robotlink[^=]*=\s*['"]([^'"]{25,})['"]/);
  if (rt) {
    const idx = rt[1].indexOf("get_video");
    if (idx > 0) {
      const cola = rt[1].slice(0, idx + 200);
      const mUrl = cola.match(/\/\/[^"']+get_video[^"']*/);
      if (mUrl) return { url: `https:${mUrl[0].replace(/[\s"']+$/, "")}`, tipo: "mp4" };
    }
  }

  // Dood: pass_md5 real
  const mHost = url.match(/https?:\/\/([^/]+)\/e\/([a-z0-9]+)/i);
  const mPass = html.match(/\/pass_md5\/([^'"\/]+)/);
  if (mHost && mPass) {
    const token = await pedirTexto(`https://${mHost[1]}/pass_md5/${mPass[1]}`, url, 5000, 4096);
    if (token) {
      const mCdn = html.match(/window\.\w+\s*=\s*['"]([^'"]*\/[^'"]*)['"]/);
      const cdn = mCdn ? mCdn[1].replace(/\/$/, "") : `https://${mHost[1]}`;
      const extra = ["comment", String(Math.random()).slice(2, 9), "1", "1"].join("-");
      return { url: `${cdn}/${token}${extra}?token=${mPass[1]}&expiry=${Date.now()}`, tipo: "mp4", referer: url };
    }
  }

  // Ok.ru: data-options (hasta 3 decodificaciones)
  const mAttr = html.match(/data-options="([^"]+)"/);
  if (mAttr) {
    let dec = mAttr[1];
    for (let i = 0; i < 3; i++) {
      try {
        const paso = decodeURIComponent(dec);
        if (paso === dec) break;
        dec = paso.replace(/\\?"/g, '"');
      } catch {
        break;
      }
    }
    const mSrc =
      dec.match(/"movie"\s*:\s*\{[\s\S]{0,400}?"src"\s*:\s*"([^"]+)"/) ||
      dec.match(/"src"\s*:\s*"([^"]+)"/);
    if (mSrc && /^https?:\/\//.test(mSrc[1])) {
      return { url: mSrc[1], tipo: /\.m3u8/.test(mSrc[1]) ? "m3u8" : "mp4", referer: url };
    }
  }

  // Familia StreamWish/FileMoon/Uqload/MixDrop/VidHide: packer
  const plano = desempaquetar(html);
  const directo = buscarDirecto(plano) ?? buscarDirecto(html);
  if (directo) return { ...directo, referer: url };

  return null;
}

/* ══════════════════════════════════════════════════════════════
 * REESCRITURA DE PLAYLISTS · los segmentos pasan por AQUÍ
 * (URL absoluta del gateway con XTransformPort=3031)
 * ══════════════════════════════════════════════════════════════ */

function urlProxy(url: string, referer: string | undefined, raw: boolean): string {
  const u = encodeURIComponent(url);
  const r = referer ? `&ref=${encodeURIComponent(referer)}` : "";
  const w = raw ? "&raw=1" : "";
  return `/api/v1/stream?XTransformPort=${PUERTO}&url=${u}${r}${w}`;
}

function esPlaylist(lineaAbs: string): boolean {
  return /\.m3u8(\?|$)/i.test(lineaAbs) || /\/m3u8\//i.test(lineaAbs);
}

/** Reescribe un m3u8: segmentos → raw passthrough; variantes/keys
 *  → re-escritura al pedirlos. */
function servirPlaylist(texto: string, destino: string, referer: string | undefined): Response {
  const lineas = texto.split("\n").map((linea) => {
    const l = linea.trim();
    if (!l || l.startsWith("#")) {
      if (l.includes('URI="')) {
        return l.replace(/URI="([^"]+)"/, (_m, uri: string) => {
          const abs = new URL(uri, destino).toString();
          return `URI="${urlProxy(abs, referer, !esPlaylist(abs))}"`;
        });
      }
      return l;
    }
    try {
      const abs = new URL(l, destino).toString();
      return urlProxy(abs, referer, !esPlaylist(abs));
    } catch {
      return l;
    }
  });
  stats.playlists++;
  return new Response(lineas.join("\n"), {
    status: 200,
    headers: {
      "Content-Type": "application/vnd.apple.mpegurl",
      "Cache-Control": "public, max-age=60",
      "Access-Control-Allow-Origin": "*",
    },
  });
}

/* ══════════════════════════════════════════════════════════════
 * CONTENT-RANGE SINTÉTICO · CDNs que responden 206 SIN la
 * cabecera rompen <video> en Chromium (error 4). Sonda 1 byte.
 * ══════════════════════════════════════════════════════════════ */

const TTL_TAMANO = 5 * 60 * 1000;
const tamanoPorUrl = new Map<string, { total: number | null; exp: number }>();

function parsearTotalDeContentRange(cr: string | null): number | null {
  if (!cr) return null;
  const m = /bytes\s+\d+-\d+\/(\d+)/i.exec(cr);
  return m ? parseInt(m[1], 10) : null;
}

async function obtenerTotal(destino: string, referer: string | undefined): Promise<number | null> {
  const cache = tamanoPorUrl.get(destino);
  if (cache && Date.now() < cache.exp) return cache.total;
  let total: number | null = null;
  try {
    const r = await fetch(destino, {
      headers: {
        "User-Agent": UA(hostDe(destino)),
        Accept: "*/*",
        Range: "bytes=0-0",
        ...(referer ? { Referer: referer } : {}),
      },
    });
    total =
      parsearTotalDeContentRange(r.headers.get("content-range")) ??
      (r.headers.get("content-length") ? parseInt(r.headers.get("content-length") as string, 10) : null);
  } catch {
    total = null;
  }
  tamanoPorUrl.set(destino, { total, exp: Date.now() + TTL_TAMANO });
  return total;
}

async function asegurarContentRange(
  cab: Headers,
  destino: string,
  referer: string | undefined,
  rangeCliente: string | undefined,
  estado: number
): Promise<void> {
  if (estado !== 206) return;
  if (cab.get("content-range")) return;
  if (!rangeCliente) return;
  const m = /bytes\s*=\s*(\d+)-(\d*)/i.exec(rangeCliente);
  if (!m) return;
  const inicio = parseInt(m[1], 10);
  const total = await obtenerTotal(destino, referer);
  if (total == null || !Number.isFinite(total) || total <= 0) return;
  const fin = m[2] ? Math.min(parseInt(m[2], 10), total - 1) : total - 1;
  cab.set("Content-Range", `bytes ${inicio}-${fin}/${total}`);
  cab.set("Content-Length", String(fin - inicio + 1));
}

/* ══════════════════════════════════════════════════════════════
 * STREAMING DE BINARIOS · fetch (camino rápido) y curl (hosts
 * con huella TLS bloqueada) con stdout EN VIVO.
 * ══════════════════════════════════════════════════════════════ */

function json(data: unknown, estado = 200): Response {
  return new Response(JSON.stringify(data), {
    status: estado,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*" },
  });
}

/** Binario via fetch de Bun: la respuesta se reenvía tal cual
 *  (streaming nativo con backpressure). */
async function binarioViaFetch(
  destino: string,
  referer: string | undefined,
  range: string | undefined,
  esRaw: boolean
): Promise<Response | null> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 30_000);
  try {
    const f = await fetch(destino, {
      signal: ctrl.signal,
      redirect: "follow",
      headers: {
        "User-Agent": UA(hostDe(destino)),
        Accept: "*/*",
        ...(range ? { Range: range } : {}),
        ...(referer ? { Referer: referer } : {}),
      },
    });
    const tipo = (f.headers.get("content-type") || "").toLowerCase();
    const bloqueo146 = tipo.includes("text/html") && (f.headers.get("content-length") || "999") === "146";
    // ══ HTML/TEXTO DISFRAZADO DE 206: tokens caducados (vidcache/yourupload
    // responde 401 HTML/texto con status engañoso tras el redirect) que
    // mataban el <video> con readyState 0 PARA SIEMPRE (bug «el video no
    // arranca»). Cualquier text/* en una petición de video/Range = fallo
    // → curl → si también falla, 502 y el reproductor hace failover YA. ══
    const tipoTexto = tipo.includes("text/html") || tipo.includes("text/plain");
    const htmlInvalido =
      tipoTexto &&
      (range !== undefined || /\.(mp4|m3u8|ts|mpd|mkv|webm|mov|avi)(\?|$)/i.test(destino));
    const okLista = f.ok && !bloqueo146 && !htmlInvalido;
    if (!okLista || !f.body) {
      return null; // → curl
    }

    // Playlist detectada por content-type o URL
    if (!esRaw && (/mpegurl|x-mpegurl/.test(tipo) || /\.m3u8(\?|$)/i.test(destino) || /\/m3u8\//i.test(destino))) {
      const texto = await f.text();
      return servirPlaylist(texto, destino, referer);
    }

    const cab = new Headers();
    for (const h of ["content-type", "content-length", "accept-ranges", "content-range", "etag", "last-modified"]) {
      const v = f.headers.get(h);
      if (v) cab.set(h, v);
    }
    if (!cab.has("content-type")) cab.set("content-type", /\.mp4/i.test(destino) ? "video/mp4" : "application/octet-stream");
    cab.set("Cache-Control", "public, max-age=3600");
    cab.set("Accept-Ranges", "bytes");
    cab.set("Access-Control-Allow-Origin", "*");
    await asegurarContentRange(cab, destino, referer, range, f.status === 206 ? 206 : 200);
    return new Response(f.body, { status: f.status === 206 ? 206 : 200, headers: cab });
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

/** Binario via curl: stdout EN VIVO — lee SOLO el primer chunk para
 *  validar (403/HTML/playlist) y el resto fluye directo. */
async function binarioViaCurl(
  destino: string,
  referer: string | undefined,
  range: string | undefined,
  esRaw: boolean,
  aborto: AbortSignal
): Promise<Response> {
  const args = [
    "-sL", "--max-time", "120", "-A", UA(hostDe(destino)), "-H", "Accept: */*",
    ...(range ? ["-H", `Range: ${range}`] : []),
    ...(referer ? ["-H", `Referer: ${referer}`] : []),
    "--compressed", destino,
  ];
  const proc = Bun.spawn(["curl", ...args], { stdout: "pipe", stderr: "ignore" });
  aborto.addEventListener("abort", () => {
    try { proc.kill(); } catch { /* ya murió */ }
  });

  // ── v3 · FIX CRÍTICO: el stdout de Bun.spawn es un ReadableStream
  //    (NO un EventEmitter). .once() no existe → TypeError → 502
  //    instantáneo → el reproductor rotaba fuentes EN BUCLE INFINITO.
  //    Ahora: reader.read() con timeout de 10 s.
  const reader = (proc.stdout as unknown as ReadableStream<Uint8Array>).getReader();
  const primerChunk: Buffer | null = await Promise.race([
    (async () => {
      const { done, value } = await reader.read();
      return done ? Buffer.alloc(0) : Buffer.from(value ?? new Uint8Array(0));
    })(),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), 10_000)),
  ]);

  if (primerChunk === null) {
    try { proc.kill(); } catch {}
    return json({ ok: false, error: "streaming falló (sin datos)" }, 502);
  }
  if (primerChunk.length === 0) {
    try { proc.kill(); } catch {}
    return json({ ok: false, error: "streaming falló (vacío)" }, 502);
  }
  if (primerChunk.subarray(0, 200).includes(Buffer.from("403 Forbidden"))) {
    try { proc.kill(); } catch {}
    return json({ ok: false, error: "streaming falló (403)" }, 502);
  }

  const txt = primerChunk.subarray(0, 1024).toString("utf8");
  // Playlist: recoger el cuerpo completo (pequeño) y reescribir
  if (!esRaw && txt.includes("#EXTM3U")) {
    let resto = "";
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        resto += Buffer.from(value).toString("utf8");
      }
    } catch { /* proceso muerto: con lo leído basta */ }
    try { proc.kill(); } catch {}
    return servirPlaylist(txt + resto, destino, referer);
  }
  // HTML/texto de error disfrazado de 200/206: «401 Unauthorized»,
  // «403 Forbidden», páginas de bloqueo… NUNCA se sirve como video
  // (el <video> se cuelga en readyState 0 para siempre).
  // v2 · también <script>/<style>/<head>/<body>/<meta>/<iframe> al
  // INICIO del chunk: streamtape/adserves empiezan así sus páginas.
  const cabeza = txt.slice(0, 300);
  if (
    /^\s*<(!doctype|html|head|body|script|style|meta|iframe|\?xml|!--)/i.test(cabeza) ||
    /\s*(40[1345]|50[0234])\s+(unauthorized|forbidden|not\s*found|gateway|bad)/i.test(cabeza) ||
    /^\s*(unauthorized|forbidden|access\s*denied)\b/i.test(cabeza.trim())
  ) {
    try { proc.kill(); } catch {}
    return json({ ok: false, error: "streaming falló (página de error del CDN)" }, 502);
  }

  // ── Binario: primer chunk + resto EN VIVO (vía reader del
  //    ReadableStream de Bun, con backpressure natural) ──
  const stream = new ReadableStream<Uint8Array>({
    async start(ctrl) {
      try { ctrl.enqueue(new Uint8Array(primerChunk)); } catch { try { proc.kill(); } catch {} }
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          try { ctrl.enqueue(value); } catch { try { proc.kill(); } catch {} break; }
        }
      } catch { /* el CDN cortó: se cierra limpio */ }
      try { ctrl.close(); } catch {}
    },
    cancel() {
      try { reader.cancel(); } catch {}
      try { proc.kill(); } catch {}
    },
  });

  const cab = new Headers();
  cab.set("content-type", /\.mp4/i.test(destino) ? "video/mp4" : "application/octet-stream");
  cab.set("accept-ranges", "bytes");
  cab.set("cache-control", "public, max-age=3600");
  cab.set("Access-Control-Allow-Origin", "*");
  await asegurarContentRange(cab, destino, referer, range, range ? 206 : 200);
  return new Response(stream, { status: range ? 206 : 200, headers: cab });
}

/* ══════════════════════════════════════════════════════════════
 * HANDLER PRINCIPAL
 * ══════════════════════════════════════════════════════════════ */

/* ── AD-BLOCK ANIMAX (tipo AdBlockPlus, en el proxy de bytes) ──
 * Ningún dominio de anuncios/trackers toca el reproductor: se
 * corta en el proxy con un 204 vacío. Aplica a playlists con
 * cuñas publicitarias, píxeles y redirecciones de adservers. */
const AD_BLOQUEOS: RegExp[] = [
  /(^|\.)(adservice|adserver|adnetwork|adcdn|admob|adsystem)\b/i,
  /doubleclick|googlesyndication|googleadservices|adservice\.google/i,
  /(^|\.)popads\.|popcash|propellerads|adsterra|hilltopads|onclickads/i,
  /(^|\.)(exoclick|juicyads|trafficjunky|trafficfactory)\b/i,
  /(^|\.)(scorecardresearch|quantserve|chartbeat|moatads|adsafeprotected)\b/i,
  /(^|\.)(analytics|telemetry|beacon|pixel|track(er|ing)?)\d*\.[a-z0-9-]+\.(com|net|io)/i,
  /subgumgutwise|prebid|smartadserver|rubiconproject|criteo|pubmatic|openx/i,
  /(^|\.)(ad-?banner|ad-?frame|ad-?script|banner-?ad)s?\b/i,
];
function esAnuncio(host: string): boolean {
  return AD_BLOQUEOS.some((re) => re.test(host));
}

const servidor = Bun.serve({
  port: PUERTO,
  idleTimeout: 255,

  async fetch(req) {
    const u = new URL(req.url);

    // CORS preflight (por si la web lo llama directo)
    if (req.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
          "Access-Control-Allow-Headers": "*",
        },
      });
    }

    if (u.pathname === "/salud") {
      return json({
        ok: true,
        servicio: "animax-streaming", version: "v2-guard",
        puerto: PUERTO,
        uptimeS: Math.round((Date.now() - arranque) / 1000),
        stats,
        hostsAprendidos: hostsAprendidos.size,
        hostsCurl: [...clasif.values()].filter((c) => c.modo === "curl" && Date.now() < c.exp).length,
      });
    }

    // Acepta /api/v1/stream (vía gateway) y /stream (directo)
    if (u.pathname !== "/api/v1/stream" && u.pathname !== "/stream") {
      return json({ ok: false, error: "ruta desconocida", rutas: ["/api/v1/stream", "/salud"] }, 404);
    }

    stats.peticiones++;
    const url = u.searchParams.get("url");
    const ref = u.searchParams.get("ref") || undefined;
    const raw = u.searchParams.get("raw") === "1";
    if (!url || !/^https?:\/\//.test(url)) {
      return json({ ok: false, error: "url requerida" }, 400);
    }

    /* AD-BLOCK: los dominios de anuncios mueren aquí (204 vacío). */
    try {
      if (esAnuncio(new URL(url).hostname)) {
        return new Response(null, {
          status: 204,
          headers: { "Access-Control-Allow-Origin": "*", "Cache-Control": "public, max-age=86400" },
        });
      }
    } catch {
      /* url rara: sigue el flujo normal */
    }

    let destino = url;
    let referer = ref;
    let hostDestino = "";
    try {
      const pu = new URL(destino);
      hostDestino = pu.hostname;
      recargarHostsSiCambio();
      if (!hostPermitido(hostDestino)) {
        return json({ ok: false, error: "host no permitido" }, 403);
      }
    } catch {
      return json({ ok: false, error: "url inválida" }, 400);
    }

    const range = req.headers.get("range") || undefined;

    /* ── 1) Embed o link sin extensión: resolver a directo ── */
    if (!raw && !/(\.(mp4|m3u8)(\?|$)|\/m3u8\/)/i.test(destino)) {
      // ¿Es ya un HLS sin extensión? (vidhide …/hls2/…)
      const sonda = await pedirTexto(destino, referer, 6000, 8192);
      console.log(`[dbg-embed] ${hostDestino} sonda=${sonda ? `${sonda.length}B:${sonda.trimStart().slice(0, 40).replace(/\n/g, " ")}` : "NULL"}`);
      if (sonda && sonda.includes("#EXTM3U")) {
        return servirPlaylist(sonda, destino, referer);
      }
      const directo = await extraerDirecto(destino);
      if (!directo) {
        // ¿el cuerpo ES el binario?
        const cuerpo = sonda ?? "";
        if (!cuerpo || cuerpo.length === 0) {
          return json({ ok: false, error: "no se pudo extraer el video del reproductor" }, 422);
        }
        // v2 · GUARDA HTML AMPLIADA: streamtape responde su página de
        // error («errorsite») empezando con <script>, NO con <html> →
        // el guard anterior la dejaba pasar y el <video> recibía una
        // PÁGINA WEB como si fuera el video (readyState 0 eterno,
        // bug «se la pasa cargando y no reproduce nada»). Cualquier
        // MARCAUP al inicio del cuerpo = fallo → 422 → failover YA.
        const primeraEtiqueta = cuerpo.trimStart().slice(0, 300);
        if (
          !/^(#EXTM3U|%)/.test(cuerpo.trim()) &&
          /^<(!doctype|html|head|body|script|style|meta|iframe|\?xml|!--)/i.test(primeraEtiqueta)
        ) {
          return json({ ok: false, error: "el reproductor no devolvió video" }, 422);
        }
        // se sirve como binario más abajo
      } else {
        destino = directo.url;
        if (!referer) referer = directo.referer ?? destino;
        aprenderHosts([directo.url]);
        try {
          const u2 = new URL(destino);
          hostDestino = u2.hostname;
        } catch {
          return json({ ok: false, error: "url extraída inválida" }, 500);
        }
      }
    }

    /* ── 2) Segmento raw: passthrough ultra-rápido ── */
    if (raw) {
      stats.segmentos++;
    }

    /* ── 3) Camino primario: fetch de Bun ── */
    const modo = clasificacionHost(hostDestino);
    if (modo !== "curl") {
      const f = await binarioViaFetch(destino, referer, range, raw);
      if (f) {
        marcarHost(hostDestino, "fetch");
        return f;
      }
      marcarHost(hostDestino, "curl");
    }

    /* ── 4) Fallback quirúrgico: curl streaming en vivo ── */
    try {
      return await binarioViaCurl(destino, referer, range, raw, req.signal);
    } catch (e) {
      stats.errores++;
      console.error(`[streaming] ERROR path curl ${hostDestino}:`, e);
      return json({ ok: false, error: "streaming falló" }, 502);
    }
  },
});

console.log(`[animax-streaming] escuchando en :${servidor.port} · proxy de bytes puro (fix del video entrecortado)`);
