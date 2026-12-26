"use client";

import { useSyncExternalStore } from "react";

/* ============================================================
 * ALMACÉN DE USUARIO (localStorage) — sin login:
 *  - Favoritos ("Mi lista")
 *  - Continuar viendo (posición del video por anime)
 *  - Episodios vistos (badges)
 *  - Servidor preferido por anime
 *  - Historial de búsquedas
 * Sincronización entre componentes vía evento custom + storage.
 * ============================================================ */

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

export interface EstadoUsuario {
  /** key: slug del anime */
  favoritos: Record<string, EntradaFavorito>;
  /** key: slug del anime → último episodio con posición guardada */
  progreso: Record<string, ProgresoVideo>;
  /** key: `${slug}|${ep}` → timestamp de cuándo se vio completo */
  vistos: Record<string, number>;
  /** key: slug del anime → clave de servidor "fuente|servidor" */
  servidorPreferido: Record<string, string>;
  /** Idioma de reproducción elegido por anime (v9). */
  idiomaPorAnime: Record<string, "latino" | "sub">;
  /** búsquedas recientes (máx 8, la más reciente primero) */
  busquedas: string[];
  /** Preferencia global de idioma (idea 33):
   *  "ambos" (default) · "priorizar_latino" (latino/dual primero)
   *  · "solo_latino" (se oculta lo que no esté doblado) */
  idiomaPreferido: IdiomaPreferido;
}

export type IdiomaPreferido = "ambos" | "priorizar_latino" | "solo_latino";

const CLAVE = "animax:usuario:v1";
const EVENTO = "animax:usuario";

const ESTADO_INICIAL: EstadoUsuario = {
  idiomaPorAnime: {},
  favoritos: {},
  progreso: {},
  vistos: {},
  servidorPreferido: {},
  busquedas: [],
  idiomaPreferido: "ambos",
};

/** Cache del snapshot: useSyncExternalStore exige que getSnapshot devuelva
 *  la MISMA referencia mientras el contenido no cambie (si devolviera un
 *  objeto nuevo en cada llamada, React entraría en un bucle infinito). */
let cacheSnapshot: { crudo: string; estado: EstadoUsuario } | null = null;

function esEstadoValido(v: unknown): v is EstadoUsuario {
  if (!v || typeof v !== "object") return false;
  const e = v as Partial<EstadoUsuario>;
  return (
    typeof e.favoritos === "object" && e.favoritos !== null &&
    typeof e.progreso === "object" && e.progreso !== null &&
    typeof e.vistos === "object" && e.vistos !== null &&
    typeof e.servidorPreferido === "object" && e.servidorPreferido !== null &&
    Array.isArray(e.busquedas)
  );
}

function parsear(crudo: string): EstadoUsuario | null {
  try {
    const parsed = JSON.parse(crudo) as unknown;
    if (!esEstadoValido(parsed)) return null;
    return {
      favoritos: parsed.favoritos ?? {},
      progreso: parsed.progreso ?? {},
      vistos: parsed.vistos ?? {},
      servidorPreferido: parsed.servidorPreferido ?? {},
      busquedas: parsed.busquedas ?? [],
      idiomaPreferido: parsed.idiomaPreferido ?? "ambos",
      idiomaPorAnime: parsed.idiomaPorAnime ?? {},
    };
  } catch {
    return null;
  }
}

function leer(): EstadoUsuario {
  if (typeof window === "undefined") return ESTADO_INICIAL;
  const crudo = window.localStorage.getItem(CLAVE);
  if (!crudo) return ESTADO_INICIAL;
  // Misma cadena en disco → mismo objeto (identidad estable)
  if (cacheSnapshot && cacheSnapshot.crudo === crudo) return cacheSnapshot.estado;
  const estado = parsear(crudo);
  if (!estado) return ESTADO_INICIAL;
  cacheSnapshot = { crudo, estado };
  return estado;
}

function escribir(estado: EstadoUsuario): void {
  if (typeof window === "undefined") return;
  const crudo = JSON.stringify(estado);
  try {
    window.localStorage.setItem(CLAVE, crudo);
  } catch {
    /* almacenamiento lleno o bloqueado: se ignora */
  }
  // Mantén el cache de snapshot sincronizado (identidad estable)
  cacheSnapshot = { crudo, estado };
  window.dispatchEvent(new CustomEvent(EVENTO));
}

function mutar(fn: (estado: EstadoUsuario) => EstadoUsuario): void {
  escribir(fn(leer()));
}

/* ── Suscripción (useSyncExternalStore) ── */

function suscribir(callback: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  window.addEventListener(EVENTO, callback);
  window.addEventListener("storage", callback);
  return () => {
    window.removeEventListener(EVENTO, callback);
    window.removeEventListener("storage", callback);
  };
}

/** Snapshot del almacén, reactivo a cambios. */
export function useUsuario(): EstadoUsuario {
  return useSyncExternalStore(suscribir, leer, () => ESTADO_INICIAL);
}

/* ── Favoritos ── */

export function favoritoEsta(slug: string): boolean {
  return Boolean(leer().favoritos[slug]);
}

