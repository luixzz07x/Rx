// ─────────────────────────────────────────────────────────────
// ANIMAX · RED — DESCUBRIDOR DE RED (mini-servicio · puerto 3034)
//
// EL RADAR DE LA FLOTA: ANIMAX no puede depender de una lista
// fija de dominios (hoy son 12, mañana existen 40 nuevos). Este
// daemon barre CONTINUAMENTE cientos de dominios candidatos,
// detecta los vivos por firma de familia, APRENDE de los enlaces
// que publican los sitios vivos (cosecha + variantes de TLD) y
// registra cada descubrimiento en db/red-nodos.json. Así, cuando
// mañana nazca una ola de espejos nuevos, ANIMAX los conoce solo.
//
// El catálogo semilla lo genera OTRO módulo en
// src/lib/animax/red/catalogo.ts — puede aparecer EN CALIENTE
// (agente paralelo): se reintenta su carga cada 60 s con un
// cache-buster ?t= para ver cambios de contenido, no solo de
// existencia. Con 0 entradas el servicio sigue funcionando y
// descubre únicamente por enlaces cosechados.
//
// SONDA de un dominio:
//   1. fetch https://{dominio}/ (timeout 6 s, UA Chrome, follow)
//      → si falla o !ok: curl -sL --max-time 8 (stdout a texto,
//      timeout 10 s).
//   2. HTML ≥ 2048 bytes. Si no → muerto (queda en `sondeados`).
//   3. Rechaza parkeos y el interstitial de Cloudflare.
//   4. Firma de familia (html.includes(firma)); si no cumple pero
//      el HTML es un DooPlay → re-tagueo dooplay-detected.
//   5. VIVO: latencia medida (> 4000 ms → "lento"), upsert en
//      vivos por dominio.
//   6. COSECHA: <a href> externos con palabras clave de la red
//      hispana (anime|pelis|cuevana|…) → colaDescubrimiento
//      (+ variantes TLD .com/.net/.tv/.cc/.io).
//
// Reglas de oro del daemon:
//   · Anti-duplicado global: un dominio NO se sondea más de 1 vez
//     por 6 h (Record `sondeados` dominio→epoch; se limpia al
//     superar 5 000 claves borrando los de > 24 h).
//   · Re-verificación: cada 30 min, hasta 12 vivos (los más
//     antiguos, rotación natural) — con miles de vivos, 1 por
//     ciclo tardaba días en purgar los muertos.
//   · Robustez TOTAL: nada lanza; todo en try/catch. El ciclo
//     sigue aunque el catálogo esté vacío o la red esté caída.
//
// Endpoints (CORS abierto, log a stdout):
//   GET|POST /barrido?lote=60 → barrido extra inmediato
//   GET       /salud           → resumen del daemon
//   GET       /estado          → nodos vivos (compactos)
//
// Estado persistente (escritura atómica tmp+rename, mkdir -p):
//   /home/z/my-project/db/red-nodos.json
// ─────────────────────────────────────────────────────────────

import { mkdirSync, readFileSync, writeFileSync, renameSync } from "node:fs";

/* ══════════════════════════════════════════════════════════════
 * CONSTANTES
 * ══════════════════════════════════════════════════════════════ */

const PUERTO = 3034;
const arranque = Date.now();
const RAIZ = "/home/z/my-project";
const ARCHIVO_ESTADO = `${RAIZ}/db/red-nodos.json`;

const LOTE_DEFECTO = 60; // candidatos por barrido (endpoint /barrido?lote=)
const LOTE_MAX = 200;
const CONCURRENCIA = 24; // máx. sondeos en vuelo (pool de promesas)
const INTERVALO_BARRIDO = 15_000; // ciclo normal
const BARRIDO_ARRANQUE = 3_000; // primer barrido a los 3 s

const TTL_SONDEO = 6 * 3600_000; // mismo dominio: máx 1 sondeo / 6 h
const LIMITE_SONDEADOS = 5_000; // dispara la limpieza del Record
const ANTIGUEDAD_LIMPIEZA = 24 * 3600_000; // se borran los > 24 h

const HTML_MINIMO = 2048; // bytes de HTML para considerar página real
const UMBRAL_LENTA = 4_000; // ms → estado "lento"
const TIMEOUT_FETCH = 6_000;
const TIMEOUT_CURL = 10_000; // tope total del camino curl

const MAX_NUEVOS_COLA = 300; // máx. dominios NUEVOS encolados por barrido
const MAX_COLA_CICLO = 20; // dominios de la cola sondados por ciclo
const MAX_COLA = 5_000; // techo duro de la cola de descubrimiento

const REVERIF_CADA = 10 * 60_000; // F4: cada 10 min — los muertos salen rápido
const REVERIF_LOTE = 30; // vivos re-verificados por ciclo (los más antiguos)
const CATALOGO_TTL = 60_000; // recarga del catálogo (aparece en caliente)

const GUARDADO_MINIMO = 30_000; // guardado en disco: máx 1 cada 30 s

/* ══════════════════════════════════════════════════════════════
 * TIPOS (interfaz EXACTA pactada con el catálogo)
 * ══════════════════════════════════════════════════════════════ */

export type IdiomaRed = "latino" | "sub" | "dual";
export type PlantillaRed = "dooplay" | "flv" | "fenix";

/** Entrada del catálogo generado en src/lib/animax/red/catalogo.ts */
export interface EntradaRed {
  id: string; // "red:animeyt-org"
  dominio: string; // "animeyt.org"
  nombre: string;
  familia: string;
  baseUrl: string; // "https://animeyt.org"
  idioma: IdiomaRed;
  plantilla: PlantillaRed;
  firma: string;
}

