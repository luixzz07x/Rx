// ─────────────────────────────────────────────────────────────
// ANIMAX · AGREGADOR (mini-servicio independiente · puerto 3033)
//
// La "2ª puerta" del sistema unificado: un servidor SEPARADO que
// concentra la extracción+validación de TODOS los hosts de video.
//
// ¿Por qué separado?
//  · HUELLA TLS DISTINTA: usa curl (OpenSSL del sistema) donde el
//    fetch de Node/undici recibe 403 de Cloudflare — el mismo
//    embed que la puerta principal no puede extraer, aquí sí.
//  · OFFLOAD: la app principal le delega embeds y así duplica la
//    concurrencia de la carrera (vía local + vía agregador).
//  · DESPLIEGUE: en Render puede vivir como 2º servicio gratis
//    (render.yaml ya lo define) y la app lo llama por
//    AGREGADOR_URL. Sin esa variable, la app lo autodetecta en
//    localhost:3033 (desarrollo) o simplemente sigue sola.
//
// Endpoints (todos con CORS abierto para poder llamarse directo):
//   GET  /salud                 → estado del pool
//   GET  /resolver?embed=URL    → extrae + valida 1er frame de UN embed
//   GET  /carrera?urls=A|B|C    → carrera: el 1er frame validado gana
//   GET  /validar?url=U&ref=R   → valida un link directo ya extraído
// ─────────────────────────────────────────────────────────────

const PUERTO = 3033;
const arranque = Date.now();

/* ── Estadísticas del proceso ── */
const stats = {
  resoluciones: 0,
  carreras: 0,
  exitos: 0,
  fallos: 0,
  msPromedio: 0,
};

/* ── Curl disponible (Render/Native y la mayoría de imágenes) ── */
let curlOk: boolean | null = null;
async function curlDisponible(): Promise<boolean> {
  if (curlOk !== null) return curlOk;
  try {
    const p = Bun.spawn(["curl", "--version"], { stdout: "pipe", stderr: "pipe" });
    await p.exited;
    curlOk = p.exitCode === 0;
  } catch {
    curlOk = false;
  }
  return curlOk;
}
await curlDisponible();

/* ── HTTP con curl (huella TLS nativa) y fallback a fetch ── */
interface OpcionesHttp {
  referer?: string;
  timeoutMs?: number;
  rango?: string;
}

async function pedirTexto(url: string, op: OpcionesHttp = {}): Promise<string | null> {
  const tope = op.timeoutMs ?? 6000;
  if (await curlDisponible()) {
    try {
      const args = [
        "-sL", // silencioso + seguir redirecciones
        "--max-time", String(Math.ceil(tope / 1000)),
        "-A", UA(),
        "-H", "Accept: */*",
      ];
      if (op.referer) args.push("-e", op.referer);
      if (op.rango) args.push("-H", `Range: ${op.rango}`);
      args.push(url);
      const p = Bun.spawn(["curl", ...args], { stdout: "pipe", stderr: "pipe" });
      const salida = await new Response(p.stdout).text();
      const code = await p.exited;
      if (code === 0 && salida.length > 0) return salida;
      return null;
    } catch {
      /* cae a fetch */
    }
  }
  // fallback fetch (sin curl en el sistema)
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), tope);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      redirect: "follow",
      headers: {
        "User-Agent": UA(),
        Accept: "*/*",
        ...(op.referer ? { Referer: op.referer } : {}),
        ...(op.rango ? { Range: op.rango } : {}),
      },
    });
    if (!res.ok && res.status !== 206) return null;
    return await res.text();
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

/** Sonda de bytes: ¿sirve contenido de video de verdad? */
async function sondeoBytes(url: string, referer?: string): Promise<boolean> {
  const texto = await pedirTexto(url, { referer, rango: "bytes=0-1024", timeoutMs: 4000 });
  if (texto === null) return false;
  // Un HTML de error del CDN empieza por "<" — un .ts/.mp4 NO
  const recortado = texto.slice(0, 512).trimStart();
  return !(recortado.startsWith("<") || recortado.startsWith("{"));
}

const UAS = [
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36",
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.3 Safari/605.1.15",
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
];
let uaIdx = 0;
function UA(): string {
  uaIdx = (uaIdx + 1) % UAS.length;
  return UAS[uaIdx];
}

/* ── Placeholders (videos demo de embeds muertos) ── */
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

/* ── Desempaquetador eval(p,a,c,k,e,d) (familia StreamWish) ── */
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

/* ── Buscar un link directo en texto ── */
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
      return {
        url,
        tipo: /\.m3u8(\?|$)|\/chunklist/i.test(url) ? "m3u8" : "mp4",
      };
    }
  }
  return null;
}

/* ── Extractores por host ── */
type Directo = { url: string; tipo: "mp4" | "m3u8"; referer?: string };

