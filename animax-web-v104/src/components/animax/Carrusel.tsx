"use client";

import { useRef, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { CLASE_SCROLL } from "./Estados";

/* ============================================================
 * CARRUSEL HORIZONTAL con botones ‹ ›
 * ============================================================ */

export function Carrusel({
  titulo,
  children,
  verMas,
  etiquetaVerMas = "Ver todo",
}: {
  titulo: string;
  children: ReactNode;
  verMas?: () => void;
  etiquetaVerMas?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);

  const desplazar = (dir: 1 | -1) => {
    const cont = ref.current;
    if (!cont) return;
    cont.scrollBy({
      left: dir * Math.max(320, cont.clientWidth * 0.85),
      behavior: "smooth",
    });
  };

  return (
    <section aria-label={titulo} className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-bold tracking-tight text-zinc-100 sm:text-xl">{titulo}</h2>
        <div className="flex items-center gap-2">
          {verMas && (
            <button
              type="button"
              onClick={verMas}
              className="hidden h-9 items-center rounded-md px-3 text-xs font-medium text-zinc-400 transition-colors hover:text-red-400 sm:inline-flex"
            >
              {etiquetaVerMas}
            </button>
          )}
          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={() => desplazar(-1)}
              aria-label={`Desplazar ${titulo} hacia la izquierda`}
              className="flex h-9 w-9 items-center justify-center rounded-full border border-zinc-800 bg-zinc-900 text-zinc-300 transition-colors hover:border-red-700 hover:bg-zinc-800 hover:text-red-400"
            >
              <ChevronLeft className="h-5 w-5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => desplazar(1)}
              aria-label={`Desplazar ${titulo} hacia la derecha`}
              className="flex h-9 w-9 items-center justify-center rounded-full border border-zinc-800 bg-zinc-900 text-zinc-300 transition-colors hover:border-red-700 hover:bg-zinc-800 hover:text-red-400"
            >
              <ChevronRight className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
      <div
        ref={ref}
        className={`-mx-1 flex snap-x snap-mandatory gap-3 overflow-x-auto scroll-smooth px-1 pb-3 ${CLASE_SCROLL}`}
      >
        {children}
      </div>
    </section>
  );
}

/** Envoltorio de ancho fijo para tarjetas dentro de un carrusel. */
export function ItemCarrusel({ children }: { children: ReactNode }) {
  return (
    <div className="w-[44%] shrink-0 snap-start sm:w-[31%] md:w-[23%] lg:w-[18%] xl:w-[15.4%]">
      {children}
    </div>
  );
}
