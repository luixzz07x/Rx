"use client";

/* ============================================================
 * ANIMAX ULTRA · CLIENTE API v2
 * ------------------------------------------------------------
 * Contrato con /api/v1 + el gancho estrella: useBuscarUltra,
 * que dispara la RONDA 1 (rápida) y luego la ULTRARONDA 2
 * (todas las fuentes, timeout extendido) automáticamente.
 * ============================================================ */

import { createElement, useState, type ReactNode } from "react";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";

/* ── TIPOS ──────────────────────────────────────────────── */

export type Idioma = "latino" | "sub" | "dual";

export interface FuenteAnime {
  fuente: string;
  nombre: string;
  slugLocal: string;
  url?: string;
  idioma: string;
}

export interface TarjetaAnime {
  titulo: string;
  slug: string;
  portada: string;
  sinopsis?: string;
  generos: string[];
  estado?: string;
  totalEpisodios?: number;
  idioma: Idioma;
  fuentes: FuenteAnime[];
  episodioReciente?: number;
  tipo?: string;
  disponible?: boolean;
  anilistId?: number;
  puntuacion?: number;
  anio?: number;
  formato?: string;
}

export interface EpisodioFeed {
  titulo: string;
  slug: string;
  portada: string;
  numero: number;
  idioma: string;
  fuente: string;
  nombreFuente: string;
  fecha?: string;
}

export interface EpisodioDetalle {
  numero: number;
  titulo?: string;
  fecha?: string;
  idioma?: "latino" | "sub" | "dual";
}

export interface TemporadaRef {
  anilistId: number;
  titulo: string;
  formato?: string;
  anio?: number;
  totalEpisodios?: number;
  actual?: boolean;
  esTemporada?: boolean;
}

export interface DetalleAnime {
  titulo: string;
  slug: string;
  portada: string;
  sinopsis?: string;
  generos: string[];
  estado?: string;
  totalEpisodios: number;
  idioma: Idioma;
  tipo?: string;
  fuentes: FuenteAnime[];
  episodios: EpisodioDetalle[];
  anilistId?: number;
  portadaHD?: string;
  banner?: string;
  sinopsisEs?: string;
  tituloEn?: string;
  tituloJp?: string;
  estudio?: string;
  anio?: number;
  puntuacion?: number;
  trailer?: string;
  temporadas?: TemporadaRef[];
  latinoHasta?: number;
}

export interface ServidorVideo {
  servidor: string;
  tipo: "mp4" | "m3u8" | "mpd" | "embed" | "external";
  url: string;
  streamUrl?: string;
  resuelto: boolean;
  idioma?: "latino" | "sub";
  ms?: number;
  nivelConfianza?: number;
  fuente: string;
  nombreFuente?: string;
  confianza?: number;
  estado?: "ok" | "lento";
}

export interface DatosUltimos {
  episodios: EpisodioFeed[];
  populares: TarjetaAnime[];
}

export interface DatosServidores {
  episodio: number;
  servidores: ServidorVideo[];
}

export interface RespuestaCarrera {
  ok: boolean;
  episodio: number;
  ganador: ServidorVideo | null;
  respaldos: ServidorVideo[];
  ms: number;
  msGanador: number | null;
  caliente: boolean;
  participantes: number;
  corriendo: number;
  viaAgregador: boolean;
  error?: string;
}

export interface Curado {
  titulo: string;
  slug: string;
  portada?: string;
  idioma: Idioma;
  totalEpisodios?: number;
  disponible: boolean;
}

export interface EntradaFranquicia {
  titulo: string;
  slug: string;
  portada?: string;
  idioma: Idioma;
  totalEpisodios?: number;
  tipo?: "serie" | "pelicula";
  disponible: boolean;
}

export interface Franquicia {
  id: string;
  nombre: string;
  descripcion: string;
  entradas: EntradaFranquicia[];
}

/* ── JERARQUÍA ANIMAX-MEGA («servidores dentro de servidores») ──
 * 2 MEGA (latino/sub) × 11 ULTRA × 50 Normal × 80 Animax = 88.000. */

export type IdMega = "latino" | "sub";

export interface MegaResumen {
  id: IdMega;
  nombre: string;
  descripcion: string;
  disponible: boolean;
  /** true = su idioma no resolvió aún: sirve el stream del otro
   *  mega mientras la caza de doblaje sigue (ambos al 100%). */
  enPrestamo?: boolean;
  ultras: number;
  normales: number;
  hojas: number;
  salud: number;
  ms?: number;
}

