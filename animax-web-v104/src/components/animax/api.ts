"use client";

import { createElement, useState, type ReactNode } from "react";
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";

/* ============================================================
 * TIPOS (contrato API v1)
 * ============================================================ */

export type Idioma = "latino" | "sub" | "dual";

export interface FuenteAnime {
  fuente: string;
  nombre: string;
  slugLocal: string;
  url?: string;
  idioma: string;
}

export interface AnimeCard {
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
  /* ── Híbrido AniList (fase "siempre encuentra el anime") ── */
  /** false = ficha oficial sin fuente hispana todavía (al abrirla
   *  el backend busca fuentes vivas on-demand). */
  disponible?: boolean;
  anilistId?: number;
  /** Puntuación AniList 0-100 */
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
  /** Doblado al latino en las fuentes (badge LAT) — fase reproducción total */
  idioma?: "latino" | "sub" | "dual";
}

/** Entrada de temporada/franquicia de una ficha (relaciones AniList). */
export interface TemporadaRef {
  anilistId: number;
  titulo: string;
  formato?: string;
  anio?: number;
  totalEpisodios?: number;
  actual?: boolean;
  esTemporada?: boolean;
}

export interface AnimeDetalle {
  titulo: string;
  slug: string;
  /** Ya priorizada por el backend (HD/español si existen). */
  portada: string;
  sinopsis?: string;
  generos: string[];
  estado?: string;
  totalEpisodios: number;
  idioma: Idioma;
  tipo?: string;
  fuentes: FuenteAnime[];
  episodios: EpisodioDetalle[];
  /* ── Extras enriquecidos (opcionales, fase ficha PRO) ── */
  anilistId?: number;
  /** Portada XL oficial (AniList) — «portada» ya la usa si existe. */
  portadaHD?: string;
  /** Imagen horizontal para la cabecera de la ficha. */
  banner?: string;
  /** Sinopsis en español («sinopsis» ya viene priorizada con ella). */
  sinopsisEs?: string;
  tituloEn?: string;
  tituloJp?: string;
  estudio?: string;
  anio?: number;
  /** 0-100 (media AniList en escala 100). */
  puntuacion?: number;
  /** URL de YouTube del tráiler. */
  trailer?: string;
  /** Temporadas y películas de la misma saga (chips navegables). */
  temporadas?: TemporadaRef[];
  /** Último episodio con doblaje latino conocido. */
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
  /** 1 = verificado · 2 = extraído sin verificar · 3 = embed (auto) */
  nivelConfianza?: number;
  fuente: string;
  nombreFuente?: string;
  /* ── Salud del servidor (fase "siempre reproduce") ── */
  /** Fiabilidad histórica 0-100 reportada por el reproductor (55 = sin datos). */
  confianza?: number;
  /** "ok" = verificado vivo · "lento" = más dudoso · undefined = embed auto. */
  estado?: "ok" | "lento";
}

export interface DatosUltimos {
  episodios: EpisodioFeed[];
  populares: AnimeCard[];
}

export interface DatosBuscar {
  resultados: AnimeCard[];
  fuentesOk: string[];
  fuentesFallidas: string[];
  ms: number;
}

export interface DatosGeneros {
  generos: { nombre: string; total: number }[];
}

export interface DatosServidores {
  episodio: number;
  servidores: ServidorVideo[];
}

export interface Curado {
  titulo: string;
  slug: string;
  portada?: string;
  idioma: Idioma;
  totalEpisodios?: number;
  disponible: boolean;
}

export interface DatosCurados {
  curados: Curado[];
}

/* ============================================================
 * FRANQUICIAS — universos completos en español (One Piece,
 * Naruto, Rent a Girlfriend, Dragon Ball… con todas sus
 * películas y temporadas)
 * ============================================================ */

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

export interface DatosFranquicias {
  franquicias: Franquicia[];
  /** true mientras la primera construcción (refs directas) sigue
   *  corriendo en background — la UI debe volver a pedir en 15 s. */
  construyendo?: boolean;
}

