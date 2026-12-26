// GET /api/v1/stream?url={video|embed}&ref={referer}
// Proxy de streaming ANIMAX:
//  - evita CORS en la web
//  - oculta el referer real (anti-hotlinking)
//  - soporta HTTP Range (arrastre/seek del reproductor)
//  - reescribe playlists .m3u8: los segmentos pasan por el proxy
//  - valida host contra whitelist (extractores + fuentes + hosts
//    aprendidos en caliente — ver src/lib/animax/hosts.ts)
//
// v8 · SIN SPAWN DE CURL EN EL CAMINO CALIENTE:
//  - fetch (undici con Agent keep-alive en Node) es el camino PRIMARIO
//    para todo (sondeos, embeds y binarios) con conexión reutilizada:
//    nada de abrir un proceso del SO por cada segmento .ts.
//  - Clasificación POR HOST en memoria: los CDNs que rechazan el
//    fingerprint TLS de undici (vidhide, dramiyos…) se marcan "curl"
//    la 1ª vez y de ahí en adelante van DIRECTO a curl — sin gastar
//    una petición condenada al 403 en cada segmento.
//  - curl queda como fallback quirúrgico solo para esos hosts.
import { NextRequest, NextResponse } from "next/server";
import { obtenerHttp, siguienteUA } from "@/lib/animax/http";
import { extraerDirecto, urlProxy } from "@/lib/animax/extractores";
import { hostPermitido, aprenderHosts } from "@/lib/animax/hosts";
import { execFile, spawn } from "child_process";
import { promisify } from "util";
import { Agent, fetch as undiciFetch } from "undici";

const execFileP = promisify(execFile);

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const HEADERS_PASSTHROUGH = new Set([
  "content-type", "content-length", "accept-ranges", "content-range", "etag", "last-modified",
]);

/* ── Keep-alive: Agent de undici con fetch del MISMO paquete. El
 * fetch GLOBAL de Node no acepta un Agent de undici npm ("fetch
 * failed" instantáneo) y todos los segmentos caían al fallback
 * curl (un proceso del SO por segmento). Con undiciFetch los
 * segmentos fluyen por conexiones persistentes — el seek y el
 * arranque del video son mucho más rápidos. */
const agenteKeepAlive = new Agent({
  connections: 64,
  // FIX STALLS: 4 s mataba la conexión ENTRE rangos → DNS+TLS de
  // nuevo por cada petición. 30 s (máx 60 s) mantiene viva la
  // sesión TCP/TLS mientras el reproductor pide sus rangos.
  keepAliveTimeout: 30_000,
  keepAliveMaxTimeout: 60_000,
});

type InitConAgente = RequestInit & { dispatcher?: unknown };

function fetchConAgente(url: string, init: RequestInit): Promise<Response> {
  const opts = { ...init, dispatcher: agenteKeepAlive };
  return undiciFetch(
    url,
    opts as unknown as Parameters<typeof undiciFetch>[1]
  ) as unknown as Promise<Response>;
}

/* ── AFINIDAD DE UA POR HOST (fix de los stalls) ───────────────
 * Rotar el User-Agent en CADA petición al CDN rompía la afinidad
 * de sesión de los CDNs que ligan sus tokens al UA → 403 inter-
 * mitentes → el búfer se vaciaba → el video se congelaba cada
 * 1-2 s. Ahora cada host conserva SU User-Agent durante 30 min:
 * para el CDN somos el mismo navegador toda la sesión. */
const UA_TTL = 30 * 60 * 1000;
const uaPorHost = new Map<string, { ua: string; exp: number }>();