export interface UltraResumen {
  idx: number;
  nombre: string;
  normales: number;
  hojas: number;
  salud: number;
}

export interface NormalResumen {
  idx: number;
  nombre: string;
  animax: number;
  salud: number;
}

export interface HojaAnimax {
  idx: number;
  nombre: string;
  via: "proxy" | "directo";
  tipo: string;
  calidad: string;
  salud: number;
  servidor: ServidorVideo;
  streamUrl: string;
}

/* ── ROUTER HASH ───────────────────────────────────────── */

export type Ruta =
  | { vista: "inicio" }
  | { vista: "buscar"; q: string }
  | { vista: "anime"; slug: string }
  | { vista: "ver"; slug: string; ep: number }
  | { vista: "navegador"; slug?: string; ep?: number }
  | { vista: "descubrir"; pestaña: "tendencias" | "latino" | "sub" | "peliculas" | "generos" }
  | { vista: "genero"; nombre: string }
  | { vista: "milista" }
  | { vista: "ajustes" };

export function navegar(ruta: string): void {
  const destino = ruta.startsWith("#") ? ruta : `#${ruta}`;
  if (window.location.hash === destino) {
    window.dispatchEvent(new HashChangeEvent("hashchange"));
    return;
  }
  window.location.hash = destino;
}

function decodificar(p: string): string {
  try {
    return decodeURIComponent(p);
  } catch {
    return p;
  }
}

export function parsearHash(hash: string): Ruta {
  const bruto = hash.replace(/^#/, "").replace(/^\//, "");
  const partes = bruto.split("/").filter(Boolean).map(decodificar);
  if (partes.length === 0) return { vista: "inicio" };
  switch (partes[0]) {
    case "buscar":
      return { vista: "buscar", q: partes.slice(1).map(decodificar).join("/") || "" };
    case "anime":
      return partes.length >= 2 ? { vista: "anime", slug: partes[1] } : { vista: "inicio" };
    case "ver": {
      if (partes.length >= 3) {
        const ep = Number.parseInt(partes[2], 10);
        return {
          vista: "ver",
          slug: partes[1],
          ep: Number.isFinite(ep) ? Math.max(1, ep) : 1,
        };
      }
      return partes.length >= 2
        ? { vista: "ver", slug: partes[1], ep: 1 }
        : { vista: "inicio" };
    }
    case "latino":
      return { vista: "descubrir", pestaña: "latino" };
    case "sub":
      return { vista: "descubrir", pestaña: "sub" };
    case "navegador": {
      // #/navegador · #/navegador/ver/{slug}/{ep}
      if (partes[1] === "ver" && partes.length >= 4) {
        const ep = Number.parseInt(partes[3], 10);
        return {
          vista: "navegador",
          slug: partes[2],
          ep: Number.isFinite(ep) ? Math.max(1, ep) : 1,
        };
      }
      return { vista: "navegador" };
    }
    case "peliculas":
      return { vista: "descubrir", pestaña: "peliculas" };
    case "genero":
      return partes.length >= 2 ? { vista: "genero", nombre: partes[1] } : { vista: "descubrir", pestaña: "generos" };
    case "descubrir":
    case "ultimos":
      return { vista: "descubrir", pestaña: "tendencias" };
    case "milista":
      return { vista: "milista" };
    case "ajustes":
      return { vista: "ajustes" };
    default:
      return { vista: "inicio" };
  }
}

/* ── NÚCLEO HTTP ───────────────────────────────────────── */

interface RespuestaAPI<T> {
  ok: boolean;
  data?: T;
  error?: string;
  fuentesOk?: string[];
  fuentesFallidas?: string[];
  ms?: number;
}

async function apiGet<T>(ruta: string): Promise<T> {
  const res = await fetch(ruta, { headers: { Accept: "application/json" } });
  let json: RespuestaAPI<T>;
  try {
    json = (await res.json()) as RespuestaAPI<T>;
  } catch {
    throw new Error(`Respuesta inválida del servidor (${res.status})`);
  }
  if (!res.ok || !json.ok) throw new Error(json.error ?? `Error HTTP ${res.status}`);
  return json.data as T;
}

export function QueryProvider({ children }: { children: ReactNode }) {
  const [cliente] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            retry: 1,
            staleTime: 60 * 1000,
            // AUTO-ACTUALIZACIÓN: al volver a la app (pestaña activa,
            // móvil despierto, APK en primer plano) las queries vencidas
            // se refrescan solas. Es lo que hace que "los animes se
            // actualicen solos" sin recargar la página.
            refetchOnWindowFocus: true,
            refetchOnReconnect: true,
          },
        },
      })
  );
  return createElement(QueryClientProvider, { client: cliente }, children);
}