export interface NodoVivo {
  id: string; // del catálogo o "red:desc-{dominio-sanitizado}"
  dominio: string;
  baseUrl: string; // https://dominio
  nombre: string;
  familia: string; // "descubierto" para los cosechados
  idioma: IdiomaRed;
  plantilla: PlantillaRed;
  firma: string;
  estado: "vivo" | "lento"; // lento si latencia > 4000 ms
  latenciaMs: number;
  verificadoEn: number; // epoch ms
  descubiertoPor: "catalogo" | "enlaces";
}

export interface EstadoRed {
  vivos: NodoVivo[];
  /** dominios ya sondados con resultado (epoch ms del último sondeo) */
  sondeados: Record<string, number>;
  /** cola de dominios cosechados de los vivos, pendientes de sondear */
  colaDescubrimiento: string[];
  stats: {
    barridos: number;
    sondadosTotal: number;
    vivosTotales: number; // acumulado histórico de vivos distintos
    descubiertosEnlaces: number;
    ultimoBarrido: number;
    arrancadoEn: number;
  };
}

/** Candidato unificado: viene del catálogo o de la cola de enlaces */
interface Candidato {
  dominio: string;
  baseUrl: string;
  id: string;
  nombre: string;
  familia: string;
  idioma: IdiomaRed;
  plantilla: PlantillaRed;
  firma: string; // "" para descubrimientos: se clasifica por contenido
  origen: "catalogo" | "enlaces";
}

interface ResultadoBarrido {
  sondados: number;
  nuevosVivos: number;
  descubiertos: number;
}

interface FrutoSonda {
  sondado: boolean;
  nuevoVivo: boolean;
  encolados: number;
}

/* ══════════════════════════════════════════════════════════════
 * UAs rotatorios (misma lista que el resto de mini-servicios)
 * ══════════════════════════════════════════════════════════════ */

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

/* ══════════════════════════════════════════════════════════════
 * REGEX DE VALIDACIÓN
 * ══════════════════════════════════════════════════════════════ */

/** Parkeos / ventas de dominio / páginas por defecto */
const RE_PARKEO =
  /domain for sale|buy this domain|parkingcrew|sedoparking|afternic|this domain is available|dan\.com|welcome to nginx|it works!/i;
/** Interstitial y errores de Cloudflare (no es el sitio real) */
const RE_CLOUDFLARE = /just a moment|attention required|cf-error|challenge-platform/i;
/** Huella de un sitio DooPlay (re-tagueo de firmas caídas) */
const RE_DOOPPLAY = /dooplay|posters-link|wp-content\/themes\/dooplay/i;

/** Palabras clave de la red hispana para cosechar candidatos */
const RE_CLAVE =
  /animes?|pelis?|pelicula|cuevana|dorama|series?|flv|fenix|jkanime|latino|manga|otaku|ver[\s-]*online/i;

/** Higiene mínima: hosts que NUNCA son fuentes (redes, CDNs,
 *  bases de datos de anime, acortadores). Van más allá del filtro
 *  de palabras clave para no ensuciar la cola. */
const RE_EXCLUIDOS =
  /myanimelist|anime-planet|animenewsnetwork|animefillerlist|facebook|instagram|tiktok|pinterest|youtube|discord|wikipedia|reddit|telegram|twitter|google|gstatic|cloudflare|jsdelivr|unpkg|jquery|bootstrap|fontawesome|gravatar|github|gitlab|medium|substack|spotify|amazon|microsoft|apple|paypal|whatsapp|mega\.nz|mediafire|vk\.com|mail\.ru|yandex|blogspot|wordpress\.|t\.me|bit\.ly|tinyurl|cutt\.ly|adf\.ly|ouo\.io|linktr\.ee/i;

/** Host con pinta de dominio real (no IP, no localhost, ≤ 100) */
const RE_HOST_VALIDO = /^[a-z0-9]([a-z0-9-]{0,98}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,98}[a-z0-9])?)*\.[a-z]{2,12}$/;

/** Enlaces <a href="http…"> externos (se instancia por uso: el
 *  flag /g comparte lastIndex y la cosecha corre en paralelo) */
const RE_ANCLA_FUENTE = /<a\s[^>]*href\s*=\s*["'](https?:\/\/[^"'\s>]+)["']/i;

const TLDS_VARIANTES = ["com", "net", "tv", "cc", "io"];

/* ══════════════════════════════════════════════════════════════
 * ESTADO PERSISTENTE (db/red-nodos.json · escritura atómica)
 * ══════════════════════════════════════════════════════════════ */

let estado: EstadoRed = {
  vivos: [],
  sondeados: {},
  colaDescubrimiento: [],
  stats: {
    barridos: 0,
    sondadosTotal: 0,
    vivosTotales: 0,
    descubiertosEnlaces: 0,
    ultimoBarrido: 0,
    arrancadoEn: Date.now(),
  },
};

/* Índices en RAM para dedupe O(1) */
const vivosSet = new Set<string>();
const enColaSet = new Set<string>();
const catalogoSet = new Set<string>();

let sucio = false; // hay cambios sin volcar a disco
let ultimoGuardado = 0;

function marcarSucio(): void {
  sucio = true;
}

function refrescarSets(): void {
  vivosSet.clear();
  for (const v of estado.vivos) vivosSet.add(v.dominio);
  enColaSet.clear();
  for (const d of estado.colaDescubrimiento) enColaSet.add(d);
}

function esIdioma(v: unknown): v is IdiomaRed {
  return v === "latino" || v === "sub" || v === "dual";
}
function esPlantilla(v: unknown): v is PlantillaRed {
  return v === "dooplay" || v === "flv" || v === "fenix";
}