/* ============================================================
 * BÚSQUEDA INTELIGENTE (estilo Seekee) — la IA interpreta lo
 * que quieres ver y lo encuentra en todas las fuentes
 * ============================================================ */

export interface DatosIABuscar {
  /** Qué entendió la IA de tu consulta (se muestra al usuario) */
  interpretacion: string;
  /** true si la interpretación vino de la IA (false = heurística) */
  ia: boolean;
  resultados: AnimeCard[];
  ms: number;
}

/* ============================================================
 * TELEGRAM · videos de canales públicos extraídos en la app
 * ============================================================ */

export interface PostTG {
  canal: string;
  postId: number;
  tipo: "video" | "grande" | "doc" | "otro";
  /** reproducible/descargable directo (MP4 público de telesco.pe) */
  extraible: boolean;
  titulo: string;
  duracion?: string;
  fecha?: string;
  numero?: number;
  anime?: string;
  /** "latino" | "sub" | "" (desconocido) */
  idioma: string;
  url: string;
}

export interface DatosCanalTG {
  canal: string;
  nombre?: string;
  guardado: boolean;
  posts: PostTG[];
  restringidos?: number;
  extraibles: number;
  maxPost?: number;
  ultimaSync?: string;
}

export interface CanalGuardadoTG {
  canal: string;
  nombre?: string;
  posts: number;
  extraibles: number;
  ultimaSync?: string;
}

export interface SugerenciaCanalTG {
  canal: string;
  nombre?: string;
}

export interface VideoTG {
  mp4: string;
  titulo: string;
  duracion?: string;
  poster?: string;
  /** URL del MP4 servida por nuestro proxy (Range + sin CORS) */
  streamUrl: string;
}

/* ============================================================
 * ROUTER HASH (helpers compartidos)
 * ============================================================ */

/** true solo en desarrollo (next dev). Next lo inlia en build:
 *  en producción todo lo que dependa de esto desaparece del bundle,
 *  así el panel de descargas del código fuente nunca se expone. */
export const ES_DEV: boolean = process.env.NODE_ENV === "development";

export type Ruta =
  | { vista: "portada" }
  | { vista: "buscar"; q: string; ia?: boolean }
  | { vista: "anime"; slug: string }
  | { vista: "ver"; slug: string; ep: number }
  | { vista: "catalogo"; idioma: "latino" | "sub" }
  | { vista: "peliculas" }
  | { vista: "genero"; nombre: string }
  | { vista: "ultimos" }
  | { vista: "milista" }
  | { vista: "universo"; id: string }
  | { vista: "telegram"; canal?: string }
  | { vista: "descargas" };

/** Cambia la ruta hash de la SPA (ej. navegar("/ver/slug/3")). */
export function navegar(ruta: string): void {
  const destino = ruta.startsWith("#") ? ruta : `#${ruta}`;
  if (window.location.hash === destino) {
    window.dispatchEvent(new HashChangeEvent("hashchange"));
    return;
  }
  window.location.hash = destino;
}

function leerParam(query: string, clave: string): string {
  const params = new URLSearchParams(query);
  return params.get(clave) ?? "";
}