/* ── SALUD (reporte fire-and-forget) ───────────────────── */

export function reportarServidor(clave: string, exito: boolean): void {
  try {
    void fetch("/api/v1/salud/reporte", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ clave, exito }),
      keepalive: true,
    }).catch(() => undefined);
  } catch {
    /* silencioso */
  }
}

/* ── FETCHERS ──────────────────────────────────────────── */

export function fetchUltimos(): Promise<DatosUltimos> {
  return apiGet<DatosUltimos>("/api/v1/ultimos");
}

export async function fetchBuscar(
  q: string,
  ronda: 1 | 2 = 1
): Promise<{
  resultados: TarjetaAnime[];
  fuentesOk: string[];
  fuentesFallidas: string[];
  ultra: boolean;
  ms: number;
}> {
  const res = await fetch(`/api/v1/buscar?q=${encodeURIComponent(q)}&ronda=${ronda}`);
  let json: RespuestaAPI<{ resultados: TarjetaAnime[] }> & Partial<{
    fuentesOk: string[];
    fuentesFallidas: string[];
    ms: number;
  }>;
  try {
    json = (await res.json()) as typeof json;
  } catch {
    throw new Error(`Respuesta inválida del servidor (${res.status})`);
  }
  if (!res.ok || !json.ok) throw new Error(json.error ?? `Error HTTP ${res.status}`);
  return {
    resultados: json.data?.resultados ?? [],
    fuentesOk: json.fuentesOk ?? [],
    fuentesFallidas: json.fuentesFallidas ?? [],
    ultra: ronda === 2,
    ms: json.ms ?? 0,
  };
}

export function fetchTurboSugerencias(q: string): Promise<{
  sugerencias: { titulo: string; slug: string; portada: string; idioma: Idioma; totalEpisodios: number }[];
  ms: number;
}> {
  return apiGet(`/api/v1/turbo/sugerencias?q=${encodeURIComponent(q)}`);
}

export function fetchAnime(slug: string): Promise<DetalleAnime> {
  return apiGet<DetalleAnime>(`/api/v1/anime/${encodeURIComponent(slug)}`);
}

export function fetchServidores(slug: string, ep: number): Promise<DatosServidores> {
  return apiGet<DatosServidores & { calentando?: boolean; ms?: number }>(
    `/api/v1/turbo/ver?slug=${encodeURIComponent(slug)}&ep=${ep}`
  ).then((r) => {
    if (r.servidores.length > 0) return r;
    return apiGet<DatosServidores>(`/api/v1/servidores/${encodeURIComponent(slug)}/${ep}`);
  });
}

export async function fetchCarrera(
  slug: string,
  ep: number,
  idioma: "latino" | "sub" = "latino"
): Promise<RespuestaCarrera> {
  const res = await fetch(
    `/api/v1/carrera/resolver?slug=${encodeURIComponent(slug)}&ep=${ep}&idioma=${idioma}`,
    { headers: { Accept: "application/json" } }
  );
  try {
    return (await res.json()) as RespuestaCarrera;
  } catch {
    return {
      ok: false,
      episodio: ep,
      ganador: null,
      respaldos: [],
      ms: 0,
      msGanador: null,
      caliente: false,
      participantes: 0,
      corriendo: 0,
      viaAgregador: false,
      error: `Respuesta inválida (${res.status})`,
    };
  }
}

export function fetchCatalogo(
  idioma?: string,
  genero?: string,
  tipo?: string
): Promise<{ resultados: TarjetaAnime[] }> {
  const params = new URLSearchParams();
  if (idioma) params.set("idioma", idioma);
  if (genero) params.set("genero", genero);
  if (tipo) params.set("tipo", tipo);
  const qs = params.toString();
  return apiGet<{ resultados: TarjetaAnime[] }>(`/api/v1/catalogo${qs ? `?${qs}` : ""}`);
}

