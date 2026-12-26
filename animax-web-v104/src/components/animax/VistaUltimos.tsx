"use client";

import { useEffect, useRef, useState } from "react";
import { Plus } from "lucide-react";
import { useUltimos } from "./api";
import { TarjetaEpisodio } from "./TarjetaAnime";
import { ErrorEstado, SkeletonGrid, VacioEstado } from "./Estados";

/* ============================================================
 * VISTA ÚLTIMOS — lista completa con scroll infinito client-side
 * (muestra 12 y carga 12 más con IntersectionObserver)
 * ============================================================ */

const PASO = 12;

export function VistaUltimos() {
  const ultimos = useUltimos();
  const [visibles, setVisibles] = useState(PASO);
  const sentinelRef = useRef<HTMLDivElement>(null);

  const episodios = ultimos.data?.episodios ?? [];
  const hayMas = visibles < episodios.length;

  // Auto-carga con IntersectionObserver
  useEffect(() => {
    const nodo = sentinelRef.current;
    if (!nodo || !hayMas) return;
    const observer = new IntersectionObserver(
      (entradas) => {
        if (entradas.some((e) => e.isIntersecting)) {
          setVisibles((v) => Math.min(v + PASO, episodios.length));
        }
      },
      { rootMargin: "400px 0px" }
    );
    observer.observe(nodo);
    return () => observer.disconnect();
  }, [hayMas, episodios.length]);

  if (ultimos.isLoading) {
    return (
      <div className="space-y-6">
        <div className="h-8 w-56 animate-pulse rounded bg-zinc-800" />
        <SkeletonGrid n={12} />
      </div>
    );
  }

  if (ultimos.isError) {
    return (
      <ErrorEstado
        mensaje={
          ultimos.error instanceof Error ? ultimos.error.message : "Error desconocido"
        }
        onReintentar={() => void ultimos.refetch()}
      />
    );
  }

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <div className="flex items-center gap-2">
          <h1 className="text-2xl font-black tracking-tight text-zinc-100 sm:text-3xl">
            Últimos episodios
          </h1>
          {/* FASE TIEMPO REAL: se auto-refresca cada 90 s */}
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-emerald-300">
            <span className="relative flex h-2 w-2">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400" />
            </span>
            En vivo
          </span>
        </div>
        <p className="text-sm text-zinc-500">
          {episodios.length > 0
            ? `Mostrando ${Math.min(visibles, episodios.length)} de ${episodios.length} episodios · se actualiza solo`
            : "Se actualiza solo cada 90 segundos"}
        </p>
      </div>

      {episodios.length === 0 ? (
        <VacioEstado
          titulo="Nada por aquí todavía"
          mensaje="Cuando las fuentes publiquen nuevos episodios aparecerán aquí automáticamente."
        />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
            {episodios.slice(0, visibles).map((ep) => (
              <TarjetaEpisodio key={`${ep.slug}-${ep.numero}-${ep.fuente}`} ep={ep} />
            ))}
          </div>

          {hayMas ? (
            <div className="flex flex-col items-center gap-3 py-4">
              <div
                ref={sentinelRef}
                aria-hidden="true"
                className="h-1 w-full"
              />
              <button
                type="button"
                onClick={() => setVisibles((v) => Math.min(v + PASO, episodios.length))}
                className="inline-flex h-11 items-center gap-2 rounded-lg border border-zinc-700 bg-zinc-900 px-6 text-sm font-medium text-zinc-200 transition-colors hover:border-red-700 hover:text-red-400"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                Cargar {Math.min(PASO, episodios.length - visibles)} más
              </button>
              <p className="sr-only" role="status">
                Cargando más episodios automáticamente…
              </p>
            </div>
          ) : (
            <p className="py-4 text-center text-xs text-zinc-600">
              Has llegado al final — {episodios.length} episodios en total.
            </p>
          )}
        </>
      )}
    </div>
  );
}