/** Parsea location.hash a una ruta tipada. */
export function parsearHash(hash: string): Ruta {
  const bruto = hash.replace(/^#/, "").replace(/^\//, "");
  const [path, query] = bruto.split("?");
  const partes = path.split("/").filter(Boolean).map((p) => {
    try {
      return decodeURIComponent(p);
    } catch {
      return p;
    }
  });

  if (partes.length === 0) return { vista: "portada" };

  switch (partes[0]) {
    case "buscar":
      return {
        vista: "buscar",
        q: leerParam(query, "q"),
        ia: leerParam(query, "ia") === "1",
      };
    case "anime":
      if (partes.length >= 2) return { vista: "anime", slug: partes[1] };
      return { vista: "portada" };
    case "ver": {
      if (partes.length >= 3) {
        const ep = Number.parseInt(partes[2], 10);
        return { vista: "ver", slug: partes[1], ep: Number.isFinite(ep) ? Math.max(ep, 1) : 1 };
      }
      return { vista: "portada" };
    }
    case "latino":
      return { vista: "catalogo", idioma: "latino" };
    case "sub":
      return { vista: "catalogo", idioma: "sub" };
    case "peliculas":
      return { vista: "peliculas" };
    case "genero":
      if (partes.length >= 2) return { vista: "genero", nombre: partes[1] };
      return { vista: "portada" };
    case "ultimos":
      return { vista: "ultimos" };
    case "milista":
      return { vista: "milista" };
    case "universo":
      if (partes.length >= 2) return { vista: "universo", id: partes[1] };
      return { vista: "portada" };
    case "telegram":
      return { vista: "telegram", canal: partes[1] };
    case "descargas":
      return { vista: "descargas" };
    default:
      return { vista: "portada" };
  }
}

/* ============================================================
 * CLIENTE API
 * ============================================================ */

interface RespuestaAPI<T> {
  ok: boolean;
  data?: T;
  error?: string;
  fuentesOk?: string[];
  fuentesFallidas?: string[];
  ms?: number;
}

async function apiGet<T>(ruta: string): Promise<T> {
  const res = await fetch(ruta, {
    headers: { Accept: "application/json" },
  });
  let json: RespuestaAPI<T>;
  try {
    json = (await res.json()) as RespuestaAPI<T>;
  } catch {
    throw new Error(`Respuesta inválida del servidor (${res.status})`);
  }
  if (!res.ok || !json.ok) {
    throw new Error(json.error ?? `Error HTTP ${res.status}`);
  }
  return json.data as T;
}

/* ============================================================
 * QUERY PROVIDER
 * ============================================================ */

export function QueryProvider({ children }: { children: ReactNode }) {
  const [cliente] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            refetchOnWindowFocus: false,
            retry: 1,
            staleTime: 5 * 60 * 1000,
          },
        },
      })
  );
  return createElement(QueryClientProvider, { client: cliente }, children);
}

/* ============================================================
 * SALUD DE SERVIDORES — reporte fire-and-forget (estilo Seekee)
 * El reproductor informa de cada éxito/fallo para alimentar el
 * ranking de fiabilidad que ordena la lista de servidores.
 * ============================================================ */

/** Reporta si un servidor funcionó (`clave = `${fuente}:${servidor}``).
 *  POST fire-and-forget: nunca bloquea ni rompe la reproducción. */
export function reportarServidor(clave: string, exito: boolean): void {
  try {
    void fetch("/api/v1/salud/reporte", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ clave, exito }),
      keepalive: true,
    }).catch(() => undefined);
  } catch {
    /* silencioso: el reporte nunca debe afectar al reproductor */
  }
}

/* ============================================================
 * FETCHERS (compartidos por hooks y prefetch)
 * ============================================================ */

export function fetchUltimos(): Promise<DatosUltimos> {
  return apiGet<DatosUltimos>("/api/v1/ultimos");
}

export function fetchBuscar(q: string): Promise<DatosBuscar> {
  return fetch(`/api/v1/buscar?q=${encodeURIComponent(q)}`).then(async (res) => {
    const json = (await res.json()) as RespuestaAPI<{ resultados: AnimeCard[] } & Partial<DatosBuscar>>;
    if (!res.ok || !json.ok) {
      throw new Error(json.error ?? `Error HTTP ${res.status}`);
    }
    return {
      resultados: json.data?.resultados ?? [],
      fuentesOk: json.fuentesOk ?? json.data?.fuentesOk ?? [],
      fuentesFallidas: json.fuentesFallidas ?? json.data?.fuentesFallidas ?? [],
      ms: json.ms ?? json.data?.ms ?? 0,
    } satisfies DatosBuscar;
  });
}

/* ============================================================
 * TURBO — búsqueda instantánea desde el índice RAM (< 30 ms).
 * La UI pide turbo PRIMERO (respuesta inmediata) y el híbrido
 * (AniList + scrapers) llega después para enriquecer/fusionar.
 * ============================================================ */