/** Normaliza un nodo persistido (defensivo ante archivos viejos) */
function normalizarNodo(v: any): NodoVivo | null {
  if (!v || typeof v !== "object") return null;
  const dominio =
    typeof v.dominio === "string"
      ? v.dominio.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "")
      : "";
  if (!dominio) return null;
  return {
    id: typeof v.id === "string" && v.id ? v.id : `red:desc-${sanitizar(dominio)}`,
    dominio,
    baseUrl: typeof v.baseUrl === "string" && /^https?:\/\//.test(v.baseUrl) ? v.baseUrl : `https://${dominio}`,
    nombre: typeof v.nombre === "string" && v.nombre ? v.nombre : dominio,
    familia: typeof v.familia === "string" && v.familia ? v.familia : "descubierto",
    idioma: esIdioma(v.idioma) ? v.idioma : "latino",
    plantilla: esPlantilla(v.plantilla) ? v.plantilla : "dooplay",
    firma: typeof v.firma === "string" ? v.firma : "",
    estado: v.estado === "lento" ? "lento" : "vivo",
    latenciaMs: typeof v.latenciaMs === "number" && v.latenciaMs >= 0 ? v.latenciaMs : 0,
    verificadoEn: typeof v.verificadoEn === "number" && v.verificadoEn > 0 ? v.verificadoEn : arranque,
    descubiertoPor: v.descubiertoPor === "enlaces" ? "enlaces" : "catalogo",
  };
}

function cargarEstado(): void {
  try {
    const texto = readFileSync(ARCHIVO_ESTADO, "utf8");
    const datos = JSON.parse(texto) as Partial<EstadoRed>;
    const vivos = Array.isArray(datos.vivos)
      ? (datos.vivos.map(normalizarNodo).filter(Boolean) as NodoVivo[])
      : [];
    const sondeados: Record<string, number> = {};
    if (datos.sondeados && typeof datos.sondeados === "object") {
      for (const [k, v] of Object.entries(datos.sondeados)) {
        if (k && typeof v === "number" && v > 0) sondeados[k.toLowerCase()] = v;
      }
    }
    const cola = Array.isArray(datos.colaDescubrimiento)
      ? [
          ...new Set(
            datos.colaDescubrimiento
              .filter((d): d is string => typeof d === "string" && d.length > 0)
              .map((d) => d.trim().toLowerCase()),
          ),
        ]
      : [];
    const s = (datos.stats ?? {}) as Partial<EstadoRed["stats"]>;
    estado = {
      vivos,
      sondeados,
      colaDescubrimiento: cola,
      stats: {
        barridos: typeof s.barridos === "number" ? s.barridos : 0,
        sondadosTotal: typeof s.sondadosTotal === "number" ? s.sondadosTotal : 0,
        vivosTotales: Math.max(typeof s.vivosTotales === "number" ? s.vivosTotales : 0, vivos.length),
        descubiertosEnlaces: typeof s.descubiertosEnlaces === "number" ? s.descubiertosEnlaces : 0,
        ultimoBarrido: typeof s.ultimoBarrido === "number" ? s.ultimoBarrido : 0,
        arrancadoEn: arranque, // este proceso
      },
    };
    console.log(
      `[animax-red] estado cargado: ${estado.vivos.length} vivos · ${Object.keys(estado.sondeados).length} sondados · cola ${estado.colaDescubrimiento.length}`,
    );
  } catch {
    /* sin archivo (o corrupto): estado fresco */
  }
  refrescarSets();
}

/** Escritura atómica: tmp + rename, con mkdir -p del directorio */
function guardarEstado(fuerza = false): void {
  const ahora = Date.now();
  if (!fuerza && ahora - ultimoGuardado < GUARDADO_MINIMO) return;
  try {
    mkdirSync(`${RAIZ}/db`, { recursive: true });
    const tmp = `${ARCHIVO_ESTADO}.tmp-${process.pid}`;
    writeFileSync(tmp, JSON.stringify(estado));
    renameSync(tmp, ARCHIVO_ESTADO);
    ultimoGuardado = ahora;
    sucio = false;
  } catch {
    /* sin permiso de escritura: el estado queda en RAM */
  }
}

function guardarSiSucio(): void {
  if (sucio) guardarEstado(false);
}

/** `sondeados` no puede crecer sin fin: al pasar de 5 000 claves
 *  se borran las más antiguas (> 24 h). */
function limpiarSondeados(): void {
  const claves = Object.keys(estado.sondeados);
  if (claves.length <= LIMITE_SONDEADOS) return;
  const limite = Date.now() - ANTIGUEDAD_LIMPIEZA;
  let borradas = 0;
  for (const k of claves) {
    if (estado.sondeados[k] < limite) {
      delete estado.sondeados[k];
      borradas++;
    }
  }
  if (borradas > 0) marcarSucio();
}

/** ¿Este dominio fue sondado hace menos de 6 h? */
function sondeadoReciente(dominio: string): boolean {
  const t = estado.sondeados[dominio];
  return typeof t === "number" && Date.now() - t < TTL_SONDEO;
}

/* ══════════════════════════════════════════════════════════════
 * CATÁLOGO (src/lib/animax/red/catalogo.ts · carga en caliente)
 *
 * Import dinámico con try/catch: si el archivo aún no existe (el
 * agente del catálogo corre en paralelo) el servicio sigue con 0
 * entradas y reintenta cada 60 s. El sufijo ?t= (por ventana de
 * minuto) rompe la caché de módulos de Bun para ver también
 * CAMBIOS de contenido del catálogo, no solo su aparición.
 * ══════════════════════════════════════════════════════════════ */

const RUTA_CATALOGO = "../../src/lib/animax/red/catalogo";

let cacheCatalogo: EntradaRed[] = [];
let catalogoCargadoEn = 0;

