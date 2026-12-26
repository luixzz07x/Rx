"use client";

/* ============================================================
 * ANIMAX CLÁSICO · VISTA DESCUBRIR
 * Tendencias, Latino, Sub, Películas y Géneros en pestañas.
 * ============================================================ */

import { useEffect, useState } from "react";
import { navegar, useCatalogo, useGeneros, useUltimos, useTurboTendencias } from "./api";
import { Chip, EstadoError, EstadoVacio, EsqueletoFila, Fila, Seccion } from "./nucleo";
import { PosterAnime, TarjetaEpisodio } from "./tarjetas";
import { IconoFuego } from "./iconos";

type Pestana = "tendencias" | "latino" | "sub" | "peliculas" | "generos";

const PESTANAS: { id: Pestana; etiqueta: string }[] = [
  { id: "tendencias", etiqueta: "Tendencias" },
  { id: "latino", etiqueta: "Latino" },
  { id: "sub", etiqueta: "Subtitulado" },
  { id: "peliculas", etiqueta: "Películas" },
  { id: "generos", etiqueta: "Géneros" },
];

export function VistaDescubrir({
  pestañaInicial = "tendencias",
  generoInicial,
}: {
  pestañaInicial?: Pestana;
  generoInicial?: string;
}) {
  const [pestana, setPestana] = useState<Pestana>(pestañaInicial);
  const [genero, setGenero] = useState<string | undefined>(generoInicial);

  useEffect(() => {
    if (!generoInicial) return;
    // Diferido: patrón lint-safe (sin setState síncrono en efectos).
    const t = setTimeout(() => {
      if (generoInicial !== genero) {
        setGenero(generoInicial);
        setPestana("generos");
      }
    }, 0);
    return () => clearTimeout(t);
  }, [generoInicial]);

  return (
    <div className="space-y-6">
      <h1 className="flex items-center gap-2.5 text-lg font-black uppercase tracking-[0.2em] text-white">
        <span className="inline-block h-5 w-1 rounded-full bg-[#FFD400]" aria-hidden />
        Descubrir
      </h1>

      {/* Pestañas */}
      <div className={`flex gap-2 overflow-x-auto pb-1`} role="tablist" aria-label="Categorías de descubrimiento">
        {PESTANAS.map((p) => (
          <button
            key={p.id}
            role="tab"
            aria-selected={pestana === p.id}
            onClick={() => setPestana(p.id)}
            className={`h-10 shrink-0 rounded-full border px-4 text-[11px] font-black uppercase tracking-[0.14em] transition-all active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFD400] ${
              pestana === p.id
                ? "border-[#FFD400] bg-[#FFD400] text-[#141005]"
                : "border-white/12 bg-white/[0.04] text-zinc-300 hover:border-white/30 hover:text-white"
            }`}
          >
            {p.etiqueta}
          </button>
        ))}
      </div>

      {pestana === "tendencias" && <Tendencias />}
      {pestana === "latino" && <Catalogo idioma="latino" titulo="Doblado al latino" />}
      {pestana === "sub" && <Catalogo idioma="sub" titulo="Subtitulado" />}
      {pestana === "peliculas" && <Catalogo tipo="pelicula" titulo="Películas" />}
      {pestana === "generos" && <Generos generoActivo={genero} onElegir={setGenero} />}
    </div>
  );
}

