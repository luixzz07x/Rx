"use client";

import type { ReactNode } from "react";
import { AlertTriangle, Inbox, LifeBuoy, Loader2, RotateCw, Satellite, SkipForward } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

/** Clases compartidas para scrollbars finos y oscuros. */
export const CLASE_SCROLL =
  "[scrollbar-width:thin] [scrollbar-color:var(--color-zinc-700)_transparent] " +
  "[&::-webkit-scrollbar]:w-2 [&::-webkit-scrollbar]:h-2 " +
  "[&::-webkit-scrollbar-track]:bg-transparent " +
  "[&::-webkit-scrollbar-thumb]:bg-zinc-700 [&::-webkit-scrollbar-thumb]:rounded-full " +
  "[&::-webkit-scrollbar-thumb:hover]:bg-zinc-600";

/* ============================================================
 * SKELETONS
 * ============================================================ */

export function SkeletonTarjeta() {
  return (
    <div className="w-full overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900">
      <div className="aspect-[2/3] w-full animate-pulse bg-gradient-to-br from-zinc-800 to-zinc-900" />
      <div className="space-y-2 p-2.5">
        <div className="h-3.5 w-4/5 animate-pulse rounded bg-zinc-800" />
        <div className="h-2.5 w-1/2 animate-pulse rounded bg-zinc-800" />
      </div>
    </div>
  );
}

export function SkeletonGrid({ n = 12 }: { n?: number }) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
      {Array.from({ length: n }, (_, i) => (
        <SkeletonTarjeta key={i} />
      ))}
    </div>
  );
}

export function SkeletonCarrusel({ n = 6 }: { n?: number }) {
  return (
    <div className="flex gap-3 overflow-hidden">
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className="w-[46%] shrink-0 sm:w-[30%] md:w-[23%] lg:w-[15.5%]">
          <SkeletonTarjeta />
        </div>
      ))}
    </div>
  );
}

export function SkeletonHero() {
  return (
    <div className="relative min-h-[420px] w-full animate-pulse overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900 md:min-h-[480px]" />
  );
}

export function SkeletonDetalle() {
  return (
    <div className="grid gap-6 md:grid-cols-[240px_1fr] lg:grid-cols-[300px_1fr]">
      <div className="aspect-[2/3] w-full max-w-[300px] animate-pulse rounded-2xl border border-zinc-800 bg-zinc-800/60" />
      <div className="space-y-4">
        <div className="h-8 w-2/3 animate-pulse rounded bg-zinc-800" />
        <div className="h-4 w-1/3 animate-pulse rounded bg-zinc-800" />
        <div className="h-4 w-1/2 animate-pulse rounded bg-zinc-800" />
        <div className="space-y-2 pt-4">
          {Array.from({ length: 5 }, (_, i) => (
            <div key={i} className="h-3.5 w-full animate-pulse rounded bg-zinc-800" />
          ))}
        </div>
        <div className="grid grid-cols-8 gap-2 pt-6 sm:grid-cols-10 md:grid-cols-12">
          {Array.from({ length: 24 }, (_, i) => (
            <div key={i} className="h-10 animate-pulse rounded-md bg-zinc-800" />
          ))}
        </div>
      </div>
    </div>
  );
}

/* ============================================================
 * PANTALLA DE CONEXIÓN — el motor trabaja, el usuario solo espera
 * ============================================================ */

/** Pantalla de carga mientras la API resuelve el episodio en todas
 *  las fuentes a la vez (invisible para el usuario). Ocupa el hueco
 *  del reproductor. */
export function ResolviendoServidores() {
  return (
    <div
      role="status"
      aria-live="polite"
      className="mx-auto flex aspect-video w-full max-w-6xl flex-col items-center justify-center gap-4 rounded-xl border border-zinc-800 bg-zinc-900/60 px-6 text-center"
    >
      <div className="relative flex h-14 w-14 items-center justify-center">
        <span className="absolute inset-0 animate-ping rounded-full bg-red-600/20" aria-hidden="true" />
        <span className="flex h-11 w-11 items-center justify-center rounded-full border border-zinc-700 bg-zinc-900 shadow-lg">
          <Satellite className="h-5 w-5 text-red-400" aria-hidden="true" />
        </span>
      </div>
      <div className="space-y-1.5">
        <p className="flex items-center gap-2 text-base font-bold text-zinc-100">
          <Loader2 className="h-4 w-4 animate-spin text-red-500" aria-hidden="true" />
          Buscando tu episodio…
        </p>
        <p className="text-xs text-zinc-500">revisando todas las fuentes conectadas</p>
      </div>
      {/* Barras sutiles tipo skeleton bajo el mensaje */}
      <div className="flex w-full max-w-sm flex-col gap-1.5" aria-hidden="true">
        <div className="h-1.5 w-full animate-pulse rounded-full bg-zinc-800" />
        <div className="h-1.5 w-2/3 animate-pulse rounded-full bg-zinc-800/70" />
        <div className="h-1.5 w-1/3 animate-pulse rounded-full bg-zinc-800/50" />
      </div>
    </div>
  );
}

/* ============================================================
 * OVERLAY DE CONEXIÓN — "Conectando…"
 * Se muestra sobre el player desde que cambia la conexión activa
 * (o al montar) hasta el primer evento "video:playing". El motor
 * interno (qué opción ganó, cuántas hay, nombres) es INVISIBLE:
 * el usuario solo ve que su episodio está llegando.
 * ============================================================ */

