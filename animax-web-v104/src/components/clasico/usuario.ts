"use client";

/* ============================================================
 * ANIMAX ULTRA · ALMACÉN DE USUARIO (localStorage, sin login)
 *  - Favoritos ("Mi lista")
 *  - Continuar viendo (posición por anime+episodio)
 *  - Episodios vistos (sellos VISTO)
 *  - Servidor preferido por anime
 *  - Búsquedas recientes
 *  - Preferencias: idioma, modo de búfer del Reproductor
 * Sincronización entre componentes: evento custom + storage.
 * ============================================================ */

import { useSyncExternalStore } from "react";

export interface EntradaFavorito {
  slug: string;
  titulo: string;
  portada: string;
  idioma: string;
  totalEpisodios?: number;
  tipo?: string;
  agregado: number;
}

export interface ProgresoVideo {
  slug: string;
  ep: number;
  posicion: number;
  duracion: number;
  titulo: string;
  portada: string;
  idioma: string;
  actualizado: number;
}

/** Modo de precarga del ANIMAX REPRODUCTOR:
 *  · "auto"        — el reproductor detecta la conexión (2g/3g → turbulencia)
 *  · "turbulencia" — BÚFER ADELANTADO agresivo: 45-90 s por delante
 *                    (técnica del "buffing" para wifi malo)
 *  · "normal"      — búfer estándar (30-45 s), menos datos */
export type ModoBuffer = "auto" | "turbulencia" | "normal";

export interface EstadoUsuario {
  favoritos: Record<string, EntradaFavorito>;
  progreso: Record<string, ProgresoVideo>;
  vistos: Record<string, number>;
  servidorPreferido: Record<string, string>;
  /** Idioma elegido por anime ("latino" | "sub") — el servidor
   *  UltraSearch que el usuario quiere para ese anime. */
  idiomaPorAnime: Record<string, "latino" | "sub">;
  busquedas: string[];
  idiomaPreferido: "ambos" | "priorizar_latino" | "solo_latino";
  modoBuffer: ModoBuffer;
}

const CLAVE = "animax:ultra:usuario:v2";
const EVENTO = "animax:ultra:usuario";

const ESTADO_INICIAL: EstadoUsuario = {
  favoritos: {},
  progreso: {},
  vistos: {},
  servidorPreferido: {},
  idiomaPorAnime: {},
  busquedas: [],
  idiomaPreferido: "ambos",
  modoBuffer: "auto",
};

let cacheSnapshot: { crudo: string; estado: EstadoUsuario } | null = null;

function parsear(crudo: string): EstadoUsuario | null {
  try {
    const p = JSON.parse(crudo) as Partial<EstadoUsuario>;
    if (!p || typeof p !== "object") return null;
    return {
      favoritos: p.favoritos ?? {},
      progreso: p.progreso ?? {},
      vistos: p.vistos ?? {},
      servidorPreferido: p.servidorPreferido ?? {},
      idiomaPorAnime: p.idiomaPorAnime ?? {},
      busquedas: Array.isArray(p.busquedas) ? p.busquedas : [],
      idiomaPreferido: p.idiomaPreferido ?? "ambos",
      modoBuffer: p.modoBuffer ?? "auto",
    };
  } catch {
    return null;
  }
}

function leer(): EstadoUsuario {
  if (typeof window === "undefined") return ESTADO_INICIAL;
  const crudo = window.localStorage.getItem(CLAVE);
  if (!crudo) return ESTADO_INICIAL;
  if (cacheSnapshot && cacheSnapshot.crudo === crudo) return cacheSnapshot.estado;
  const estado = parsear(crudo);
  if (!estado) return ESTADO_INICIAL;
  cacheSnapshot = { crudo, estado };
  return estado;
}

function escribir(estado: EstadoUsuario): void {
  if (typeof window === "undefined") return;
  const crudo = JSON.stringify(estado);
  cacheSnapshot = { crudo, estado };
  try {
    window.localStorage.setItem(CLAVE, crudo);
  } catch {
    /* almacenamiento lleno o bloqueado */
  }
  window.dispatchEvent(new CustomEvent(EVENTO));
  try {
    window.dispatchEvent(new StorageEvent("storage", { key: CLAVE, newValue: crudo }));
  } catch {
    /* StorageEvent constructor puede no existir en viejos */
  }
}

function suscribir(callback: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  window.addEventListener(EVENTO, callback);
  window.addEventListener("storage", callback);
  return () => {
    window.removeEventListener(EVENTO, callback);
    window.removeEventListener("storage", callback);
  };
}

export function useUsuario(): EstadoUsuario {
  return useSyncExternalStore(suscribir, leer, () => ESTADO_INICIAL);
}

/* ── ACCIONES ─────────────────────────────────────────── */

export function alternarFavorito(entrada: EntradaFavorito): boolean {
  const e = { ...leer() };
  if (e.favoritos[entrada.slug]) {
    delete e.favoritos[entrada.slug];
    escribir(e);
    return false;
  }
  e.favoritos[entrada.slug] = entrada;
  escribir(e);
  return true;
}

