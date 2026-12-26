"use client";

/* ============================================================
 * ANIMAX CLÁSICO v11 · VISTA DESCUBRIR (desde cero)
 * Pestañas angulares: Tendencias / Latino / Sub / Películas /
 * Géneros. Rejilla de pósters con corte diagonal.
 * ============================================================ */

import { useMemo, useState } from "react";
import { navegar, useCatalogo, useGeneros, useUltimos } from "./api";
import { BotonAng, EstadoVacio, Sello } from "./nucleo";
import { PosterAnime } from "./tarjetas";
import { DEGRADADO_SENAL, corte } from "./estilo";
import { IconoDescubrir, IconoFuego, IconoIdioma, IconoPelicula, IconoTurbulencia } from "./iconos";

type Pestana = "tendencias" | "latino" | "sub" | "peliculas" | "generos";

const PESTANAS: { id: Pestana; etiqueta: string; Icono: typeof IconoFuego }[] = [
  { id: "tendencias", etiqueta: "Tendencias", Icono: IconoFuego },
  { id: "latino", etiqueta: "Latino", Icono: IconoIdioma },
  { id: "sub", etiqueta: "Subtitulado", Icono: IconoTurbulencia },
  { id: "peliculas", etiqueta: "Películas", Icono: IconoPelicula },
  { id: "generos", etiqueta: "Géneros", Icono: IconoDescubrir },
];