export interface DatosTurboBuscar {
  resultados: AnimeCard[];
  ms: number;
  estrategia: string;
  origen: "turbo";
}

export function fetchTurboBuscar(q: string, limite = 24): Promise<DatosTurboBuscar> {
  return apiGet<DatosTurboBuscar>(`/api/v1/turbo/buscar?q=${encodeURIComponent(q)}&limite=${limite}`);
}

export interface SugerenciaTurbo {
  titulo: string;
  slug: string;
  portada: string;
  idioma: Idioma;
  totalEpisodios: number;
}

export function fetchTurboSugerencias(q: string): Promise<{ sugerencias: SugerenciaTurbo[]; ms: number }> {
  return apiGet<{ sugerencias: SugerenciaTurbo[]; ms: number }>(
    `/api/v1/turbo/sugerencias?q=${encodeURIComponent(q)}`
  );
}

/** Calienta en background los servidores de un episodio (fire-and-forget).
 *  Lo llama la ficha al abrirse y el reproductor (ep ± 1) para que el
 *  botón Reproducir salga del caché RAM al instante. */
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

/* ============================================================
 * MOTOR DE CARRERA v3 · "el primer frame gana" (puerta única)
 * ============================================================ */

/** Respuesta PLANA de /api/v1/carrera/resolver (sin envoltorio data). */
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
  /** v9 · Conteo de candidatos por idioma (toggle honesto del player). */
  idiomas?: { latino: number; sub: number };
  error?: string;
}

/** Fetch directo de la carrera (la respuesta es plana, no {ok,data}).
 *  v9 · idioma: el motor garantiza que un servidor del idioma
 *  preferido gane la carrera aunque un servidor del otro idioma
 *  valide primero (ventana de gracia de 5.5 s). */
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

/** La PUERTA ÚNICA: el ganador de la carrera (o null si aún nadie). */
export function useCarrera(slug: string, ep: number, idioma: "latino" | "sub" = "latino") {
  return useQuery({
    queryKey: ["animax", "carrera", slug, ep, idioma],
    queryFn: () => fetchCarrera(slug, ep, idioma),
    enabled: slug.length > 0 && ep > 0,
    staleTime: 5 * 60_000,
    retry: 1,
    // la carrera es rápida; si falla no bloquea nada (la lista clásica sigue)
  });
}

/** PRECALENTAMIENTO PREDICTIVO: corre la carrera de estos episodios
 *  en background (mientras ves el ep N, ya corren el N±1). */
export function precalentarCarrera(
  slug: string,
  eps: number[],
  idioma: "latino" | "sub" = "latino"
): void {
  try {
    void fetch("/api/v1/carrera/precalentar", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ slug, eps, idioma }),
      keepalive: true,
    }).catch(() => undefined);
  } catch {
    /* silencioso */
  }
}

export function fetchAnime(slug: string): Promise<AnimeDetalle> {
  return apiGet<AnimeDetalle>(`/api/v1/anime/${encodeURIComponent(slug)}`);
}

export function fetchServidores(slug: string, ep: number): Promise<DatosServidores> {
  // TURBO primero: si el episodio está en caché RAM responde en < 5 ms.
  // Si está frío devuelve calentando=true y el híbrido normal (que
  // reutiliza la MISMA resolución en vuelo gracias al dedup de conCache)
  // entrega el resultado completo.
  return apiGet<DatosServidores & { calentando?: boolean; ms?: number }>(
    `/api/v1/turbo/ver?slug=${encodeURIComponent(slug)}&ep=${ep}`
  ).then(async (r) => {
    if (r.servidores.length > 0) return r;
    return apiGet<DatosServidores>(`/api/v1/servidores/${encodeURIComponent(slug)}/${ep}`);
  });
}

export function fetchGeneros(): Promise<DatosGeneros> {
  return apiGet<DatosGeneros>("/api/v1/generos");
}