async function extraer(url: string): Promise<Directo | null> {
  // ya es un link directo
  if (/\.m3u8(\?|$)/i.test(url)) return esPlaceholder(url) ? null : { url, tipo: "m3u8" };
  if (/\.mp4(\?|$)/i.test(url)) return esPlaceholder(url) ? null : { url, tipo: "mp4" };

  const html = await pedirTexto(url, { referer: url });
  if (!html) return null;

  // Mp4Upload: URL directa :puerto/d/…/video.mp4
  let m = html.match(/https?:\/\/[a-z0-9.\-]*mp4upload\.com:\d+\/d\/[a-z0-9]+\/video\.mp4[^"'\s]*/i);
  if (m) return { url: m[0], tipo: "mp4" };

  // YourUpload: file: 'https://…mp4'
  m = html.match(/file\s*:\s*['"]([^'"]+\.mp4[^'"]*)['"]/i);
  if (m) return { url: m[1], tipo: "mp4" };

  // StreamTape: robotlink → get_video
  const rt = html.match(/robotlink[^=]*=\s*['"]([^'"]{25,})['"]/);
  if (rt) {
    const idx = rt[1].indexOf("get_video");
    if (idx > 0) {
      const cola = rt[1].slice(0, idx + 200);
      const mUrl = cola.match(/\/\/[^"']+get_video[^"']*/);
      if (mUrl) {
        const u = `https:${mUrl[0].replace(/[\s"']+$/, "")}`;
        return { url: u, tipo: "mp4" };
      }
    }
  }

  // Dood: pass_md5 real
  const mHost = url.match(/https?:\/\/([^/]+)\/e\/([a-z0-9]+)/i);
  const mPass = html.match(/\/pass_md5\/([^'"\/]+)/);
  if (mHost && mPass) {
    const token = await pedirTexto(`https://${mHost[1]}/pass_md5/${mPass[1]}`, {
      referer: url,
      rango: "bytes=0-1024",
      timeoutMs: 4000,
    });
    if (token) {
      const mCdn = html.match(/window\.\w+\s*=\s*['"]([^'"]*\/[^'"]*)['"]/);
      const cdn = mCdn ? mCdn[1].replace(/\/$/, "") : `https://${mHost[1]}`;
      const extra = ["comment", String(Math.random()).slice(2, 9), "1", "1"].join("-");
      return { url: `${cdn}/${token}${extra}?token=${mPass[1]}&expiry=${Date.now()}`, tipo: "mp4" };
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
    const mSrc = dec.match(/"movie"\s*:\s*\{[\s\S]{0,400}?"src"\s*:\s*"([^"]+)"/) ||
      dec.match(/"src"\s*:\s*"([^"]+)"/);
    if (mSrc && /^https?:\/\//.test(mSrc[1])) {
      return { url: mSrc[1], tipo: /\.m3u8/.test(mSrc[1]) ? "m3u8" : "mp4" };
    }
  }

  // Familia StreamWish/FileMoon/Uqload/MixDrop…: desempaquetar y buscar
  const plano = desempaquetar(html);
  const directo = buscarDirecto(plano) ?? buscarDirecto(html);
  if (directo) {
    // el referer válido de esta familia es el host FINAL del embed
    return { ...directo, referer: url };
  }
  return null;
}

/* ── Validación del PRIMER FRAME ── */
async function validarPrimerFrame(d: Directo): Promise<number | null> {
  const t0 = Date.now();
  try {
    if (d.tipo === "m3u8") {
      const playlist = await pedirTexto(d.url, { referer: d.referer });
      if (!playlist || !playlist.startsWith("#EXTM3U")) return null;
      let base = d.url;
      let linea = primeraLinea(playlist);
      if (!linea) return null;
      if (/\.m3u8(\?|$)/i.test(linea)) {
        const varianteUrl = new URL(linea, base).toString();
        const variante = await pedirTexto(varianteUrl, { referer: d.referer });
        if (!variante || !variante.startsWith("#EXTM3U")) return null;
        base = varianteUrl;
        linea = primeraLinea(variante);
        if (!linea) return null;
      }
      const seg = new URL(linea, base).toString();
      if (!(await sondeoBytes(seg, d.referer))) return null;
      return Date.now() - t0;
    }
    if (!(await sondeoBytes(d.url, d.referer))) return null;
    return Date.now() - t0;
  } catch {
    return null;
  }
}

function primeraLinea(playlist: string): string | null {
  const linea = playlist
    .split("\n")
    .map((l) => l.trim())
    .find((l) => l && !l.startsWith("#"));
  return linea || null;
}

/* ── Cache negativo (embeds muertos: 30 min de castigo) ── */
const castigados = new Map<string, number>();
function estaCastigado(url: string): boolean {
  const exp = castigados.get(url);
  if (exp === undefined) return false;
  if (Date.now() < exp) return true;
  castigados.delete(url);
  return false;
}
function castigar(url: string): void {
  castigados.set(url, Date.now() + 30 * 60 * 1000);
}

/* ── Cache corto de resoluciones OK (10 min) ── */
const resueltos = new Map<string, { d: Directo; ms: number; exp: number }>();
function cacheResuelto(url: string): { d: Directo; ms: number } | null {
  const e = resueltos.get(url);
  if (!e) return null;
  if (Date.now() > e.exp) {
    resueltos.delete(url);
    return null;
  }
  return { d: e.d, ms: e.ms };
}

/* ── CORS abierto: la web puede llamarlo directo en producción ── */
const CABECERAS_CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
};

function json(data: unknown, estado = 200): Response {
  return new Response(JSON.stringify(data), { status: estado, headers: CABECERAS_CORS });
}

/* ── Resolver UN embed: extraer + validar frame ── */
async function resolverEmbed(embed: string) {
  stats.resoluciones++;
  if (estaCastigado(embed)) return { ok: false, error: "castigado" };
  const hit = cacheResuelto(embed);
  if (hit) return { ok: true, url: hit.d.url, tipo: hit.d.tipo, referer: hit.d.referer, ms: hit.ms, cache: true };

  const d = await extraer(embed);
  if (!d) {
    stats.fallos++;
    castigar(embed);
    return { ok: false, error: "sin link directo" };
  }
  const ms = await validarPrimerFrame(d);
  if (ms === null) {
    stats.fallos++;
    castigar(embed);
    return { ok: false, error: "sin frame real" };
  }
  stats.exitos++;
  stats.msPromedio = Math.round(stats.msPromedio === 0 ? ms : 0.7 * stats.msPromedio + 0.3 * ms);
  resueltos.set(embed, { d, ms, exp: Date.now() + 10 * 60 * 1000 });
  if (resueltos.size > 2000) {
    // limpia los expirados
    const ahora = Date.now();
    for (const [k, v] of resueltos) if (v.exp < ahora) resueltos.delete(k);
  }
  return { ok: true, url: d.url, tipo: d.tipo, referer: d.referer, ms };
}

/* ── Servidor ── */
const servidor = Bun.serve({
  port: PUERTO,
  async fetch(req) {
    const u = new URL(req.url);

    if (req.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CABECERAS_CORS });
    }

    if (u.pathname === "/salud") {
      return json({
        ok: true,
        servicio: "animax-agregador",
        puerto: PUERTO,
        uptimeS: Math.round((Date.now() - arranque) / 1000),
        curl: curlOk,
        stats,
        castigados: castigados.size,
      });
    }

    if (u.pathname === "/resolver") {
      const embed = u.searchParams.get("embed") || "";
      if (!/^https?:\/\//.test(embed)) {
        return json({ ok: false, error: "embed inválido" }, 400);
      }
      const r = await resolverEmbed(embed);
      return json(r, r.ok ? 200 : 404);
    }

    if (u.pathname === "/validar") {
      const url = u.searchParams.get("url") || "";
      const ref = u.searchParams.get("ref") || undefined;
      if (!/^https?:\/\//.test(url)) return json({ ok: false, error: "url inválida" }, 400);
      const tipo = /\.m3u8(\?|$)/i.test(url) ? "m3u8" : "mp4";
      const ms = await validarPrimerFrame({ url, tipo, referer: ref });
      return json({ ok: ms !== null, ms, tipo }, ms !== null ? 200 : 404);
    }

    // GET /carrera?urls=A|B|C — el primer frame validado GANA
    if (u.pathname === "/carrera") {
      stats.carreras++;
      const urls = (u.searchParams.get("urls") || "")
        .split("|")
        .map((s) => s.trim())
        .filter((s) => /^https?:\/\//.test(s) && !estaCastigado(s))
        .slice(0, 30);
      if (urls.length === 0) return json({ ok: false, error: "sin urls válidas" }, 400);
      const t0 = Date.now();
      const ganador = await Promise.race([
        ...urls.map(async (embed) => {
          const r = await resolverEmbed(embed);
          return r.ok ? { embed, ...r } : null;
        }),
        new Promise<null>((res) => setTimeout(() => res(null), 8000)),
      ]);
      if (!ganador) {
        return json({ ok: false, error: "nadie mostró frame", ms: Date.now() - t0 }, 404);
      }
      return json({ ok: true, ...ganador, msTotal: Date.now() - t0 });
    }

    return json({ ok: false, error: "ruta desconocida", rutas: ["/salud", "/resolver", "/carrera", "/validar"] }, 404);
  },
});

console.log(`[agregador] escuchando en :${servidor.port} · curl=${curlOk}`);