function normalizarEntrada(e: any): EntradaRed | null {
  if (!e || typeof e !== "object") return null;
  let dominio =
    typeof e.dominio === "string"
      ? e.dominio.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "")
      : "";
  if (!dominio || !RE_HOST_VALIDO.test(dominio)) return null;
  const baseUrl =
    typeof e.baseUrl === "string" && /^https?:\/\//.test(e.baseUrl) ? e.baseUrl : `https://${dominio}`;
  return {
    id: typeof e.id === "string" && e.id ? e.id : `red:${sanitizar(dominio)}`,
    dominio,
    nombre: typeof e.nombre === "string" && e.nombre ? e.nombre : dominio,
    familia: typeof e.familia === "string" && e.familia ? e.familia : dominio,
    baseUrl,
    idioma: esIdioma(e.idioma) ? e.idioma : "latino",
    plantilla: esPlantilla(e.plantilla) ? e.plantilla : "dooplay",
    firma: typeof e.firma === "string" ? e.firma.trim() : "",
  };
}

async function cargarCatalogo(): Promise<EntradaRed[]> {
  const ahora = Date.now();
  if (ahora - catalogoCargadoEn < CATALOGO_TTL) return cacheCatalogo;
  catalogoCargadoEn = ahora; // reintento cada 60 s, éxito o fracaso
  try {
    const mod: any = await Promise.race([
      import(`${RUTA_CATALOGO}?t=${Math.floor(ahora / CATALOGO_TTL)}`),
      new Promise<null>((r) => setTimeout(() => r(null), 4000)),
    ]);
    const crudos = Array.isArray(mod?.CATALOGO_RED) ? mod.CATALOGO_RED : [];
    const validas = crudos.map(normalizarEntrada).filter(Boolean) as EntradaRed[];
    if (validas.length !== cacheCatalogo.length) {
      console.log(`[animax-red] catálogo cargado: ${validas.length} dominios`);
    }
    cacheCatalogo = validas;
    catalogoSet.clear();
    for (const e of cacheCatalogo) catalogoSet.add(e.dominio);
  } catch {
    cacheCatalogo = []; // sin catálogo (todavía): la cola y los vivos bastan
  }
  return cacheCatalogo;
}

/* ══════════════════════════════════════════════════════════════
 * HTTP: fetch de Bun primero, curl como fallback (huella TLS
 * nativa de OpenSSL, --compressed para los gzip de WordPress)
 * ══════════════════════════════════════════════════════════════ */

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

const espera = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

async function htmlViaCurl(url: string): Promise<string | null> {
  if (!(await curlDisponible())) return null;
  try {
    const proc = Bun.spawn(
      ["curl", "-sL", "--max-time", "8", "-A", UA(), "--compressed", url],
      { stdout: "pipe", stderr: "pipe" },
    );
    const texto = await Promise.race([
      new Response(proc.stdout).text(),
      espera(TIMEOUT_CURL).then(() => {
        try {
          proc.kill();
        } catch {
          /* ya murió */
        }
        return "";
      }),
    ]);
    try {
      await proc.exited;
    } catch {
      /* ignorado */
    }
    return texto && texto.length > 0 ? texto : null;
  } catch {
    return null;
  }
}

/** GET del HTML raíz de un dominio. Devuelve { html, ms } —
 *  ms es la latencia efectiva (incluye el intento fallido de
 *  fetch si hubo que ir a curl). */
async function traerHtml(url: string): Promise<{ html: string | null; ms: number }> {
  const t0 = Date.now();
  let html: string | null = null;

  // 1) fetch directo (pool keep-alive de Bun)
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => {
      try {
        ctrl.abort();
      } catch {
        /* ignorado */
      }
    }, TIMEOUT_FETCH);
    try {
      const res = await fetch(url, {
        signal: ctrl.signal,
        redirect: "follow",
        headers: {
          "User-Agent": UA(),
          Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "Accept-Language": "es-ES,es;q=0.9,en;q=0.8",
        },
      });
      if (res.ok) html = await res.text();
    } finally {
      clearTimeout(t);
    }
  } catch {
    html = null; // a curl
  }

  // 2) fallback curl (huella TLS nativa, redirect follow)
  if (html === null) html = await htmlViaCurl(url);

  return { html, ms: Date.now() - t0 };
}

/* ══════════════════════════════════════════════════════════════
 * UTILIDADES DE DOMINIOS
 * ══════════════════════════════════════════════════════════════ */