export function esFavorito(slug: string): boolean {
  return Boolean(leer().favoritos[slug]);
}

export function guardarProgreso(p: Omit<ProgresoVideo, "actualizado">): void {
  const e = { ...leer() };
  const previo = e.progreso[p.slug];
  // Evita escrituras a trompón: guarda como máximo cada 5 s
  if (previo && previo.ep === p.ep && Date.now() - previo.actualizado < 5000) {
    if (Math.abs(previo.posicion - p.posicion) < 4) return;
  }
  e.progreso[p.slug] = { ...p, actualizado: Date.now() };
  escribir(e);
}

export function leerProgreso(slug: string): ProgresoVideo | null {
  return leer().progreso[slug] ?? null;
}

export function borrarProgreso(slug: string): void {
  const e = { ...leer() };
  delete e.progreso[slug];
  escribir(e);
}

export function marcarVisto(slug: string, ep: number): void {
  const e = { ...leer() };
  e.vistos[`${slug}|${ep}`] = Date.now();
  escribir(e);
}

export function episodioVisto(estado: EstadoUsuario, slug: string, ep: number): boolean {
  return Boolean(estado.vistos[`${slug}|${ep}`]);
}

export function contarVistos(estado: EstadoUsuario, slug: string): number {
  const prefijo = `${slug}|`;
  return Object.keys(estado.vistos).filter((k) => k.startsWith(prefijo)).length;
}

export function guardarServidorPreferido(slug: string, clave: string): void {
  const e = { ...leer() };
  e.servidorPreferido[slug] = clave;
  escribir(e);
}

export function leerServidorPreferido(slug: string): string | null {
  return leer().servidorPreferido[slug] ?? null;
}

/* ── IDIOMA POR ANIME (Servidor UltraSearch Latino/Sub) ── */

export function guardarIdiomaAnime(slug: string, idioma: "latino" | "sub"): void {
  const e = { ...leer() };
  e.idiomaPorAnime[slug] = idioma;
  escribir(e);
}

export function leerIdiomaAnime(slug: string): "latino" | "sub" | null {
  return leer().idiomaPorAnime[slug] ?? null;
}

export function registrarBusqueda(q: string): void {
  const limpio = q.trim();
  if (limpio.length < 2) return;
  const e = { ...leer() };
  e.busquedas = [limpio, ...e.busquedas.filter((b) => b.toLowerCase() !== limpio.toLowerCase())].slice(0, 8);
  escribir(e);
}

export function borrarBusquedas(): void {
  const e = { ...leer() };
  e.busquedas = [];
  escribir(e);
}

export function cambiarIdiomaPreferido(idioma: EstadoUsuario["idiomaPreferido"]): void {
  const e = { ...leer() };
  e.idiomaPreferido = idioma;
  escribir(e);
}

export function cambiarModoBuffer(modo: ModoBuffer): void {
  const e = { ...leer() };
  e.modoBuffer = modo;
  escribir(e);
}

export function borrarTodo(): void {
  escribir(ESTADO_INICIAL);
}

/* ── FILTRO DE EPISODIOS POR PREFERENCIA DE IDIOMA ────── */

export interface EpisodioConIdioma {
  numero: number;
  idioma?: "latino" | "sub" | "dual" | string;
  [k: string]: unknown;
}

/** Aplica la preferencia de idioma a la lista de episodios.
 *  v2 · GUARDA «lista vacía»: si el filtro solo_latino deja la lista
 *  VACÍA (ningún episodio declara idioma — fichas rellenadas 1..total
 *  sin badge, fuentes sin idioma…), se devuelve la lista COMPLETA sin
 *  filtrar: la preferencia JAMÁS le quita episodios al usuario. */
export function aplicarPreferenciaIdioma<T extends EpisodioConIdioma>(eps: T[]): T[] {
  const pref = leer().idiomaPreferido;
  if (pref === "solo_latino") {
    const filtrados = eps.filter((e) => e.idioma === "latino" || e.idioma === "dual");
    return filtrados.length > 0 ? filtrados : eps;
  }
  return eps;
}

/* ── Helpers de conveniencia (UI) ── */

export function enFavoritos(slug: string): boolean {
  return esFavorito(slug);
}

export function agregarFavorito(entrada: EntradaFavorito): void {
  if (!esFavorito(entrada.slug)) alternarFavorito(entrada);
}

export function quitarFavorito(slug: string): void {
  if (esFavorito(slug)) {
    const e = { ...leer() };
    delete e.favoritos[slug];
    escribir(e);
  }
}

export function estaVisto(clave: string): boolean {
  // clave = "slug#ep"
  const [slug, epStr] = clave.split("#");
  const ep = parseInt(epStr, 10);
  if (!slug || !Number.isFinite(ep)) return false;
  return episodioVisto(leer(), slug, ep);
}