export function fetchGeneros(): Promise<{ generos: { nombre: string; total: number }[] }> {
  return apiGet("/api/v1/generos");
}

export function fetchCurados(): Promise<{ curados: Curado[] }> {
  return apiGet("/api/v1/curados");
}

export function fetchFranquicias(): Promise<{ franquicias: Franquicia[]; construyendo?: boolean }> {
  return apiGet("/api/v1/franquicias");
}

export function fetchIABuscar(q: string): Promise<{
  interpretacion: string;
  ia: boolean;
  resultados: TarjetaAnime[];
  ms: number;
}> {
  return apiGet(`/api/v1/ia/buscar?q=${encodeURIComponent(q)}`);
}

/* ── JERARQUÍA MEGA: fetchers por nivel ─────────────────── */

export function fetchMegaMegas(
  slug: string,
  ep: number
): Promise<{ megas: MegaResumen[]; episodio: number }> {
  return apiGet(`/api/v1/mega?slug=${encodeURIComponent(slug)}&ep=${ep}&nivel=megas`);
}

export function fetchMegaUltras(
  slug: string,
  ep: number,
  mega: IdMega
): Promise<{ mega: string; ultras: UltraResumen[] }> {
  return apiGet(
    `/api/v1/mega?slug=${encodeURIComponent(slug)}&ep=${ep}&nivel=ultras&mega=${mega}`
  );
}

export function fetchMegaNormales(
  slug: string,
  ep: number,
  mega: IdMega,
  ultra: number
): Promise<{ mega: string; ultra: string; normales: NormalResumen[] }> {
  return apiGet(
    `/api/v1/mega?slug=${encodeURIComponent(slug)}&ep=${ep}&nivel=normales&mega=${mega}&ultra=${ultra}`
  );
}

export function fetchMegaAnimax(
  slug: string,
  ep: number,
  mega: IdMega,
  ultra: number,
  normal: number
): Promise<{ mega: string; ultra: string; normal: string; hojas: HojaAnimax[] }> {
  return apiGet(
    `/api/v1/mega?slug=${encodeURIComponent(slug)}&ep=${ep}&nivel=animax&mega=${mega}&ultra=${ultra}&normal=${normal}`
  );
}

export function fetchMegaMejor(
  slug: string,
  ep: number,
  mega: IdMega
): Promise<{ hoja: HojaAnimax }> {
  return apiGet(
    `/api/v1/mega?slug=${encodeURIComponent(slug)}&ep=${ep}&nivel=mejor&mega=${mega}`
  );
}

/* ── RED DE INDEXADORES (88.000 por grupos) ────────────── */

export interface InfoGrupoIndexador {
  id: string;
  nombre: string;
  funcion: string;
  indexadores: number;
  porMega: number;
  porUltra: number;
  porNormal: number;
}

export interface ResumenIndexadores {
  total: number;
  grupos: InfoGrupoIndexador[];
  megas: { id: IdMega; nombre: string; indexadores: number; grupos: number }[];
  estructura: { megas: number; ultrasPorMega: number; normalesPorUltra: number; hojasPorNormal: number };
}

export function fetchIndexadores(): Promise<ResumenIndexadores> {
  return apiGet("/api/v1/indexadores");
}

/* ── ENLACES DE DESCARGA DIRECTA ───────────────────────── */

export interface EnlaceDescarga {
  idioma: "latino" | "sub";
  servidor: string;
  tipo: "mp4" | "m3u8" | "mpd" | "embed" | "external";
  calidad: string;
  resuelto: boolean;
  urlDirecta?: string;
  urlProxy: string;
  urlDescarga: string;
  peso?: number;
  fuente: string;
}

export interface DatosDescargas {
  episodio: number;
  enlaces: EnlaceDescarga[];
  externos: EnlaceDescarga[];
  total: number;
}

export function fetchDescargasEnlaces(slug: string, ep: number): Promise<DatosDescargas> {
  return apiGet(
    `/api/v1/descargar/enlaces?slug=${encodeURIComponent(slug)}&ep=${ep}`
  );
}

/* ── PRECALENTAMIENTO (fire-and-forget) ────────────────── */