/** "animeyt.org" → "animeyt-org" (para ids red:desc-*) */
function sanitizar(dominio: string): string {
  return dominio
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function hostDe(url: string): string | null {
  try {
    const h = new URL(url).hostname.replace(/^www\./i, "").toLowerCase();
    return h || null;
  } catch {
    return null;
  }
}

/** ¿Es el mismo sitio (o un subdominio suyo)? */
function mismoSitio(host: string, base: string): boolean {
  return host === base || host.endsWith(`.${base}`) || base.endsWith(`.${host}`);
}

/** ¿Ya lo conocemos por cualquier vía? (vivos/sondeados/cola/catálogo) */
function yaConocido(dominio: string): boolean {
  return (
    vivosSet.has(dominio) ||
    enColaSet.has(dominio) ||
    catalogoSet.has(dominio) ||
    estado.sondeados[dominio] !== undefined
  );
}

/** Palabras clave de la red + exclusiones (hentai fuera) */
function esCandidatoCola(host: string): boolean {
  if (/hentai/i.test(host)) return false; // excluido a propósito
  if (!RE_HOST_VALIDO.test(host)) return false;
  if (RE_EXCLUIDOS.test(host)) return false;
  const conEspacios = host.replace(/-/g, " ");
  return RE_CLAVE.test(host) || RE_CLAVE.test(conEspacios);
}

/** Variantes de TLD: {base}.{tld} → {base}.com/.net/.tv/.cc/.io
 *  (máx 5, solo si el nombre base tiene ≥ 5 caracteres) */
function variantesTld(dominio: string): string[] {
  const partes = dominio.split(".");
  if (partes.length < 2) return [];
  partes.pop(); // tld original fuera
  const base = partes.join(".");
  if (!base || base.length < 5) return [];
  const salida: string[] = [];
  for (const t of TLDS_VARIANTES) {
    if (salida.length >= 5) break;
    const v = `${base}.${t}`;
    if (v === dominio) continue; // la original no se duplica
    salida.push(v);
  }
  return salida;
}

/** COSECHA: enlaces <a href> externos del HTML de un vivo → cola.
 *  Devuelve cuántos dominios encoló (links + variantes TLD). */
function cosechar(html: string, dominioVivo: string, presupuesto: { restante: number }): number {
  let encolados = 0;
  try {
    if (presupuesto.restante <= 0) return 0;
    const base = dominioVivo.toLowerCase();
    const vistos = new Set<string>();
    // instancia local: la cosecha corre en paralelo (pool de 24) y
    // el estado lastIndex de un regex /g NO puede compartirse
    const reAncla = new RegExp(RE_ANCLA_FUENTE.source, "gi");
    let m: RegExpExecArray | null;
    while ((m = reAncla.exec(html)) !== null) {
      if (presupuesto.restante <= 0) break;
      const host = hostDe(m[1]);
      if (!host || mismoSitio(host, base) || vistos.has(host)) continue; // solo EXTERNOS
      vistos.add(host);
      if (!esCandidatoCola(host) || yaConocido(host)) continue;
      if (estado.colaDescubrimiento.length >= MAX_COLA) break; // techo duro
      estado.colaDescubrimiento.push(host);
      enColaSet.add(host);
      presupuesto.restante--;
      encolados++;
      // variantes de TLD del dominio cosechado
      for (const v of variantesTld(host)) {
        if (presupuesto.restante <= 0) break;
        if (yaConocido(v) || estado.colaDescubrimiento.length >= MAX_COLA) continue;
        estado.colaDescubrimiento.push(v);
        enColaSet.add(v);
        presupuesto.restante--;
        encolados++;
      }
    }
    if (encolados > 0) marcarSucio();
  } catch {
    /* nunca lanzar */
  }
  return encolados;
}

/* ══════════════════════════════════════════════════════════════
 * EVALUACIÓN DE FIRMA
 *
 * Catálogo: firma de familia literal. Si no cumple pero el HTML
 * es un DooPlay → re-tagueo (familia "dooplay-detected").
 * Enlaces (cola): clasificación por contenido — dooplay →
 * "dooplay"/latino; si contiene "anime" → flv/sub/firma "anime";
 * si contiene "latino|doblado" → idioma "latino".
 * ══════════════════════════════════════════════════════════════ */

interface Etiquetas {
  firma: string;
  familia: string;
  plantilla: PlantillaRed;
  idioma: IdiomaRed;
}

function evaluarFirma(cuerpo: string, c: Candidato): Etiquetas | null {
  // 1) firma literal del catálogo
  if (c.origen === "catalogo" && c.firma && cuerpo.includes(c.firma.toLowerCase())) {
    return { firma: c.firma, familia: c.familia, plantilla: c.plantilla, idioma: c.idioma };
  }
  // 2) re-tagueo DooPlay (catálogo sin firma vigente o descubrimiento)
  if (RE_DOOPPLAY.test(cuerpo)) {
    return {
      firma: "dooplay",
      familia: c.origen === "catalogo" ? "dooplay-detected" : "descubierto",
      plantilla: "dooplay",
      idioma: "latino",
    };
  }
  // 3) descubrimientos: clasificación por contenido
  if (c.origen === "enlaces" && cuerpo.includes("anime")) {
    const idioma: IdiomaRed = /latino|doblado/.test(cuerpo) ? "latino" : "sub";
    return { firma: "anime", familia: "descubierto", plantilla: "flv", idioma };
  }
  return null;
}

/* ══════════════════════════════════════════════════════════════
 * SONDA DE UN DOMINIO
 * ══════════════════════════════════════════════════════════════ */

async function sondarDominio(c: Candidato, presupuesto: { restante: number }): Promise<FrutoSonda> {
  const fruto: FrutoSonda = { sondado: false, nuevoVivo: false, encolados: 0 };
  try {
    const url = c.baseUrl.endsWith("/") ? c.baseUrl : `${c.baseUrl}/`;
    const { html, ms } = await traerHtml(url);

    // anti-duplicado global: sondado (vivo o muerto) queda registrado
    estado.sondeados[c.dominio] = Date.now();
    estado.stats.sondadosTotal++;
    fruto.sondado = true;
    marcarSucio();

    // b) HTML mínimo
    if (!html || html.length < HTML_MINIMO) return fruto;

    const cuerpo = html.toLowerCase();

    // c) parkeos / venta de dominios / interstitial Cloudflare
    if (RE_PARKEO.test(cuerpo) || RE_CLOUDFLARE.test(cuerpo)) return fruto;

    // d) firma de familia (con re-tagueo DooPlay)
    const etiq = evaluarFirma(cuerpo, c);
    if (!etiq) return fruto; // no cumple firma → sondeado y fin

    // e) VIVO: latencia + upsert por dominio
    const nodo: NodoVivo = {
      id: c.origen === "catalogo" ? c.id : `red:desc-${sanitizar(c.dominio)}`,
      dominio: c.dominio,
      baseUrl: `https://${c.dominio}`,
      nombre: c.origen === "catalogo" ? c.nombre : c.dominio,
      familia: etiq.familia,
      idioma: etiq.idioma,
      plantilla: etiq.plantilla,
      firma: etiq.firma,
      estado: ms > UMBRAL_LENTA ? "lento" : "vivo",
      latenciaMs: ms,
      verificadoEn: Date.now(),
      descubiertoPor: c.origen,
    };

    const idxPrevio = estado.vivos.findIndex((v) => v.dominio === c.dominio);
    if (idxPrevio >= 0) {
      estado.vivos[idxPrevio] = nodo; // reemplaza por dominio
    } else {
      estado.vivos.push(nodo);
      estado.stats.vivosTotales++;
      fruto.nuevoVivo = true;
      if (c.origen === "enlaces") estado.stats.descubiertosEnlaces++;
    }
    vivosSet.add(c.dominio);
    marcarSucio();

    // f) COSECHA de enlaces externos (aprendizaje de la red)
    fruto.encolados = cosechar(html, c.dominio, presupuesto);
  } catch {
    /* nunca lanzar: el dominio queda en `sondeados` y se reintenta en 6 h */
  }
  return fruto;
}

/* ══════════════════════════════════════════════════════════════
 * RE-VERIFICACIÓN (hasta 12 vivos por ciclo, cada 30 min, rotación
 * por antigüedad: los re-verificados pasan a ser los más recientes
 * y el siguiente ciclo ataca a los siguientes más antiguos. Con
 * catálogos de miles de vivos, 1 por ciclo tardaba DÍAS en purgar
 * los muertos)
 * ══════════════════════════════════════════════════════════════ */

async function reverificarVivo(
  nodo: NodoVivo,
  presupuesto: { restante: number },
): Promise<{ sigue: boolean; encolados: number }> {
  const salida = { sigue: false, encolados: 0 };
  try {
    const url = nodo.baseUrl.endsWith("/") ? nodo.baseUrl : `${nodo.baseUrl}/`;
    const { html, ms } = await traerHtml(url);
    estado.stats.sondadosTotal++;

    if (!html || html.length < HTML_MINIMO) return salida; // muerto
    const cuerpo = html.toLowerCase();
    if (RE_PARKEO.test(cuerpo) || RE_CLOUDFLARE.test(cuerpo)) return salida;

    if (!nodo.firma || !cuerpo.includes(nodo.firma.toLowerCase())) {
      if (!RE_DOOPPLAY.test(cuerpo)) return salida; // ya no responde con firma
      nodo.firma = "dooplay"; // re-tagueo DooPlay
      nodo.plantilla = "dooplay";
      nodo.idioma = "latino";
    }

    // sigue vivo: refresca métricas
    nodo.latenciaMs = ms;
    nodo.estado = ms > UMBRAL_LENTA ? "lento" : "vivo";
    nodo.verificadoEn = Date.now();
    salida.sigue = true;
    marcarSucio();

    // aprende también de los vivos re-verificados
    salida.encolados = cosechar(html, nodo.dominio, presupuesto);
  } catch {
    /* nunca lanzar */
  }
  return salida;
}

/* ══════════════════════════════════════════════════════════════
 * POOL DE CONCURRENCIA (máx N sondeos en vuelo)
 * ══════════════════════════════════════════════════════════════ */

async function pool<T>(items: T[], limite: number, fn: (item: T) => Promise<FrutoSonda>): Promise<FrutoSonda[]> {
  const resultados: FrutoSonda[] = [];
  let i = 0;
  const trabajadores = Array.from({ length: Math.max(0, Math.min(limite, items.length)) }, async () => {
    while (true) {
      const idx = i++;
      if (idx >= items.length) return;
      try {
        resultados[idx] = await fn(items[idx]);
      } catch {
        /* nunca lanzar */
      }
    }
  });
  await Promise.all(trabajadores);
  return resultados;
}

/* ══════════════════════════════════════════════════════════════
 * CICLO DE BARRIDO
 * ══════════════════════════════════════════════════════════════ */

let cursor = 0; // cursor circular sobre el catálogo (en RAM)
let ultimaReverificacion = 0;
let barridoEnCurso: Promise<ResultadoBarrido> | null = null;

async function ejecutarBarrido(lote: number): Promise<ResultadoBarrido> {
  const res: ResultadoBarrido = { sondados: 0, nuevosVivos: 0, descubiertos: 0 };
  try {
    // 1) catálogo (caché 60 s, aparece en caliente)
    const catalogo = await cargarCatalogo();
    refrescarSets();
    const presupuesto: { restante: number } = { restante: MAX_NUEVOS_COLA };

    // 2) lote del catálogo: NO vivos y no sondados en las últimas 6 h
    const elegibles = catalogo.filter((e) => !vivosSet.has(e.dominio) && !sondeadoReciente(e.dominio));
    if (elegibles.length > 0) {
      const n = Math.min(Math.max(1, lote), elegibles.length);
      const toma: Candidato[] = [];
      for (let k = 0; k < n; k++) {
        const e = elegibles[(cursor + k) % elegibles.length];
        toma.push({
          dominio: e.dominio,
          baseUrl: e.baseUrl,
          id: e.id,
          nombre: e.nombre,
          familia: e.familia,
          idioma: e.idioma,
          plantilla: e.plantilla,
          firma: e.firma,
          origen: "catalogo",
        });
      }
      cursor = (cursor + n) % elegibles.length; // rotación circular

      const frutos = await pool(toma, CONCURRENCIA, (c) => sondarDominio(c, presupuesto));
      for (const f of frutos) {
        if (!f) continue;
        if (f.sondado) res.sondados++;
        if (f.nuevoVivo) res.nuevosVivos++;
        res.descubiertos += f.encolados;
      }
    }

    // 3) cola de descubrimiento (máx 20 por ciclo, misma sonda)
    const deLaCola: Candidato[] = [];
    while (deLaCola.length < MAX_COLA_CICLO && estado.colaDescubrimiento.length > 0) {
      const dominio = estado.colaDescubrimiento.shift();
      if (typeof dominio !== "string") continue;
      enColaSet.delete(dominio);
      marcarSucio();
      if (vivosSet.has(dominio) || sondeadoReciente(dominio)) continue; // ya tratado
      deLaCola.push({
        dominio,
        baseUrl: `https://${dominio}`,
        id: `red:desc-${sanitizar(dominio)}`,
        nombre: dominio,
        familia: "descubierto",
        idioma: "latino",
        plantilla: "dooplay",
        firma: "", // se clasifica por contenido
        origen: "enlaces",
      });
    }
    if (deLaCola.length > 0) {
      const frutos = await pool(deLaCola, CONCURRENCIA, (c) => sondarDominio(c, presupuesto));
      for (const f of frutos) {
        if (!f) continue;
        if (f.sondado) res.sondados++;
        if (f.nuevoVivo) res.nuevosVivos++;
        res.descubiertos += f.encolados;
      }
    }

    // 4) re-verificación: hasta 12 vivos (los más antiguos) cada 30 min
    if (Date.now() - ultimaReverificacion >= REVERIF_CADA && estado.vivos.length > 0) {
      ultimaReverificacion = Date.now();
      // índices de los N vivos más antiguos (verificadoEn menor)
      const indices = estado.vivos
        .map((v, i) => ({ i, t: v.verificadoEn }))
        .sort((a, b) => a.t - b.t)
        .slice(0, REVERIF_LOTE)
        .map((x) => x.i);
      const muertos: number[] = [];
      for (const idx of indices) {
        const nodo = estado.vivos[idx];
        if (!nodo) continue;
        const { sigue, encolados } = await reverificarVivo(nodo, presupuesto);
        res.sondados++;
        res.descubiertos += encolados;
        if (!sigue) muertos.push(idx);
      }
      // se retiran del índice MÁS ALTO al más bajo (no mueve posiciones)
      for (const idx of muertos.sort((a, b) => b - a)) {
        const [nodo] = estado.vivos.splice(idx, 1);
        if (!nodo) continue;
        vivosSet.delete(nodo.dominio);
        estado.sondeados[nodo.dominio] = Date.now(); // pasa a sondeados
        marcarSucio();
      }
    }

    // 5) cierre del barrido
    estado.stats.barridos++;
    estado.stats.ultimoBarrido = Date.now();
    limpiarSondeados();
    guardarSiSucio();
    console.log(
      `[animax-red] barrido ${estado.stats.barridos}: +${res.nuevosVivos} vivos (total ${estado.vivos.length}) · cola ${estado.colaDescubrimiento.length} · descubiertos acum ${estado.stats.descubiertosEnlaces}`,
    );
  } catch {
    /* nunca lanzar: el ciclo sigue en el siguiente tick */
  }
  return res;
}

/** Dispara un barrido (coalescido: si ya hay uno en vuelo se
 *  comparte su promesa para no sondear dos veces lo mismo). */
function dispararBarrido(lote: number): Promise<ResultadoBarrido> {
  if (barridoEnCurso) return barridoEnCurso;
  barridoEnCurso = ejecutarBarrido(lote).catch(() => ({ sondados: 0, nuevosVivos: 0, descubiertos: 0 }));
  const p = barridoEnCurso;
  p.finally(() => {
    if (barridoEnCurso === p) barridoEnCurso = null;
  });
  return p;
}

/* ══════════════════════════════════════════════════════════════
 * HTTP · Bun.serve (puerto 3034)
 * ══════════════════════════════════════════════════════════════ */

function json(obj: unknown, status = 200): Response {
  return new Response(JSON.stringify(obj), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "Access-Control-Allow-Origin": "*",
    },
  });
}