export function fetchCatalogo(
  idioma?: string,
  genero?: string,
  tipo?: string
): Promise<{ resultados: AnimeCard[] }> {
  const params = new URLSearchParams();
  if (idioma) params.set("idioma", idioma);
  if (genero) params.set("genero", genero);
  if (tipo) params.set("tipo", tipo);
  const qs = params.toString();
  return apiGet<{ resultados: AnimeCard[] }>(`/api/v1/catalogo${qs ? `?${qs}` : ""}`);
}

export function fetchCurados(): Promise<DatosCurados> {
  return apiGet<DatosCurados>("/api/v1/curados");
}

/** Universos completos en español (franquicias con películas y temporadas). */
export function fetchFranquicias(): Promise<DatosFranquicias> {
  return apiGet<DatosFranquicias>("/api/v1/franquicias");
}

/** Búsqueda inteligente (IA): interpreta lenguaje natural y encuentra. */
export function fetchIABuscar(q: string): Promise<DatosIABuscar> {
  return apiGet<DatosIABuscar>(`/api/v1/ia/buscar?q=${encodeURIComponent(q)}`);
}

/** Busca canales de Telegram (lyzem + links t.me directos). */
export function fetchTGBuscar(q: string): Promise<{ canales: SugerenciaCanalTG[] }> {
  return apiGet<{ canales: SugerenciaCanalTG[] }>(`/api/v1/telegram/buscar?q=${encodeURIComponent(q)}`);
}

/** Escanea un canal de Telegram (posts con metadatos). */
export function fetchTGCanal(canal: string, refrescar = false): Promise<DatosCanalTG> {
  return apiGet<DatosCanalTG>(
    `/api/v1/telegram/canal?c=${encodeURIComponent(canal)}${refrescar ? "&refrescar=1" : ""}`
  );
}

/** Canales de Telegram guardados. */
export function fetchTGCanales(): Promise<{ canales: CanalGuardadoTG[] }> {
  return apiGet<{ canales: CanalGuardadoTG[] }>("/api/v1/telegram/canales");
}

/** Resuelve el MP4 fresco de un post (al pulsar reproducir). */
export function fetchTGVideo(canal: string, postId: number): Promise<VideoTG> {
  return apiGet<VideoTG>(`/api/v1/telegram/video?c=${encodeURIComponent(canal)}&id=${postId}`);
}

/* ============================================================
 * HOOKS
 * ============================================================ */

export function useUltimos() {
  return useQuery({
    queryKey: ["animax", "ultimos"],
    queryFn: fetchUltimos,
    staleTime: 120_000,
    // FASE TIEMPO REAL: el feed se reconsulta solo cada 90 s — cuando una
    // fuente publica un episodio nuevo, aparece en la home sin recargar.
    refetchInterval: 90_000,
    refetchIntervalInBackground: true,
    refetchOnWindowFocus: true,
  });
}

export function useBuscar(q: string) {
  const limpio = q.trim();
  return useQuery({
    queryKey: ["animax", "buscar", limpio],
    queryFn: () => fetchBuscar(limpio),
    enabled: limpio.length >= 2,
    staleTime: 300_000,
  });
}

/** TURBO: resultados del índice RAM — llegan en milisegundos. */
export function useTurboBuscar(q: string, limite = 24) {
  const limpio = q.trim();
  return useQuery({
    queryKey: ["animax", "turbo-buscar", limpio, limite],
    queryFn: () => fetchTurboBuscar(limpio, limite),
    enabled: limpio.length >= 2,
    staleTime: 120_000,
  });
}

/** TURBO: sugerencias del dropdown (prefijos RAM). */
export function useTurboSugerencias(q: string) {
  const limpio = q.trim();
  return useQuery({
    queryKey: ["animax", "turbo-sugerencias", limpio],
    queryFn: () => fetchTurboSugerencias(limpio),
    enabled: limpio.length >= 2,
    staleTime: 120_000,
  });
}

/** TURBO: títulos calientes del momento (dropdown con input vacío). */
export interface TendenciaTurbo {
  titulo: string;
  slug: string;
}

