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
  tipo: "mp4" | "m3u8" | "embed" | "external";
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

/* ── ROUTER HASH ───────────────────────────────────────── */

export type Ruta =
  | { vista: "inicio" }
  | { vista: "buscar"; q: string }
  | { vista: "anime"; slug: string }
  | { vista: "ver"; slug: string; ep: number }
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

/** URL del stream servida por el proxy ANIMAX (sin CORS).
 *  XTransformPort=3031: el gateway enruta directo al mini-servicio
 *  de streaming (proxy de bytes puro) — fix del video entrecortado.
 *  FIX BUG "video va lento": las entradas cacheadas en SQLite
 *  guardan streamUrl de ANTES del mini-servicio (sin XTransformPort)
 *  y sus bytes iban al handler de Next.js (2-30 s por range request)
 *  en vez del proxy rápido :3031. Aquí se reinyecta el parámetro
 *  con la API URL de JS (nada de hacks de string), conservando
 *  url, ref y el resto de la query tal cual. */
export function urlStreamDe(servidor: ServidorVideo): string {
  const cacheada = servidor.streamUrl;
  if (cacheada) {
    // Solo tocan las URLs del proxy ANIMAX; el resto (externas
    // absolutas, etc.) se devuelven verbatim.
    if (!cacheada.startsWith("/api/v1/stream")) return cacheada;
    try {
      // base dummy: la API URL exige base absoluta para rutas relativas
      const u = new URL(cacheada, "https://animax.local");
      if (u.searchParams.has("XTransformPort")) return cacheada; // ya enrutada
      u.searchParams.set("XTransformPort", "3031");
      return `${u.pathname}${u.search}${u.hash}`;
    } catch {
      return cacheada; // URL corrupta: mejor el original tal cual
    }
  }
  const ref = servidor.url ? `&ref=${encodeURIComponent(servidor.url)}` : "";
  return `/api/v1/stream?XTransformPort=3031&url=${encodeURIComponent(servidor.url)}${ref}`;
}

/* Tendencias del momento (índice RAM, <50 ms). */
export function useTurboTendencias() {
  return useQuery({
    queryKey: ["animax", "turbo-tendencias"],
    queryFn: () =>
      apiGet<{ tendencias: { titulo: string; slug: string }[]; ms: number }>(
        "/api/v1/turbo/tendencias"
      ),
    staleTime: 5 * 60_000,
  });
}