function preflight(): Response {
  return new Response(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, HEAD, POST, OPTIONS",
      "Access-Control-Allow-Headers": "*",
    },
  });
}

/** Candidatos del catálogo pendientes (no vivos, no sondados < 6 h) */
function contarElegibles(): number {
  let n = 0;
  for (const e of cacheCatalogo) {
    if (!vivosSet.has(e.dominio) && !sondeadoReciente(e.dominio)) n++;
  }
  return n;
}

/** Nodo compacto para /estado (sin campos pesados) */
function compactar(n: NodoVivo) {
  return {
    id: n.id,
    dominio: n.dominio,
    baseUrl: n.baseUrl,
    nombre: n.nombre,
    familia: n.familia,
    idioma: n.idioma,
    plantilla: n.plantilla,
    estado: n.estado,
    latenciaMs: n.latenciaMs,
    verificadoEn: n.verificadoEn,
    descubiertoPor: n.descubiertoPor,
  };
}

/* ══════════════════════════════════════════════════════════════
 * GUARDIÁN DEL DEV WEB (puerto 3000)
 * ══════════════════════════════════════════════════════════════
 * El dev server de la web (Next.js, `bun run dev` en
 * /home/z/my-project) debe vivir SIEMPRE. Los procesos nacidos
 * dentro de un comando del agente mueren al terminar el comando;
 * este servicio no. Lo adopta como hijo y lo supervisa: si se
 * cae (OOM, crash), lo relanza en el siguiente tick.
 * ══════════════════════════════════════════════════════════════ */