function uaParaHost(hostname: string): string {
  const e = uaPorHost.get(hostname);
  if (e && Date.now() < e.exp) return e.ua;
  const ua = siguienteUA();
  uaPorHost.set(hostname, { ua, exp: Date.now() + UA_TTL });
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

/* ── v9 · ORIGIN DEL REFERER: CDNs nuevos (sv3.ibra.lat de nupload —
 * Rent a Girlfriend T3) exigen `Origin` además de `Referer` para los
 * segmentos .ts; sin él responden 403 aunque el referer sea correcto.
 * El Origin se deriva del referer (https://nupload.my/watch/x →
 * https://nupload.my). Solo se añade a hosts CROSS-SITE conocidos —
 * el resto de CDNs ignora Origin y no molesta. */
const HOSTS_QUIEREN_ORIGIN = /ibra\.lat|nupload\.|filemoon|mp4upload|yourupload|vidcache|streamtape|dood|uqload|mixdrop|vidhide|streamwish|sfastwish|hgcloud|embedwish/i;

function headersAntiHotlink(referer: string | undefined, host: string): Record<string, string> {
  if (!referer) return {};
  const base: Record<string, string> = { Referer: referer };
  if (HOSTS_QUIEREN_ORIGIN.test(host)) {
    try {
      base.Origin = new URL(referer).origin;
    } catch {
      /* referer raro: sin Origin */
    }
  }
  return base;
}

/* ── Clasificación por host: "directo" (undici sirve) | "curl" (TLS
 *  fingerprint rechazado). TTL 6 h: si el CDN arregla su filtro, se
 *  reintenta por undici sin reiniciar el servidor. */
const CLASIF_TTL = 6 * 3600 * 1000;
const clasif = new Map<string, { modo: "directo" | "curl"; exp: number }>();

function clasificacionHost(hostname: string): "directo" | "curl" | null {
  const e = clasif.get(hostname);
  if (!e) return null;
  if (Date.now() > e.exp) {
    clasif.delete(hostname);
    return null;
  }
  return e.modo;
}

function marcarHost(hostname: string, modo: "directo" | "curl"): void {
  clasif.set(hostname, { modo, exp: Date.now() + CLASIF_TTL });
}

/* ── FIX CRÍTICO · Content-Range sintético ──────────────────────
 * Algunos CDNs (vidcache…- yourupload) responden 206 SIN la cabecera
 * Content-Range. Chromium considera esa respuesta INVÁLIDA para un
 * <video> (MEDIA_ERR_SRC_NOT_SUPPORTED) aunque los bytes fluyan:
 * por eso el reproductor montaba el vídeo y lo soltaba con error 4.
 * Solución: sonda "Range: bytes=0-0" (1 byte) que devuelve
 * "Content-Range: bytes 0-0/TOTAL" → cacheamos TOTAL por URL 5 min
 * y sintetizamos Content-Range + Content-Length correctos. */
const TTL_TAMANO = 5 * 60 * 1000;
const tamanoPorUrl = new Map<string, { total: number | null; exp: number }>();

function parsearTotalDeContentRange(cr: string | null): number | null {
  if (!cr) return null;
  const m = /bytes\s+\d+-\d+\/(\d+)/i.exec(cr);
  return m ? parseInt(m[1], 10) : null;
}

/** Descubre el tamaño TOTAL de un vídeo con una sonda de 1 byte.
 *  Devuelve null si no se puede (CDN muerto) — en ese caso no se
 *  sintetiza nada y el comportamiento queda como antes.
 *  Timeouts ajustizados (5-6 s): esta sonda está en el camino del
 *  ARRANQUE del video; 8-9 s solo retenían el primer frame. */
async function obtenerTotal(
  destino: string,
  referer: string | undefined,
  esHostCurl: boolean
): Promise<number | null> {
  const clave = destino;
  const cache = tamanoPorUrl.get(clave);
  if (cache && Date.now() < cache.exp) return cache.total;
  let total: number | null = null;
  try {
    if (esHostCurl) {
      // Host bloqueado a undici → sonda con curl (cabeceras solamente)
      const { stdout } = await execFileP(
        "curl",
        [
          "-sIL", "--max-time", "5", "-A", uaParaHost(hostDe(destino)),
          "-H", "Accept: */*",
          "-H", "Range: bytes=0-0",
          ...(referer ? ["-H", `Referer: ${referer}`] : []),
          "--compressed", destino,
        ],
        { timeout: 6000 }
      );
      const m = /content-range:\s*bytes\s+\d+-\d+\/(\d+)/i.exec(stdout);
      const mLen = /content-length:\s*(\d+)/i.exec(stdout);
      total = m ? parseInt(m[1], 10) : mLen ? parseInt(mLen[1], 10) : null;
    } else {
      const r = await fetchConAgente(destino, {
        signal: AbortSignal.timeout(5000),
        headers: {
          "User-Agent": uaParaHost(hostDe(destino)),
          Accept: "*/*",
          Range: "bytes=0-0",
          ...headersAntiHotlink(referer, hostDe(destino)),
        },
      });
      total =
        parsearTotalDeContentRange(r.headers.get("content-range")) ??
        (r.headers.get("content-length") ? parseInt(r.headers.get("content-length") as string, 10) : null);
    }
  } catch {
    total = null;
  }
  tamanoPorUrl.set(clave, { total, exp: Date.now() + TTL_TAMANO });
  if (tamanoPorUrl.size > 500) {
    const ahora = Date.now();
    for (const [k, v] of tamanoPorUrl) if (ahora > v.exp) tamanoPorUrl.delete(k);
  }
  return total;
}

/** Añade Content-Range/Content-Length correctos a una respuesta 206
 *  cuando el CDN no los mandó. Devuelve las cabeceras modificadas. */
async function asegurarContentRange(
  cabeceras: Headers,
  destino: string,
  referer: string | undefined,
  rangeCliente: string | undefined,
  esHostCurl: boolean,
  estadoUpstream: number
): Promise<Headers> {
  if (estadoUpstream !== 206) return cabeceras;
  if (cabeceras.get("content-range")) return cabeceras; // el CDN fue correcto
  if (!rangeCliente) return cabeceras; // sin Range del cliente no hay nada que sintetizar
  const m = /bytes\s*=\s*(\d+)-(\d*)/i.exec(rangeCliente);
  if (!m) return cabeceras;
  const inicio = parseInt(m[1], 10);
  const total = await obtenerTotal(destino, referer, esHostCurl);
  if (total == null || !Number.isFinite(total) || total <= 0) return cabeceras;
  const fin = m[2] ? Math.min(parseInt(m[2], 10), total - 1) : total - 1;
  cabeceras.set("Content-Range", `bytes ${inicio}-${fin}/${total}`);
  cabeceras.set("Content-Length", String(fin - inicio + 1));
  return cabeceras;
}

export async function GET(req: NextRequest) {
  // ══ v12 · DELEGACIÓN AL MINI-SERVICIO DE BYTES (XTransformPort) ══
  // El gateway (Caddy) enruta ?XTransformPort=3031 directo al proxy
  // rápido de Bun. Cuando la petición llega AQUÍ (localhost:3000 sin
  // pasar por el gateway) se reenvía internamente al mismo servicio:
  // UN solo motor de streaming — una sola fuente de bugs — con los
  // extractores y las guardas HTML más nuevas siempre.
  const puertoMini = req.nextUrl.searchParams.get("XTransformPort");
  if (puertoMini && /^\d{3,5}$/.test(puertoMini)) {
    try {
      const params = new URLSearchParams(req.nextUrl.searchParams);
      params.delete("XTransformPort");
      const destinoMini = `http://localhost:${puertoMini}/api/v1/stream?${params.toString()}`;
      const r = await fetchConAgente(destinoMini, {
        headers: {
          accept: "*/*",
          ...(req.headers.get("range") ? { range: req.headers.get("range") as string } : {}),
        },
      });
      const cab = new Headers();
      for (const h of [
        "content-type", "content-length", "accept-ranges", "content-range", "etag", "last-modified",
      ]) {
        const v = r.headers.get(h);
        if (v) cab.set(h, v);
      }
      cab.set("Access-Control-Allow-Origin", "*");
      cab.set("Access-Control-Allow-Headers", "*");
      return new Response(r.body, { status: r.status, headers: cab });
    } catch {
      // mini-servicio caído → se continúa con el proxy local de abajo
    }
  }

  const url = req.nextUrl.searchParams.get("url");
  const ref = req.nextUrl.searchParams.get("ref") || undefined;
  if (!url) return NextResponse.json({ ok: false, error: "url requerido" }, { status: 400 });

  /* ── AD-BLOCK ANIMAX (tipo AdBlockPlus): los dominios de anuncios
   *  y trackers mueren aquí con un 204 vacío — nunca tocan el
   *  reproductor del usuario. ── */
  try {
    const hostAd = new URL(url).hostname;
    if (
      /(^|\.)(adservice|adserver|adnetwork|adcdn|admob|adsystem)\b/i.test(hostAd) ||
      /doubleclick|googlesyndication|googleadservices/i.test(hostAd) ||
      /(^|\.)popads\.|popcash|propellerads|adsterra|hilltopads/i.test(hostAd) ||
      /(^|\.)(exoclick|juicyads|trafficjunky|trafficfactory)\b/i.test(hostAd) ||
      /scorecardresearch|quantserve|moatads|adsafeprotected/i.test(hostAd) ||
      /subgumgutwise|prebid|smartadserver|criteo|pubmatic|openx/i.test(hostAd)
    ) {
      return new NextResponse(null, {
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
    const u = new URL(destino);
    hostDestino = u.hostname;
    if (!hostPermitido(u.hostname)) {
      return NextResponse.json({ ok: false, error: "host no permitido" }, { status: 403 });
    }
  } catch {
    return NextResponse.json({ ok: false, error: "url inválida" }, { status: 400 });
  }

  // Si es un embed (página de reproductor), resolvemos primero el directo.
  // raw=1 → el propio proxy pidió passthrough (segmentos HLS reescritos).
  const raw = req.nextUrl.searchParams.get("raw") === "1";
  if (!raw && !/(\.(mp4|m3u8)(\?|$)|\/m3u8\/)/i.test(destino)) {
    // FASE REPRODUCCIÓN TOTAL: hay enlaces HLS SIN extensión (p. ej.
    // vidhide …/hls2/01/01670/81eb23au) que NO son embeds HTML. Sondeo
    // de texto: fetch primero (0 spawns) y curl SOLO si el host está
    // clasificado como "curl" o el fetch acaba de fallar.
    const modo = clasificacionHost(hostDestino);
    let sonda: string | null = null;
    if (modo !== "curl") {
      sonda = await textoViaFetch(destino, referer, 4096);
      if (sonda != null) marcarHost(hostDestino, "directo");
      else marcarHost(hostDestino, "curl");
    }
    if (sonda == null && modo === "curl") {
      sonda = await textoViaCurl(destino, referer, 4096);
    } else if (sonda == null && modo == null) {
      // primer contacto con este embed y fetch no sirvió texto → curl
      sonda = await textoViaCurl(destino, referer, 4096);
    }
    if (sonda && /#EXTM3U/.test(sonda)) {
      return servirPlaylist(sonda, destino, referer);
    }
    const directo = await extraerDirecto(destino);
    if (!directo) {
      // último recurso: el link sin extensión puede SER el vídeo (mp4/hls)
      const cuerpo = modo === "curl"
        ? await textoViaCurl(destino, referer, 2048)
        : (await textoViaFetch(destino, referer, 2048)) ?? (await textoViaCurl(destino, referer, 2048));
      if (!cuerpo || cuerpo.length === 0) {
        return NextResponse.json(
          { ok: false, error: "no se pudo extraer el video del reproductor" },
          { status: 422 }
        );
      }
      // El cuerpo es texto (HTML de embed o playlist): si es HTML, NO se
      // sirve como "video" (el reproductor lo muestra como fallo en vez
      // de un error claro) — se responde 422 para que el player salte al
      // siguiente servidor.
      // v12 · GUARDA AMPLIADA: las páginas de error de streamtape y las
      // de adserves empiezan con <script> o <style>, NO con <html> →
      // antes se servían como "video" (readyState 0 eterno: el bug de
      // «se la pasa cargando y no reproduce nada»). Cualquier marcaup
      // como PRIMERA etiquiqueta del cuerpo = 422 → failover YA.
      const primeraEtiqueta = cuerpo.trimStart().slice(0, 300);
      if (
        !/^(#EXTM3U|%)/.test(cuerpo.trim()) &&
        /^<(!doctype|html|head|body|script|style|meta|iframe|\?xml|!--)/i.test(primeraEtiqueta)
      ) {
        return NextResponse.json(
          { ok: false, error: "el reproductor no devolvió video (embed sin extractor)" },
          { status: 422 }
        );
      }
      destino = destino; // se sirve como binario más abajo (fetch/curl)
    } else {
      destino = directo.url;
      // v6: el CDN extraído (edge1-madrid…, strm10.uqload…) se aprende en
      // la whitelist ANTES del chequeo — si no, el host nuevo daría 403.
      aprenderHosts([directo.url]);
      if (!referer) referer = url; // el referer del embed ayuda a los CDNs
      try {
        const u2 = new URL(destino);
        hostDestino = u2.hostname;
        if (!hostPermitido(u2.hostname)) {
          return NextResponse.json({ ok: false, error: "host no permitido" }, { status: 403 });
        }
      } catch {
        return NextResponse.json({ ok: false, error: "url extraída inválida" }, { status: 500 });
      }
    }
  }

  // Range del reproductor (seek)
  const range = req.headers.get("range") || undefined;

  // ── CAMINO PRIMARIO: fetch/undici (Agent keep-alive en Node). Si el
  // host está clasificado "curl" se salta directo al fallback sin
  // gastar la petición condenada al 403.
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 25000);
  try {
    let res: { body: ReadableStream<Uint8Array> | null; status: number; headers: Headers; esCurl: boolean } | null = null;
    const modo = clasificacionHost(hostDestino);
    if (modo !== "curl") {
      // ══ v9 · REINTENTO ANTI-RATE-LIMIT: CDNs como sv3.ibra.lat
      // (nupload) responden 403 INTERMITENTE al mismo token (limitador
      // de ráfagas por IP — hls.js pide segmentos en burst). Un 403/429
      // aislado NO es "host muerto": se reintenta hasta 2 veces con
      // espera creciente antes de caer al fallback curl. ══
      for (let intento = 0; intento < 3 && !res; intento++) {
        if (intento > 0) {
          await new Promise((r) => setTimeout(r, 450 + intento * 450));
        }
        try {
          const f = await fetchConAgente(destino, {
            signal: ctrl.signal,
            headers: {
              "User-Agent": uaParaHost(hostDestino),
              Accept: "*/*",
              ...(range ? { Range: range } : {}),
              ...headersAntiHotlink(referer, hostDestino),
            },
          });
          const tipoF = (f.headers.get("content-type") || "").toLowerCase();
          const bloqueo146 =
            tipoF.includes("text/html") && (f.headers.get("content-length") || "999") === "146";
          // ══ HTML/TEXTO DISFRAZADO DE 206: tokens caducados (vidcache
          // responde 401 texto con status 206 tras redirect) que dejan el
          // <video> en readyState 0 PARA SIEMPRE (bug «el video no arranca»).
          // Cualquier text/* en una petición de video/Range = fallo → curl. ══
          const tipoTextoF = tipoF.includes("text/html") || tipoF.includes("text/plain");
          const textoInvalidoF =
            tipoTextoF &&
            (range !== undefined || /\.(mp4|m3u8|ts|mpd|mkv|webm|mov|avi)(\?|$)/i.test(destino));
          const okLista = f.ok && !bloqueo146 && !textoInvalidoF;
          if (okLista) {
            marcarHost(hostDestino, "directo");
            res = { body: f.body as ReadableStream<Uint8Array> | null, status: f.status, headers: f.headers, esCurl: false };
            // los m3u8 por undici se reescriben igual que antes
            if (!raw && (/mpegurl|x-mpegurl/.test(tipoF) || /\.m3u8(\?|$)/i.test(destino) || /\/m3u8\//i.test(destino))) {
              const texto = await f.text();
              return servirPlaylist(texto, destino, referer);
            }
          } else if ((f.status === 403 || f.status === 429) && intento < 2) {
            // rate-limit transitorio: reintentar (el for lo hace)
            continue;
          } else {
            marcarHost(hostDestino, "curl");
          }
        } catch {
          if (intento >= 2) marcarHost(hostDestino, "curl");
        }
      }
    }
    if (!res) {
      // Fallback quirúrgico curl (solo hosts marcados "curl"): binario
      // con Range en modo STREAMING — los bytes fluyen al cliente según
      // llegan y el proceso muere si el cliente se va.
      // v9.1 · 3 RONDAS: el balanceador de sv3.ibra.lat (nupload) falla
      // ~50% de las peticiones al azar (backends sin la sesión). Con 3
      // intentos la probabilidad de fallo cae a ~12% y el reintento de
      // hls.js cubre el resto — antes UN solo 403 mataba el segmento.
      for (let ronda = 0; ronda < 3; ronda++) {
        if (ronda > 0) {
          await new Promise((r) => setTimeout(r, 500 + ronda * 450));
        }
      const args = [
        "-sL", "--max-time", "60", "-A", uaParaHost(hostDestino),
        "-H", "Accept: */*",
        ...(range ? ["-H", `Range: ${range}`] : []),
        ...Object.entries(headersAntiHotlink(referer, hostDestino)).map(([k, v]) => ["-H", `${k}: ${v}`] as [string, string]).flat(),
        "--compressed", destino,
      ];
      try {
        const proc = spawn("curl", args, { stdio: ["ignore", "pipe", "pipe"] });
        // El cliente cambió de servidor/se fue: se aborta curl
        req.signal.addEventListener("abort", () => {
          try { proc.kill(); } catch { /* ya murió */ }
        });

        // ── Fase sondeo: primeros bytes para VALIDAR (403, HTML,
        // playlist) sin dejar de acumular. Se pausa el stdout al tener
        // ≥2 KB para no perder nada en el tramo de decisión.
        const acumulado: Buffer[] = [];
        let total = 0;
        let termino = false;
        let falloProceso = false;
        const finDeDatos = new Promise<void>((resolveFin) => {
          proc.stdout.on("end", () => { termino = true; resolveFin(); });
          proc.on("close", () => { termino = true; resolveFin(); });
          proc.on("error", () => { falloProceso = true; termino = true; resolveFin(); });
        });
        proc.stdout.on("data", (d: Buffer) => { acumulado.push(d); total += d.length; });
        const tSondeo = Date.now();
        while (total < 2048 && !termino && Date.now() - tSondeo < 10_000) {
          await new Promise((r) => setTimeout(r, 80));
        }
        proc.stdout.pause();
        const snapshot = Buffer.concat(acumulado.splice(0, acumulado.length));

        const falloTransitorio =
          falloProceso ||
          snapshot.length === 0 ||
          snapshot.subarray(0, 200).includes(Buffer.from("403 Forbidden"));
        if (falloTransitorio) {
          try { proc.kill(); } catch { /* ya murió */ }
          // v9.1: puede ser el LB flaco — otra ronda antes de rendirse
          if (ronda < 2) continue;
          return NextResponse.json({ ok: false, error: "streaming falló" }, { status: 502 });
        }
        const txt = snapshot.subarray(0, 2048).toString("utf8");
        // Playlist: se necesita el cuerpo completo (pequeño)
        if (!raw && txt.includes("#EXTM3U")) {
          await finDeDatos;
          try { proc.kill(); } catch { /* ya murió */ }
          return servirPlaylist(Buffer.concat([...acumulado.length ? acumulado : [], snapshot]).toString("utf8"), destino, referer);
        }
        // HTML/texto de error disfrazado de 200/206: «401 Unauthorized»,
        // «403 Forbidden», páginas de bloqueo… NUNCA se sirve como video
        // (el <video> se cuelga en readyState 0 para siempre).
        const cabezaTxt = txt.slice(0, 160);
        if (
          /^\s*(<html|<!doctype|<\?xml)/i.test(cabezaTxt) ||
          /^\s*(40[1345]|50[0234])\s+(unauthorized|forbidden|not\s*found|gateway|bad)/i.test(cabezaTxt) ||
          /^(unauthorized|forbidden|access\s*denied)\b/i.test(cabezaTxt.trim())
        ) {
          try { proc.kill(); } catch { /* ya murió */ }
          // v9.1: página de error del LB flaco → reintento
          if (ronda < 2) continue;
          return NextResponse.json({ ok: false, error: "streaming falló (CDN devolvió página de error)" }, { status: 502 });
        }

        // ── Binario (mp4/segmento): snapshot + resto EN VIVO ──
        const stream = new ReadableStream<Uint8Array>({
          start(ctrl) {
            try { ctrl.enqueue(new Uint8Array(snapshot)); } catch { try { proc.kill(); } catch {} }
            if (termino) {
              try { ctrl.close(); } catch { /* ya cerrado */ }
              return;
            }
            proc.stdout.on("data", (d: Buffer) => {
              try { ctrl.enqueue(new Uint8Array(d)); } catch { try { proc.kill(); } catch {} }
            });
            proc.stdout.on("end", () => { try { ctrl.close(); } catch { /* ya cerrado */ } });
            proc.on("close", () => { try { ctrl.close(); } catch { /* ya cerrado */ } });
            proc.on("error", () => { try { ctrl.close(); } catch { /* ya cerrado */ } });
            proc.stdout.resume();
          },
          cancel() {
            try { proc.kill(); } catch { /* ya murió */ }
          },
        });
        const cab = new Headers();
        cab.set("content-type", /\.mp4/i.test(destino) ? "video/mp4" : "application/octet-stream");
        cab.set("accept-ranges", "bytes");
        cab.set("cache-control", "public, max-age=3600");
        // FIX: 206 sin Content-Range = error 4 en Chromium. Se sintetiza
        // con el total real del vídeo (sonda de 1 byte cacheada).
        await asegurarContentRange(cab, destino, referer, range, true, range ? 206 : 200);
        return new NextResponse(stream, { status: range ? 206 : 200, headers: cab });
      } catch {
        if (ronda < 2) continue;
        return NextResponse.json({ ok: false, error: "streaming falló" }, { status: 502 });
      }
      }
    }

    // ── Binario (mp4): streaming con Range passthrough ──
    const cabeceras = new Headers();
    HEADERS_PASSTHROUGH.forEach((h) => {
      const v = res!.headers.get(h);
      if (v) cabeceras.set(h, v);
    });
    if (!cabeceras.has("content-type")) cabeceras.set("content-type", "video/mp4");
    cabeceras.set("Cache-Control", "public, max-age=3600");
    cabeceras.set("Accept-Ranges", "bytes");
    // FIX: 206 sin Content-Range = <video> error 4 en Chromium. Se
    // sintetiza con el total real (sonda de 1 byte, cacheada 5 min).
    await asegurarContentRange(cabeceras, destino, referer, range, res!.esCurl, res!.status);

    return new NextResponse(res.body, {
      status: res.status === 206 ? 206 : 200,
      headers: cabeceras,
    });
  } catch {
    return NextResponse.json({ ok: false, error: "streaming falló" }, { status: 502 });
  } finally {
    clearTimeout(t);
  }
}

/** Reescribe un playlist m3u8 para que sus segmentos/variantes pasen por
 *  el proxy (anti-CORS + referer). */
function servirPlaylist(texto: string, destino: string, referer: string | undefined): NextResponse {
  const lineas = texto.split("\n").map((linea) => {
    const l = linea.trim();
    if (!l || l.startsWith("#")) {
      // URI="…" dentro de tags (#EXT-X-KEY / #EXT-X-MAP) → passthrough raw
      if (l.includes('URI="')) {
        return l.replace(/URI="([^"]+)"/, (_m, uri: string) => {
          const abs = new URL(uri, destino).toString();
          return `URI="${urlProxy(abs, referer, !/\.m3u8(\?|$)/i.test(abs))}"`;
        });
      }
      return l;
    }
    try {
      const abs = new URL(l, destino).toString();
      // Si la línea es otro playlist (HLS variant), se re-reescribe al pedirlo;
      // si es un segmento → raw (passthrough, sin re-extracción)
      return urlProxy(abs, referer, !/\.m3u8(\?|$)/i.test(abs));
    } catch {
      return l;
    }
  });
  return new NextResponse(lineas.join("\n"), {
    status: 200,
    headers: {
      "Content-Type": "application/vnd.apple.mpegurl",
      "Cache-Control": "public, max-age=300",
    },
  });
}

/** Sondeo de texto vía undici (0 spawns): lee solo el primer trozo del
 *  body y cancela el resto. Devuelve null si falla o si es HTML de
 *  bloqueo (Cloudflare, 403 disfrazado…). */
async function textoViaFetch(url: string, referer: string | undefined, maxBytes: number): Promise<string | null> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 8000);
  try {
    const f = await fetchConAgente(url, {
      signal: ctrl.signal,
      headers: {
        "User-Agent": uaParaHost(hostDe(url)),
        Accept: "*/*",
        ...headersAntiHotlink(referer, hostDe(url)),
      },
    });
    if (!f.ok || !f.body) return null;
    const reader = f.body.getReader();
    const trozos: Uint8Array[] = [];
    let total = 0;
    // lee hasta maxBytes o fin de stream
    while (total < maxBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      trozos.push(value);
      total += value.length;
      if (total >= maxBytes) break;
    }
    try { await reader.cancel(); } catch { /* ya cancelado */ }
    const txt = Buffer.concat(trozos).subarray(0, maxBytes).toString("utf8");
    if (/^<html|403 Forbidden|Just a moment/i.test(txt.slice(0, 100))) return null;
    return txt;
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

/** GET de texto vía curl (fallback quirúrgico para hosts "curl"). */
async function textoViaCurl(url: string, referer: string | undefined, maxBytes: number): Promise<string | null> {
  const args = ["-sL", "--max-time", "20", "-A", uaParaHost(hostDe(url)), "-H", "Accept: */*"];
  for (const [k, v] of Object.entries(headersAntiHotlink(referer, hostDe(url)))) {
    args.push("-H", `${k}: ${v}`);
  }
  args.push("--compressed", url);
  try {
    const { stdout } = await execFileP("curl", args, { timeout: 25000, maxBuffer: 8 * 1024 * 1024, encoding: "buffer" });
    if (!stdout || stdout.length === 0) return null;
    const txt = stdout.toString("utf8");
    if (/^<html|403 Forbidden|Just a moment/i.test(txt.slice(0, 100))) return null;
    return txt.slice(0, maxBytes);
  } catch {
    return null;
  }
}