function Tendencias() {
  const ultimos = useUltimos();
  const tendencias = useTurboTendencias();

  return (
    <div className="space-y-8">
      <Seccion titulo="Lo que la gente busca ahora">
        {tendencias.isLoading ? (
          <div className="flex flex-wrap gap-2">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="h-10 w-36 animate-pulse rounded-full bg-[#101018]" />
            ))}
          </div>
        ) : tendencias.isError ? null : (
          <div className="flex flex-wrap gap-2">
            {(tendencias.data?.tendencias ?? []).map((t, i) => (
              <button
                key={t.slug}
                type="button"
                onClick={() => navegar(`/anime/${encodeURIComponent(t.slug)}`)}
                className="flex min-h-10 items-center gap-2 rounded-full border border-white/10 bg-[#101018] px-4 text-[11px] font-black uppercase tracking-wide text-zinc-200 transition-all hover:border-[#FFD400]/50 hover:text-[#FFD400] active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFD400]"
              >
                <span className="text-[#FFD400]">#{i + 1}</span> {t.titulo}
              </button>
            ))}
          </div>
        )}
      </Seccion>

      <Seccion titulo="Populares del momento">
        {ultimos.isLoading ? (
          <EsqueletoFila />
        ) : (
          <Fila>
            {(ultimos.data?.populares ?? []).slice(0, 16).map((t) => (
              <PosterAnime key={t.slug} tarjeta={t} />
            ))}
          </Fila>
        )}
      </Seccion>

      <Seccion titulo="Feed completo de episodios">
        {ultimos.isLoading ? (
          <EsqueletoFila alto="h-[176px] sm:h-[186px]" />
        ) : (
          <Fila>
            {(ultimos.data?.episodios ?? []).map((ep, i) => (
              <TarjetaEpisodio key={`${ep.slug}-${ep.numero}-${i}`} ep={ep} />
            ))}
          </Fila>
        )}
      </Seccion>
    </div>
  );
}

function Catalogo({
  idioma,
  tipo,
  titulo,
}: {
  idioma?: string;
  tipo?: string;
  titulo: string;
}) {
  const catalogo = useCatalogo(idioma, undefined, tipo);
  return (
    <Seccion titulo={titulo}>
      {catalogo.isLoading ? (
        <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6">
          {Array.from({ length: 12 }).map((_, i) => (
            <div key={i} className="aspect-[2/3] animate-pulse rounded-xl bg-[#101018]" />
          ))}
        </div>
      ) : catalogo.isError ? (
        <EstadoError titulo="El catálogo no cargó" onReintentar={() => void catalogo.refetch()} />
      ) : (catalogo.data?.resultados ?? []).length === 0 ? (
        <EstadoVacio titulo="Nada por aquí todavía" texto="Prueba con otra categoría." />
      ) : (
        <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6">
          {(catalogo.data?.resultados ?? []).map((t) => (
            <div key={t.slug} className="w-full [&>button]:w-full">
              <PosterAnime tarjeta={t} ancho="w-full" />
            </div>
          ))}
        </div>
      )}
    </Seccion>
  );
}

function Generos({
  generoActivo,
  onElegir,
}: {
  generoActivo?: string;
  onElegir: (g: string) => void;
}) {
  const generos = useGeneros();
  const catalogo = useCatalogo(undefined, generoActivo, undefined);

  return (
    <div className="space-y-6">
      <Seccion titulo="Todos los géneros">
        {generos.isLoading ? (
          <div className="flex flex-wrap gap-2">
            {Array.from({ length: 14 }).map((_, i) => (
              <div key={i} className="h-10 w-24 animate-pulse rounded-full bg-[#101018]" />
            ))}
          </div>
        ) : (
          <div className="flex flex-wrap gap-2">
            {(generos.data?.generos ?? []).map((g) => (
              <Chip
                key={g.nombre}
                activo={generoActivo === g.nombre}
                onClick={() => onElegir(g.nombre)}
              >
                {g.nombre}
                <span className="ml-1 text-[9px] font-bold text-zinc-500">{g.total}</span>
              </Chip>
            ))}
          </div>
        )}
      </Seccion>

      {generoActivo && (
        <Seccion titulo={`Género: ${generoActivo}`}>
          {catalogo.isLoading ? (
            <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6">
              {Array.from({ length: 12 }).map((_, i) => (
                <div key={i} className="aspect-[2/3] animate-pulse rounded-xl bg-[#101018]" />
              ))}
            </div>
          ) : (catalogo.data?.resultados ?? []).length === 0 ? (
            <EstadoVacio titulo="Género vacío" texto="Prueba otro género." />
          ) : (
            <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6">
              {(catalogo.data?.resultados ?? []).map((t) => (
                <div key={t.slug} className="w-full [&>button]:w-full">
                  <PosterAnime tarjeta={t} ancho="w-full" />
                </div>
              ))}
            </div>
          )}
        </Seccion>
      )}
    </div>
  );
}