export function precalentarServidores(slug: string, ep: number, detalle = false): void {
  try {
    void fetch("/api/v1/turbo/precalentar", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ slug, ep, detalle }),
      keepalive: true,
    }).catch(() => undefined);
  } catch {
    /* silencioso */
  }
}

export function precalentarCarrera(slug: string, eps: number[]): void {
  try {
    void fetch("/api/v1/carrera/precalentar", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ slug, eps }),
      keepalive: true,
    }).catch(() => undefined);
  } catch {
    /* silencioso */
  }
}

/* ── HOOKS ─────────────────────────────────────────────── */

export function useUltimos() {
  return useQuery({
    queryKey: ["animax", "ultimos"],
    queryFn: fetchUltimos,
    staleTime: 90_000,
    refetchInterval: 90_000,
    // También con la pestaña en segundo plano (APK/PWA en el móvil):
    // el feed es barato (RAM del servidor) y así SIEMPRE está fresco.
    refetchIntervalInBackground: true,
  });
}

export function useAnime(slug: string) {
  return useQuery({
    queryKey: ["animax", "anime", slug],
    queryFn: () => fetchAnime(slug),
    enabled: slug.length > 0,
    staleTime: 3_600_000,
  });
}

export function useServidores(slug: string, ep: number, enabled = true) {
  return useQuery({
    queryKey: ["animax", "servidores", slug, ep],
    queryFn: () => fetchServidores(slug, ep),
    enabled: enabled && slug.length > 0 && ep > 0,
    staleTime: 300_000,
  });
}

export function useCarrera(slug: string, ep: number, idioma: "latino" | "sub" = "latino") {
  return useQuery({
    queryKey: ["animax", "carrera", slug, ep, idioma],
    queryFn: () => fetchCarrera(slug, ep, idioma),
    enabled: slug.length > 0 && ep > 0,
    staleTime: 5 * 60_000,
    retry: 1,
  });
}

/* ── Hooks de la jerarquía MEGA (bajo demanda: se activan al
 *    navegar la hoja de servidores, no al cargar el player). ── */

export function useMegaMegas(slug: string, ep: number, enabled = true) {
  return useQuery({
    queryKey: ["animax", "mega", slug, ep],
    queryFn: () => fetchMegaMegas(slug, ep),
    enabled: enabled && slug.length > 0 && ep > 0,
    staleTime: 5 * 60_000,
    retry: 1,
  });
}

export function useMegaUltras(slug: string, ep: number, mega: IdMega | null, enabled = true) {
  return useQuery({
    queryKey: ["animax", "mega", slug, ep, "ultras", mega],
    queryFn: () => fetchMegaUltras(slug, ep, mega as IdMega),
    enabled: enabled && mega !== null && slug.length > 0 && ep > 0,
    staleTime: 5 * 60_000,
    retry: 1,
  });
}

export function useMegaNormales(
  slug: string,
  ep: number,
  mega: IdMega | null,
  ultra: number | null,
  enabled = true
) {
  return useQuery({
    queryKey: ["animax", "mega", slug, ep, "normales", mega, ultra],
    queryFn: () => fetchMegaNormales(slug, ep, mega as IdMega, ultra as number),
    enabled: enabled && mega !== null && ultra !== null && slug.length > 0 && ep > 0,
    staleTime: 5 * 60_000,
    retry: 1,
  });
}

export function useMegaAnimax(
  slug: string,
  ep: number,
  mega: IdMega | null,
  ultra: number | null,
  normal: number | null,
  enabled = true
) {
  return useQuery({
    queryKey: ["animax", "mega", slug, ep, "animax", mega, ultra, normal],
    queryFn: () =>
      fetchMegaAnimax(slug, ep, mega as IdMega, ultra as number, normal as number),
    enabled:
      enabled && mega !== null && ultra !== null && normal !== null && slug.length > 0 && ep > 0,
    staleTime: 5 * 60_000,
    retry: 1,
  });
}

export function useCatalogo(idioma?: string, genero?: string, tipo?: string) {
  return useQuery({
    queryKey: ["animax", "catalogo", idioma ?? null, genero ?? null, tipo ?? null],
    queryFn: () => fetchCatalogo(idioma, genero, tipo),
    staleTime: 5 * 60_000,
  });
}

export function useGeneros() {
  return useQuery({
    queryKey: ["animax", "generos"],
    queryFn: fetchGeneros,
    staleTime: 10 * 60_000,
  });
}