export function OverlayConectando({
  visible,
  lento,
}: {
  visible: boolean;
  /** true cuando pasan 6 s sin reproducirse: mensaje de tranquilidad. */
  lento: boolean;
}) {
  return (
    <div
      role={visible ? "status" : undefined}
      aria-live="polite"
      aria-hidden={visible ? undefined : true}
      className={`absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-black/70 p-6 text-center backdrop-blur-[2px] transition-opacity duration-300 ${
        visible ? "opacity-100" : "pointer-events-none opacity-0"
      }`}
    >
      <p className="flex items-center gap-2 text-sm font-bold text-zinc-50 sm:text-base">
        <Loader2 className="h-4 w-4 animate-spin text-red-500" aria-hidden="true" />
        Conectando…
      </p>
      {/* Barra sutil: la conexión está en camino */}
      <div
        className="h-1 w-48 max-w-full animate-pulse rounded-full bg-red-600/60"
        aria-hidden="true"
      />
      <p
        className={`max-w-xs text-[11px] leading-relaxed text-zinc-500 transition-opacity duration-300 ${
          lento && visible ? "opacity-100" : "opacity-0"
        }`}
      >
        si esta conexión no responde, cambio a otra automáticamente
      </p>
    </div>
  );
}

/* ============================================================
 * RESCATE — bloque bajo el player cuando TODO falló
 * ============================================================ */

export function RescateEpisodio({
  onReintentar,
  onOtroEpisodio,
  numeroOtroEpisodio,
  enlaceExterno,
  nombreExterno,
}: {
  onReintentar: () => void;
  onOtroEpisodio?: () => void;
  /** Episodio alternativo al que saltar (para el label). */
  numeroOtroEpisodio?: number;
  enlaceExterno?: string;
  nombreExterno?: string;
}) {
  return (
    <Card role="alert" className="border-red-900/60 bg-red-950/20">
      <CardContent className="flex flex-col gap-4 p-4 sm:p-6">
        <div className="flex items-start gap-3">
          <LifeBuoy className="mt-0.5 h-6 w-6 shrink-0 text-red-400" aria-hidden="true" />
          <div className="space-y-1">
            <p className="font-semibold text-zinc-100">
              No pudimos conectar este episodio
            </p>
            <p className="text-sm leading-relaxed text-zinc-400">
              No te vayas: reintenta en unos segundos — las conexiones se recuperan solas.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button
            onClick={onReintentar}
            className="h-11 bg-red-600 px-5 font-semibold text-white hover:bg-red-500"
          >
            <RotateCw className="h-4 w-4" aria-hidden="true" />
            Reintentar
          </Button>
          {onOtroEpisodio && typeof numeroOtroEpisodio === "number" && (
            <Button
              onClick={onOtroEpisodio}
              variant="outline"
              className="h-11 border-zinc-700 bg-zinc-900 px-5 text-zinc-100 hover:border-red-600 hover:bg-red-950 hover:text-red-400"
            >
              <SkipForward className="h-4 w-4" aria-hidden="true" />
              Probar episodio {numeroOtroEpisodio}
            </Button>
          )}
          {enlaceExterno && nombreExterno && (
            <a
              href={enlaceExterno}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-11 items-center gap-2 rounded-lg border border-zinc-700 bg-zinc-900 px-5 text-sm font-medium text-zinc-300 transition-colors hover:border-red-700 hover:text-red-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-red-500"
            >
              Ver en {nombreExterno}
            </a>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

/* ============================================================
 * ERROR
 * ============================================================ */

export function ErrorEstado({
  mensaje,
  onReintentar,
  compacto = false,
}: {
  mensaje: string;
  onReintentar?: () => void;
  compacto?: boolean;
}) {
  return (
    <Card
      role="alert"
      className={
        compacto
          ? "border-zinc-800 bg-zinc-900"
          : "border-zinc-800 bg-zinc-900/70"
      }
    >
      <CardContent className="flex flex-col items-center gap-4 p-6 text-center sm:p-8">
        <AlertTriangle className="h-10 w-10 text-red-500" aria-hidden="true" />
        <div className="space-y-1">
          <p className="font-semibold text-zinc-100">Algo salió mal</p>
          <p className="max-w-md text-sm text-zinc-400">{mensaje}</p>
        </div>
        {onReintentar && (
          <Button
            onClick={onReintentar}
            variant="outline"
            className="h-11 border-zinc-700 bg-zinc-900 text-zinc-100 hover:border-red-600 hover:bg-red-950 hover:text-red-400"
          >
            <RotateCw className="h-4 w-4" aria-hidden="true" />
            Reintentar
          </Button>
        )}
      </CardContent>
    </Card>
  );
}

/* ============================================================
 * VACÍO
 * ============================================================ */

export function VacioEstado({
  titulo,
  mensaje,
  accion,
}: {
  titulo: string;
  mensaje: string;
  accion?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-4 rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/40 px-6 py-16 text-center">
      <Inbox className="h-10 w-10 text-zinc-600" aria-hidden="true" />
      <div className="space-y-1">
        <p className="text-lg font-semibold text-zinc-200">{titulo}</p>
        <p className="max-w-md text-sm text-zinc-500">{mensaje}</p>
      </div>
      {accion}
    </div>
  );
}