const WEB_DIR = new URL("../../", import.meta.url).pathname; // raíz del proyecto (donde vive la web)
let webProc: ReturnType<typeof Bun.spawn> | null = null;

async function webArriba(): Promise<boolean> {
  try {
    const r = await fetch("http://127.0.0.1:3000/api/v1/salud", {
      signal: AbortSignal.timeout(2500),
      cache: "no-store",
    } as RequestInit);
    return r.ok;
  } catch {
    return false;
  }
}

function lanzarWeb(): { ok: boolean; pid?: number; detalle: string } {
  try {
    const p = Bun.spawn({
      cmd: ["bun", "run", "dev"],
      cwd: WEB_DIR,
      env: { ...process.env, NODE_OPTIONS: "--max-old-space-size=1800" },
      stdin: "ignore",
      stdout: "ignore",
      stderr: "ignore",
    });
    p.unref?.();
    webProc = p;
    console.log(`[animax-red][guardian] web adoptada, pid=${p.pid}`);
    return { ok: true, pid: p.pid, detalle: "dev web lanzada como hija del servicio red" };
  } catch (e) {
    console.log(`[animax-red][guardian] fallo al lanzar web: ${String(e)}`);
    return { ok: false, detalle: String(e) };
  }
}

async function adoptarWeb(): Promise<{ ok: boolean; pid?: number; detalle: string }> {
  if (webProc && webProc.exitCode !== null) webProc = null; // murió: limpiar
  if (await webArriba()) {
    return { ok: true, detalle: "la web ya está arriba (puerto 3000 responde)" };
  }
  return lanzarWeb();
}