export function useCurados() {
  return useQuery({ queryKey: ["animax", "curados"], queryFn: fetchCurados, staleTime: 60 * 60_000 });
}

export function useFranquicias() {
  return useQuery({
    queryKey: ["animax", "franquicias"],
    queryFn: fetchFranquicias,
    staleTime: 60 * 60_000,
    refetchInterval: (r) => (r.state.data?.construyendo ? 15_000 : false),
  });
}

export function useIABuscar(q: string) {
  const limpio = q.trim();
  return useQuery({
    queryKey: ["animax", "ia-buscar", limpio],
    queryFn: () => fetchIABuscar(limpio),
    enabled: limpio.length >= 2,
    staleTime: 10 * 60_000,
  });
}

export function useTurboSugerencias(q: string) {
  const limpio = q.trim();
  return useQuery({
    queryKey: ["animax", "turbo-sugerencias", limpio],
    queryFn: () => fetchTurboSugerencias(limpio),
    enabled: limpio.length >= 2,
    staleTime: 120_000,
  });
}

/* ═════════════════════════════════════════════════════════
 * ULTRASEARCH · el megaplugin de búsqueda
 * ----------------------------------------------------------
 * Dos rondas encadenadas:
 *  · RONDA 1: fuentes activas, timeout corto — resultados YA.
 *  · ULTRARONDA (automática ~4 s después): TODO el pool de
 *    fuentes (activas + standby + familia Dooplay) con timeout
 *    extendido; fusiona y reordena. El usuario ve la lista
 *    "engordarse" sola sin tocar nada.
 * ═════════════════════════════════════════════════════════ */

export interface EstadoBuscarUltra {
  /** true mientras la ultraronda sigue corriendo. */
  ultraCargando: boolean;
  /** resultados a mostrar (ultraronda si llegó, si no ronda 1). */
  resultados: TarjetaAnime[];
  fuentesOk: string[];
  fuentesFallidas: string[];
  /** 1 o 2 según la última ronda con datos. */
  ronda: 1 | 2;
  cargando: boolean;
  error: unknown;
  refetch: () => void;
}

export function useBuscarUltra(q: string): EstadoBuscarUltra {
  const limpio = q.trim();
  const ronda1 = useQuery({
    queryKey: ["animax", "buscar", limpio],
    queryFn: () => fetchBuscar(limpio, 1),
    enabled: limpio.length >= 2,
    staleTime: 300_000,
  });

  // La ULTRARONDA se dispara sola 4 s después de que la ronda 1
  // tenga datos (la espera vive dentro del queryFn, sin efectos):
  // el usuario ve resultados YA y luego la lista se engorda sola.
  const ronda2 = useQuery({
    queryKey: ["animax", "buscar-ultra", limpio],
    queryFn: async () => {
      await new Promise((resolver) => setTimeout(resolver, 4000));
      return fetchBuscar(limpio, 2);
    },
    enabled: ronda1.data !== undefined && limpio.length >= 2,
    staleTime: 600_000,
    retry: 0,
  });

  const datos2 = ronda2.data;
  const datos1 = ronda1.data;
  const usarUltra = datos2 && datos2.resultados.length >= (datos1?.resultados.length ?? 0);
  const activo = usarUltra ? datos2 : datos1;

  return {
    ultraCargando: ronda2.isFetching,
    resultados: activo?.resultados ?? [],
    fuentesOk: activo?.fuentesOk ?? [],
    fuentesFallidas: activo?.fuentesFallidas ?? [],
    ronda: usarUltra ? 2 : 1,
    cargando: ronda1.isLoading,
    error: ronda1.error,
    refetch: () => {
      void ronda1.refetch();
    },
  };
}

/* ── UTILIDADES DE IDIOMA ──────────────────────────────── */

export function etiquetaIdioma(idioma: string): string {
  const n = idioma.toLowerCase();
  if (n.includes("lat")) return "LATINO";
  if (n.includes("dual")) return "DUAL";
  if (n.includes("sub")) return "SUB";
  return idioma.toUpperCase();
}

export function esLatino(idioma: string): boolean {
  const n = idioma.toLowerCase();
  return n.includes("lat") || n.includes("dual");
}