export function alternarFavorito(entrada: {
  slug: string;
  titulo: string;
  portada: string;
  idioma: string;
  totalEpisodios?: number;
  tipo?: string;
}): boolean {
  let agregadoAhora = false;
  mutar((e) => {
    const favoritos = { ...e.favoritos };
    if (favoritos[entrada.slug]) {
      delete favoritos[entrada.slug];
    } else {
      favoritos[entrada.slug] = { ...entrada, agregado: Date.now() };
      agregadoAhora = true;
    }
    return { ...e, favoritos };
  });
  return agregadoAhora;
}

export function quitarFavorito(slug: string): void {
  mutar((e) => {
    const favoritos = { ...e.favoritos };
    delete favoritos[slug];
    return { ...e, favoritos };
  });
}

/* ── Continuar viendo (progreso) ── */

export function guardarProgreso(info: {
  slug: string;
  ep: number;
  posicion: number;
  duracion: number;
  titulo: string;
  portada: string;
  idioma: string;
}): void {
  mutar((e) => ({
    ...e,
    progreso: {
      ...e.progreso,
      [info.slug]: { ...info, actualizado: Date.now() },
    },
  }));
}

export function leerProgreso(slug: string): ProgresoVideo | null {
  return leer().progreso[slug] ?? null;
}

export function quitarProgreso(slug: string): void {
  mutar((e) => {
    const progreso = { ...e.progreso };
    delete progreso[slug];
    return { ...e, progreso };
  });
}

/** Lista "Continuar viendo": más recientes primero. */
export function listaContinuar(estado: EstadoUsuario): ProgresoVideo[] {
  return Object.values(estado.progreso).sort((a, b) => b.actualizado - a.actualizado);
}

/* ── Episodios vistos ── */

const claveVisto = (slug: string, ep: number) => `${slug}|${ep}`;

export function marcarVisto(slug: string, ep: number): void {
  mutar((e) => {
    if (e.vistos[claveVisto(slug, ep)]) return e;
    return { ...e, vistos: { ...e.vistos, [claveVisto(slug, ep)]: Date.now() } };
  });
}

export function episodioVisto(estado: EstadoUsuario, slug: string, ep: number): boolean {
  return Boolean(estado.vistos[claveVisto(slug, ep)]);
}

export function contarVistos(estado: EstadoUsuario, slug: string): number {
  const prefijo = `${slug}|`;
  return Object.keys(estado.vistos).filter((k) => k.startsWith(prefijo)).length;
}

export function borrarVistos(slug: string): void {
  mutar((e) => {
    const prefijo = `${slug}|`;
    const vistos: Record<string, number> = {};
    for (const [k, v] of Object.entries(e.vistos)) {
      if (!k.startsWith(prefijo)) vistos[k] = v;
    }
    return { ...e, vistos };
  });
}

/* ── Servidor preferido ── */

export function guardarServidorPreferido(slug: string, clave: string): void {
  mutar((e) => ({
    ...e,
    servidorPreferido: { ...e.servidorPreferido, [slug]: clave },
  }));
}

export function leerServidorPreferido(slug: string): string | null {
  return leer().servidorPreferido[slug] ?? null;
}

/* ── Idioma de reproducción por anime (v9 · garantía doblaje) ──
 * Recuerda con qué idioma (latino/sub) ve cada anime la usuaria;
 * el motor de carrera lo usa como idioma preferido de LA CARRERA. */

export function guardarIdiomaAnime(slug: string, idioma: "latino" | "sub"): void {
  mutar((e) => ({ ...e, idiomaPorAnime: { ...e.idiomaPorAnime, [slug]: idioma } }));
}

export function leerIdiomaAnime(slug: string): "latino" | "sub" | null {
  return leer().idiomaPorAnime[slug] ?? null;
}

/* ── Historial de búsquedas ── */

export function guardarBusqueda(q: string): void {
  const limpio = q.trim();
  if (limpio.length < 2) return;
  mutar((e) => {
    const previas = e.busquedas.filter((b) => b.toLowerCase() !== limpio.toLowerCase());
    return { ...e, busquedas: [limpio, ...previas].slice(0, 8) };
  });
}

export function borrarBusquedas(): void {
  mutar((e) => ({ ...e, busquedas: [] }));
}

/* ── Preferencia global de idioma (idea 33) ── */

export function guardarIdiomaPreferido(p: IdiomaPreferido): void {
  mutar((e) => ({ ...e, idiomaPreferido: p }));
}

export function leerIdiomaPreferido(): IdiomaPreferido {
  return leer().idiomaPreferido ?? "ambos";
}

/** Aplica la preferencia a una lista de tarjetas/episodios con idioma:
 *  · "solo_latino"       → filtra (deja latino y dual)
 *  · "priorizar_latino"  → reordena (latino/dual primero, sin ocultar)
 *  · "ambos"             → la lista intacta */
export function aplicarPreferenciaIdioma<
  T extends { idioma?: string }
>(items: T[], pref: IdiomaPreferido): T[] {
  if (pref === "solo_latino") {
    const filtrados = items.filter(
      (i) => i.idioma === "latino" || i.idioma === "dual"
    );
    if (filtrados.length > 0) return filtrados;
    // Si TODO es sub, no se rompe la fila (mejor ver algo que nada)
    return items;
  }
  if (pref === "priorizar_latino") {
    const p = (i: T) => (i.idioma === "latino" || i.idioma === "dual" ? 0 : 1);
    return [...items].sort((a, b) => p(a) - p(b));
  }
  return items;
}
