"use client";

import { Info, Play } from "lucide-react";
import { etiquetaIdioma, navegar, type AnimeCard } from "./api";
import { ImgPortada } from "./ImgPortada";
import { BadgeIdioma } from "./TarjetaAnime";

/* ============================================================
 * HERO — anime destacado en portada
 * ============================================================ */

export function Hero({ anime }: { anime: AnimeCard }) {
  const slug = encodeURIComponent(anime.slug);
  const totalEps =
    typeof anime.totalEpisodios === "number" && anime.totalEpisodios > 0
      ? `${anime.totalEpisodios} episodios`
      : null;

  return (
    <section
      aria-label={`Anime destacado: ${anime.titulo}`}
      className="relative min-h-[440px] w-full overflow-hidden rounded-2xl border border-zinc-800 md:min-h-[500px]"
    >
      {/* Portada grande de fondo */}
      <div className="absolute inset-0">
        <ImgPortada
          src={anime.portada}
          alt={`Portada de ${anime.titulo}`}
          loading="eager"
          className="h-full w-full scale-105 object-cover object-top blur-[1px]"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-zinc-950 via-zinc-950/80 to-zinc-950/30" />
        <div className="absolute inset-0 bg-gradient-to-t from-zinc-950 via-transparent to-zinc-950/40" />
      </div>

      {/* Contenido */}
      <div className="relative flex h-full min-h-[440px] max-w-6xl flex-col justify-end gap-4 p-6 md:min-h-[500px] md:p-10 lg:p-12">
        <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.2em] text-red-500">
          <span className="inline-block h-1 w-6 rounded-full bg-red-600" aria-hidden="true" />
          Destacado ahora
        </p>
        <h1 className="max-w-3xl text-3xl font-black leading-tight tracking-tight text-white drop-shadow-lg md:text-5xl">
          {anime.titulo}
        </h1>
        <div className="flex flex-wrap items-center gap-2">
          <BadgeIdioma idioma={anime.idioma} className="h-6 px-2 text-xs" />
          {anime.estado && (
            <span className="inline-flex h-6 items-center rounded border border-zinc-700 bg-zinc-900/80 px-2 text-xs font-medium text-zinc-300 backdrop-blur-sm">
              {anime.estado}
            </span>
          )}
          {anime.tipo && (
            <span className="inline-flex h-6 items-center rounded border border-zinc-700 bg-zinc-900/80 px-2 text-xs font-medium text-zinc-300 backdrop-blur-sm">
              {anime.tipo}
            </span>
          )}
          {totalEps && (
            <span className="inline-flex h-6 items-center rounded border border-zinc-700 bg-zinc-900/80 px-2 text-xs font-medium text-zinc-300 backdrop-blur-sm">
              {totalEps}
            </span>
          )}
        </div>
        {anime.sinopsis && (
          <p className="line-clamp-3 max-w-2xl text-sm leading-relaxed text-zinc-300 md:text-base">
            {anime.sinopsis}
          </p>
        )}
        <div className="mt-2 flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() => navegar(`/ver/${slug}/1`)}
            className="inline-flex h-12 items-center gap-2 rounded-lg bg-red-600 px-6 text-sm font-bold text-white shadow-lg shadow-red-950/50 transition-all hover:scale-[1.02] hover:bg-red-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-500 active:scale-95"
          >
            <Play className="h-5 w-5 fill-current" aria-hidden="true" />
            Ver ahora
          </button>
          <button
            type="button"
            onClick={() => navegar(`/anime/${slug}`)}
            className="inline-flex h-12 items-center gap-2 rounded-lg border border-zinc-700 bg-zinc-900/70 px-6 text-sm font-semibold text-zinc-100 backdrop-blur-sm transition-all hover:border-zinc-500 hover:bg-zinc-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-400"
          >
            <Info className="h-5 w-5" aria-hidden="true" />
            Detalles
          </button>
        </div>
        {anime.generos.length > 0 && (
          <p className="sr-only">
            Géneros: {anime.generos.join(", ")}. Idioma {etiquetaIdioma(anime.idioma)}.
          </p>
        )}
      </div>
    </section>
  );
}