/** ══ v15 · PROXY RÁPIDO AUTOCURABLE (cliente) ══════════════════
 * PROBLEMA: urlStreamDe inyectaba XTransformPort=3031 A CIEGAS.
 * En el sandbox, el gateway enruta ese parámetro DIRECTO al
 * mini-servicio de bytes — si está caído, Caddy responde 502 y
 * la petición JAMÁS llega a Next.js: el video no arranca y el
 * reproductor rota fuentes para siempre («Recuperando señal»
 * eterno — exactamente el bug de producción).
 *
 * SOLUCIÓN: sonda de salud del mini-servicio ANTES de inyectar
 * el puerto. `/salud?XTransformPort=3031` responde 200 si el
 * servicio vive; si está muerto el gateway da 502 → URLs SIN
 * puerto → el video fluye por la route interna de Next.js
 * (siempre existe, es parte de la propia app). Caché 45 s. */
let proxyRapidoVivo: boolean | null = null;
let proxyRapidoChequeadoEn = 0;
let sondaProxyEnVuelo: Promise<boolean> | null = null;
const TTL_PROXY_OK = 45_000;
const TTL_PROXY_MALO = 10_000;

function sondearProxyRapido(): Promise<boolean> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 2500);
  return fetch("/salud?XTransformPort=3031", { cache: "no-store", signal: ctrl.signal })
    .then((r) => {
      clearTimeout(t);
      return r.ok;
    })
    .catch(() => {
      clearTimeout(t);
      return false;
    });
}

async function proxyRapidoDisponible(): Promise<boolean> {
  // solo en el navegador (SSR no tiene gateway)
  if (typeof window === "undefined") return false;
  const ahora = Date.now();
  if (proxyRapidoVivo !== null) {
    const ttl = proxyRapidoVivo ? TTL_PROXY_OK : TTL_PROXY_MALO;
    if (ahora - proxyRapidoChequeadoEn < ttl) return proxyRapidoVivo;
  }
  if (!sondaProxyEnVuelo) {
    sondaProxyEnVuelo = sondearProxyRapido().finally(() => {
      sondaProxyEnVuelo = null;
    });
  }
  try {
    proxyRapidoVivo = await sondaProxyEnVuelo;
    proxyRapidoChequeadoEn = Date.now();
  } catch {
    proxyRapidoVivo = false;
    proxyRapidoChequeadoEn = Date.now();
  }
  return proxyRapidoVivo;
}

/** Arranca la sonda temprano (la llama el shell al montar). */
export function precalentarProxyRapido(): void {
  void proxyRapidoDisponible();
}

/** URL del stream servida por el proxy ANIMAX (sin CORS).
 *  XTransformPort=3031 SOLO si el mini-servicio rápido está VIVO
 *  (sonda de salud con caché). Si está muerto, la URL va directa
 *  a la route interna /api/v1/stream de Next.js — el video
 *  SIEMPRE tiene un camino que responde. */
export function urlStreamDe(servidor: ServidorVideo): string {
  const ref = servidor.url ? `&ref=${encodeURIComponent(servidor.url)}` : "";
  const sinPuerto = `/api/v1/stream?url=${encodeURIComponent(servidor.url)}${ref}`;
  const cacheada = servidor.streamUrl;
  if (!cacheada) return sinPuerto;
  // Solo tocan las URLs del proxy ANIMAX; el resto (externas
  // absolutas, etc.) se devuelven verbatim.
  if (!cacheada.startsWith("/api/v1/stream")) return cacheada;
  try {
    // base dummy: la API URL exige base absoluta para rutas relativas
    const u = new URL(cacheada, "https://animax.local");
    if (!u.searchParams.has("XTransformPort")) return cacheada; // ya sin puerto (backend lo decidió)
    if (proxyRapidoVivo === false) {
      // proxy rápido caído: quitar el puerto y servir por Next.js
      u.searchParams.delete("XTransformPort");
      return `${u.pathname}${u.search}${u.hash}`;
    }
    if (proxyRapidoVivo === true) return cacheada; // ya enrutada y el proxy vive
    // estado desconocido: la sonda corre en background; mientras
    // tanto camino seguro (la route interna SIEMPRE responde y a
    // su vez delega al rápido si puede)
    u.searchParams.delete("XTransformPort");
    return `${u.pathname}${u.search}${u.hash}`;
  } catch {
    return cacheada; // URL corrupta: mejor el original tal cual
  }
}
