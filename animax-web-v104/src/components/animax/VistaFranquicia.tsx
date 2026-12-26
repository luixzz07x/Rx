"use client";

import { Bookmark, Film, Sparkles, Tv } from "lucide-react";
import { navegar, useFranquicias, type EntradaFranquicia } from "./api";
import { BadgeIdioma } from "./TarjetaAnime";
import { ErrorEstado, SkeletonGrid, VacioEstado } from "./Estados";
import { ImgPortada } from "./ImgPortada";

/* ============================================================
 * VISTA UNIVERSO — franquicia completa en español
 * (One Piece con TODAS sus películas, Naruto completo, etc.)
 * ============================================================ */

function TarjetaEntrada({ e }: { e: EntradaFranquicia }) {
  return (
    <button
      type="button"
      onClick={() => navegar(`/anime/${encodeURIComponent(e.slug)}`)}
      aria-label={`Ver ${e.titulo}${e.disponible ? "" : " (resolviendo fuentes)"}`}
      className="group relative w-full overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900 text-left transition-all duration-200 hover:scale-[1.03] hover:border-red-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-red-500"
    >
      <div className="relative aspect-[2/3] w-full overflow-hidden bg-zinc-800">
        <ImgPortada
          src={e.portada}
          alt={`Portada de ${e.titulo}`}
          loading="lazy"
          decoding="async"
          className="h-full w-full object-cover transition-opacity group-hover:opacity-90"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-zinc-950/90 via-zinc-950/10 to-transparent" />
        <div className="absolute left-1.5 top-1.5 flex flex-wrap gap-1">
          <BadgeIdioma idioma={e.idioma} />
          {e.tipo === "pelicula" ? (
            <span className="inline-flex h-5 items-center rounded bg-red-600 px-1.5 text-[10px] font-bold tracking-wide text-white shadow-sm">
              <Film className="mr-0.5 h-3 w-3" aria-hidden="true" />
              PELÍCULA
            </span>
          ) : (
            typeof e.totalEpisodios === "number" &&
            e.totalEpisodios > 0 && (
              <span className="inline-flex h-5 items-center rounded bg-zinc-950/80 px-1.5 text-[10px] font-bold tracking-wide text-zinc-200 backdrop-blur-sm">
                <Tv className="mr-0.5 h-3 w-3" aria-hidden="true" />
                {e.totalEpisodios}
              </span>
            )
          )}
        </div>
        {!e.disponible && (
          <span className="absolute right-1.5 top-1.5 inline-flex h-5 items-center rounded bg-amber-500/90 px-1.5 text-[10px] font-bold text-black">
            resolviendo…
          </span>
        )}
        <div className="absolute inset-x-0 bottom-0 p-2">
          <p className="line-clamp-2 text-xs font-semibold leading-tight text-zinc-50 drop-shadow-sm">
            {e.titulo}
          </p>
        </div>
      </div>
    </button>
  );
}

export function VistaFranquicia({ id }: { id: string }) {
  const franquicias = useFranquicias();
  const lista = franquicias.data?.franquicias ?? [];
  const franquicia = lista.find((f) => f.id === id);

  // Construcción en curso (primer arranque): la build de universos corre
  // en background — se muestra carga en vez de "no encontrado".
  if (franquicias.isLoading || (franquicias.data?.construyendo && lista.length === 0)) {
    return (
      <div className="space-y-6">
        <div className="h-9 w-64 animate-pulse rounded bg-zinc-800" />
        <SkeletonGrid n={12} />
        <p className="text-xs text-zinc-500">
          Resolviendo los universos en español (fuentes latino verificadas)… unos segundos.
        </p>
      </div>
    );
  }

  if (franquicias.isError) {
    return (
      <ErrorEstado
        mensaje={
          franquicias.error instanceof Error
            ? franquicias.error.message
            : "No se pudo cargar este universo."
        }
        onReintentar={() => void franquicias.refetch()}
      />
    );
  }

  if (!franquicia) {
    return (
      <VacioEstado
        titulo="Universo no encontrado"
        mensaje="Este universo no existe o todavía no está disponible. Vuelve a la portada y entra desde «Universos en español»."
      />
    );
  }

  const series = franquicia.entradas.filter((e) => e.tipo !== "pelicula");
  const peliculas = franquicia.entradas.filter((e) => e.tipo === "pelicula");
  const disponibles = franquicia.entradas.filter((e) => e.disponible).length;

  return (
    <div className="space-y-10">
      <div className="space-y-2">
        <h1 className="text-2xl font-black tracking-tight text-zinc-100 sm:text-3xl">
          <span className="mr-2 inline-flex h-7 items-center rounded bg-red-600 px-2 align-middle text-sm font-bold text-white">
            <Sparkles className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
            UNIVERSO
          </span>
          {franquicia.nombre}
        </h1>
        <p className="max-w-2xl text-sm text-zinc-400">{franquicia.descripcion}</p>
        <p className="text-xs font-medium text-zinc-500">
          {franquicia.entradas.length} entradas · {disponibles} ya resueltas en español
        </p>
      </div>

      {/* Series y temporadas */}
      {series.length > 0 && (
        <section aria-label="Series y temporadas" className="space-y-3">
          <h2 className="flex items-center gap-2 text-lg font-bold tracking-tight text-zinc-100 sm:text-xl">
            <Tv className="h-4 w-4 text-red-500" aria-hidden="true" />
            Series y temporadas
          </h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
            {series.map((e) => (
              <TarjetaEntrada key={e.slug} e={e} />
            ))}
          </div>
        </section>
      )}

      {/* Películas */}
      {peliculas.length > 0 && (
        <section aria-label="Películas" className="space-y-3">
          <h2 className="flex items-center gap-2 text-lg font-bold tracking-tight text-zinc-100 sm:text-xl">
            <Film className="h-4 w-4 text-red-500" aria-hidden="true" />
            Películas
          </h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
            {peliculas.map((e) => (
              <TarjetaEntrada key={e.slug} e={e} />
            ))}
          </div>
        </section>
      )}

      <p className="flex items-start gap-2 rounded-xl border border-zinc-800 bg-zinc-900/40 p-4 text-xs leading-relaxed text-zinc-500">
        <Bookmark className="mt-0.5 h-4 w-4 shrink-0 text-red-500" aria-hidden="true" />
        Si una entrada no reproduce a la primera, el reproductor cambia de conexión
        automáticamente hasta encontrar una que funcione.
      </p>
    </div>
  );
}