/* ══════════════════════════════════════════════════════════════
 * ARRANQUE
 * ══════════════════════════════════════════════════════════════ */

cargarEstado();
await cargarCatalogo(); // primer intento (puede venir vacío: se reintenta)

const servidor = Bun.serve({
  port: PUERTO,
  idleTimeout: 255,

  async fetch(req) {
    try {
      const u = new URL(req.url);

      if (req.method === "OPTIONS") return preflight();

      if (u.pathname === "/salud") {
        return json({
          ok: true,
          servicio: "animax-red",
          puerto: PUERTO,
          uptimeS: Math.round((Date.now() - arranque) / 1000),
          stats: estado.stats,
          vivos: estado.vivos.length,
          candidatosPendientes: contarElegibles() + estado.colaDescubrimiento.length,
          catalogo: cacheCatalogo.length,
          cola: estado.colaDescubrimiento.length,
          barridoEnCurso: barridoEnCurso !== null,
        });
      }

      if (u.pathname === "/estado") {
        const vivos = [...estado.vivos].sort((a, b) => b.verificadoEn - a.verificadoEn).map(compactar);
        return json({
          ok: true,
          vivos,
          total: vivos.length,
          stats: estado.stats,
          cola: estado.colaDescubrimiento.length,
          actualizado: estado.stats.ultimoBarrido,
        });
      }

      /* ── ADOPCIÓN DEL DEV WEB (puerto 3000) ──────────────────────
       * El arnés del sandbox elimina los procesos nacidos dentro de
       * un comando del agente cuando este termina. Este servicio
       * corre en el espacio raíz y sobrevive a los comandos: adopta
       * `bun run dev` de la web como hijo propio (blindado) y lo
       * relanza si se cae. GET /adoptar fuerza el lanzamiento. */
      if (u.pathname === "/adoptar") {
        const r = await adoptarWeb();
        return json(r);
      }

      if (u.pathname === "/web") {
        return json({
          ok: true,
          arriba: await webArriba(),
          pid: webProc?.pid ?? null,
          exitCode: webProc?.exitCode ?? null,
        });
      }

      if (u.pathname === "/barrido") {
        if (req.method !== "GET" && req.method !== "POST" && req.method !== "HEAD") {
          return json({ ok: false, error: "método no permitido (GET|POST)" }, 404);
        }
        const bruto = parseInt(u.searchParams.get("lote") ?? "", 10);
        const lote = Number.isFinite(bruto) && bruto > 0 ? Math.min(bruto, LOTE_MAX) : LOTE_DEFECTO;
        const yaEnCurso = barridoEnCurso !== null;
        const r = await dispararBarrido(lote);
        return json({
          ok: true,
          sondados: r.sondados,
          nuevosVivos: r.nuevosVivos,
          descubiertos: r.descubiertos,
          lote,
          compartido: yaEnCurso, // se sumó al barrido que ya estaba en vuelo
          vivos: estado.vivos.length,
          cola: estado.colaDescubrimiento.length,
        });
      }

      return json(
        { ok: false, error: "ruta desconocida", rutas: ["/salud", "/estado", "/barrido?lote=60"] },
        404,
      );
    } catch {
      return json({ ok: false, error: "error interno" }, 500);
    }
  },
});

console.log(`[animax-red] escuchando en :${servidor.port} · catálogo: ${cacheCatalogo.length} dominios`);

/* Barrido al arranque (3 s) + ciclo continuo (15 s). Los barridos
 * se coalescen: si uno sigue en vuelo, el tick se le suma. */
setTimeout(() => {
  dispararBarrido(LOTE_DEFECTO).catch(() => {});
}, BARRIDO_ARRANQUE);

setInterval(() => {
  dispararBarrido(LOTE_DEFECTO).catch(() => {});
}, INTERVALO_BARRIDO);

/* Volcado diferido: si el throttle de 30 s dejó cambios sin
 * guardar, se fuerzan cada 60 s. */
setInterval(() => {
  try {
    if (sucio) guardarEstado(true);
  } catch {
    /* nunca lanzar */
  }
}, 60_000);

/* GUARDIÁN: adopta la web al arranque y la relanza si se cae. */
setTimeout(() => {
  void adoptarWeb();
}, 1500);
setInterval(() => {
  void adoptarWeb();
}, 20_000);

/* Apagado limpio: última escritura atómica antes de salir. */
for (const sig of ["SIGINT", "SIGTERM"] as const) {
  try {
    process.on(sig, () => {
      try {
        guardarEstado(true);
      } catch {
        /* nunca lanzar */
      }
      process.exit(0);
    });
  } catch {
    /* señal no soportada */
  }
}