export function VistaDescubrir({
  pestañaInicial = "tendencias",
  generoInicial,
}: {
  pestañaInicial?: Pestana;
  generoInicial?: string;
}) {
  const [pestana, setPestana] = useState<Pestana>(pestañaInicial);
  const [genero, setGenero] = useState(generoInicial ?? "");

  const ultimos = useUltimos();
  const catalogo = useCatalogo(
    pestana === "latino" ? "latino" : pestana === "sub" ? "sub" : undefined,
    pestana === "generos" && genero ? genero : undefined,
    pestana === "peliculas" ? "pelicula" : undefined
  );
  const generos = useGeneros();

  const tarjetas = useMemo(() => {
    if (pestana === "tendencias") return ultimos.data?.populares ?? [];
    return catalogo.data?.resultados ?? [];
  }, [pestana, ultimos.data, catalogo.data]);

  const cargando = pestana === "tendencias" ? ultimos.isLoading : catalogo.isLoading;
  const error = pestana === "tendencias" ? ultimos.isError : catalogo.isError;

  const descripcion: Record<Pestana, string> = {
    tendencias: "Lo más visto ahora en todas las fuentes",
    latino: "Catálogo completo doblado al español latino",
    sub: "Catálogo completo subtitulado al español",
    peliculas: "Películas detectadas en las fuentes",
    generos: "Toca un género y explora su catálogo",
  };

  return (
    <div className="space-y-7">
      <div>
        <h1
          className="text-2xl font-black uppercase italic tracking-tighter text-white sm:text-3xl"
          style={{ textShadow: "2.5px 2.5px 0 rgba(255,61,0,0.4)" }}
        >
          Descubrir
        </h1>
        <p className="mt-1 text-xs font-bold uppercase tracking-wider text-zinc-500">
          {descripcion[pestana]}
        </p>
      </div>

      {/* Pestañas angulares */}
      <div
        className="flex gap-2 overflow-x-auto pb-1 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        role="tablist"
        aria-label="Secciones"
      >
        {PESTANAS.map(({ id, etiqueta, Icono }) => {
          const activo = pestana === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={activo}
              onClick={() => {
                setPestana(id);
                if (id !== "generos") setGenero("");
              }}
              className={`flex min-h-11 shrink-0 items-center gap-2 border px-5 text-xs font-black uppercase italic tracking-wider transition-all active:translate-y-px ${
                activo
                  ? "border-[#FF3D00]/70 text-[#1A0500] shadow-[0_8px_26px_-10px_rgba(255,61,0,0.7)]"
                  : "border-white/10 bg-[#101012] text-zinc-400 hover:border-[#FF3D00]/40 hover:text-[#FF3D00]"
              }`}
              style={activo ? { background: DEGRADADO_SENAL, clipPath: corte(12) } : { clipPath: corte(12) }}
            >
              <Icono tamano={16} />
              {etiqueta}
            </button>
          );
        })}
      </div>

      {/* Chips de género */}
      {pestana === "generos" && (
        <div className="flex flex-wrap gap-2">
          {(generos.data?.generos ?? [{ nombre: "Acción", total: 0 }]).map((g) => (
            <button
              key={g.nombre}
              type="button"
              onClick={() => setGenero(g.nombre === genero ? "" : g.nombre)}
              className={`flex min-h-10 items-center gap-2 border px-4 text-xs font-black italic transition-all ${
                genero === g.nombre
                  ? "border-[#FF3D00] bg-[#FF3D00]/15 text-[#FF3D00]"
                  : "border-white/10 bg-[#101012] text-zinc-400 hover:text-white"
              }`}
              style={{ clipPath: corte(8) }}
            >
              <span className={`h-1.5 w-1.5 -skew-x-12 ${genero === g.nombre ? "bg-[#FF3D00]" : "bg-zinc-600"}`} />
              {g.nombre}
              {g.total > 0 && <span className="text-[10px] opacity-60">{g.total}</span>}
            </button>
          ))}
        </div>
      )}

      {/* Rejilla */}
      {cargando ? (
        <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6">
          {Array.from({ length: 12 }, (_, i) => (
            <div key={i} className="aspect-[2/3] animate-pulse bg-[#141418]" style={{ clipPath: corte(14) }} />
          ))}
        </div>
      ) : error ? (
        <EstadoVacio
          titulo="El catálogo no cargó"
          texto="Las fuentes están tardando. Reintenta en un momento."
          accion={
            <BotonAng
              variante="senal"
              onClick={() =>
                pestana === "tendencias" ? void ultimos.refetch() : void catalogo.refetch()
              }
            >
              REINTENTAR
            </BotonAng>
          }
        />
      ) : tarjetas.length === 0 ? (
        <div
          className="flex flex-col items-center gap-3 border border-dashed border-white/12 bg-[#101012]/70 px-6 py-12 text-center"
          style={{ clipPath: corte(20) }}
        >
          <Sello tono="borde">VACÍO POR AHORA</Sello>
          <p className="max-w-sm text-sm leading-relaxed text-zinc-500">
            {pestana === "generos" && !genero
              ? "Toca un género arriba para ver su catálogo."
              : "Ninguna fuente devolvió entradas para esta sección todavía. Prueba otra pestaña o vuelve en unos minutos (el índice se calienta solo)."}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6">
          {tarjetas.map((t, i) => (
            <PosterAnime key={`${t.slug}-${i}`} tarjeta={t} ancho="w-full" />
          ))}
        </div>
      )}

      {/* Recién salidos (tendencias) */}
      {pestana === "tendencias" && !ultimos.isLoading && (ultimos.data?.episodios.length ?? 0) > 0 && (
        <section className="space-y-3" aria-label="Feed de episodios">
          <h2 className="flex items-center gap-3 text-sm font-black uppercase italic tracking-widest text-white">
            <span className="h-5 w-1.5 -skew-x-12 bg-[#FF3D00]" aria-hidden />
            Recién salidos
          </h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {ultimos.data?.episodios.slice(0, 12).map((ep, i) => (
              <button
                key={`${ep.slug}-${ep.numero}-${i}`}
                type="button"
                onClick={() => navegar(`/ver/${encodeURIComponent(ep.slug)}/${ep.numero}`)}
                className="flex items-center gap-3 border border-white/8 bg-[#141418] p-3 text-left transition-all hover:border-[#FF3D00]/50"
                style={{ clipPath: corte(12) }}
              >
                <span
                  className="flex h-10 w-10 shrink-0 items-center justify-center text-xs font-black italic text-[#1A0500]"
                  style={{ background: DEGRADADO_SENAL, clipPath: corte(9) }}
                >
                  {ep.numero}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-black italic text-zinc-200">{ep.titulo}</span>
                  <span className="block truncate text-[11px] font-bold uppercase tracking-wider text-zinc-500">
                    {ep.nombreFuente}{" /// "}{esLat(ep.idioma) ? "latino" : "sub"}
                  </span>
                </span>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function esLat(idioma: string): boolean {
  const n = idioma.toLowerCase();
  return n.includes("lat") || n.includes("dual");
}