export function useTurboTendencias() {
  return useQuery({
    queryKey: ["animax", "turbo-tendencias"],
    queryFn: () =>
      apiGet<{ tendencias: TendenciaTurbo[] }>("/api/v1/turbo/tendencias"),
    staleTime: 5 * 60_000,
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

export function useServidores(slug: string, ep: number) {
  return useQuery({
    queryKey: ["animax", "servidores", slug, ep],
    queryFn: () => fetchServidores(slug, ep),
    enabled: slug.length > 0 && ep > 0,
    staleTime: 300_000,
  });
}

export function useGeneros() {
  return useQuery({
    queryKey: ["animax", "generos"],
    queryFn: fetchGeneros,
    staleTime: 10 * 60_000,
  });
}

export function useCatalogo(idioma?: string, genero?: string, tipo?: string) {
  return useQuery({
    queryKey: ["animax", "catalogo", idioma ?? null, genero ?? null, tipo ?? null],
    queryFn: () => fetchCatalogo(idioma, genero, tipo),
    staleTime: 5 * 60_000,
  });
}

/** Destacados curados ("no te quedas sin anime"), cache 1 h en cliente. */
export function useCurados() {
  return useQuery({
    queryKey: ["animax", "curados"],
    queryFn: fetchCurados,
    staleTime: 60 * 60_000,
  });
}

/** Universos en español, cache 1 h en cliente. */
export function useFranquicias() {
  return useQuery({
    queryKey: ["animax", "franquicias"],
    queryFn: fetchFranquicias,
    staleTime: 60 * 60_000,
    // Si la primera construcción sigue en background, se re-pregunta
    // cada 15 s hasta que lleguen los universos completos.
    refetchInterval: (r) => (r.state.data?.construyendo ? 15_000 : false),
  });
}

/** Búsqueda inteligente con IA. */
export function useIABuscar(q: string) {
  const limpio = q.trim();
  return useQuery({
    queryKey: ["animax", "ia-buscar", limpio],
    queryFn: () => fetchIABuscar(limpio),
    enabled: limpio.length >= 2,
    staleTime: 10 * 60_000,
  });
}

/** Canales de Telegram encontrados por búsqueda. */
export function useTGBuscar(q: string) {
  const limpio = q.trim();
  return useQuery({
    queryKey: ["animax", "tg-buscar", limpio],
    queryFn: () => fetchTGBuscar(limpio),
    enabled: limpio.length >= 2,
    staleTime: 10 * 60_000,
  });
}

/** Posts de un canal de Telegram. */
export function useTGCanal(canal: string | undefined, refrescar = false) {
  return useQuery({
    queryKey: ["animax", "tg-canal", canal ?? "", refrescar],
    queryFn: () => fetchTGCanal(canal as string, refrescar),
    enabled: !!canal && canal.length > 0,
    staleTime: 10 * 60_000,
  });
}

/** Canales de Telegram guardados por el usuario. */
export function useTGCanales() {
  return useQuery({
    queryKey: ["animax", "tg-canales"],
    queryFn: fetchTGCanales,
    staleTime: 60_000,
  });
}

/** Precarga en background los servidores del episodio (caché de 5 min en cliente). */
export function usePrefetchServidores() {
  const qc = useQueryClient();
  return (slug: string, ep: number) => {
    void qc.prefetchQuery({
      queryKey: ["animax", "servidores", slug, ep],
      queryFn: () => fetchServidores(slug, ep),
      staleTime: 300_000,
    });
  };
}

/* ============================================================
 * UTILIDADES DE IDIOMA
 * ============================================================ */

export function etiquetaIdioma(idioma: string): string {
  const normalizado = idioma.toLowerCase();
  if (normalizado.includes("lat")) return "LATINO";
  if (normalizado.includes("dual")) return "DUAL";
  if (normalizado.includes("sub")) return "SUB";
  return idioma.toUpperCase();
}

export function esIdiomaLatino(idioma: string): boolean {
  const n = idioma.toLowerCase();
  return n.includes("lat") || n.includes("dual");
}

export function esIdiomaSub(idioma: string): boolean {
  const n = idioma.toLowerCase();
  return n.includes("sub") || n.includes("dual");
}
