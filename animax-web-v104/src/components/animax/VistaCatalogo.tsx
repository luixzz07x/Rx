"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Bookmark, ChevronDown, Film, Flame, Star } from "lucide-react";
import {
  esIdiomaLatino,
  esIdiomaSub,
  navegar,
  useCatalogo,
  useCurados,
  useUltimos,
  type AnimeCard,
} from "./api";
import { TarjetaAnime, TarjetaEpisodio } from "./TarjetaAnime";
import { Carrusel, ItemCarrusel } from "./Carrusel";
import { ErrorEstado, SkeletonGrid, VacioEstado } from "./Estados";
import { ImgPortada } from "./ImgPortada";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

/* ============================================================
 * VISTA CATÁLOGO — reutilizable para /latino, /sub, /peliculas
 * y /genero/{g}.
 *  - Pestañas: LATINO (por defecto) · SUB · PELÍCULAS
 *  - Fila "Destacados" curados (no te quedas sin anime)
 *  - Mientras carga muestra un fallback de últimos episodios
 *  - Controles de orden/estado + scroll infinito (lotes de 24)
 * ============================================================ */

/** Tamaño del lote del scroll infinito. */
const LOTE_CATALOGO = 24;

type OrdenCatalogo = "populares" | "az" | "episodios" | "recientes";
type EstadoFiltro = "todos" | "emision" | "finalizado";

/** Heurística de estado: "En emisión" / "En curso" / "En emision"… */
function esEnEmision(estado?: string): boolean {
  const n = (estado ?? "").toLowerCase();
  return n.includes("emisi") || n.includes("curso");
}

/** Heurística de estado: "Finalizado" / "Completado"… */
function esFinalizado(estado?: string): boolean {
  const n = (estado ?? "").toLowerCase();
  return n.includes("final") || n.includes("complet");
}

function PestanasCatalogo({
  idioma,
  tipo,
}: {
  idioma?: "latino" | "sub";
  tipo?: string;
}) {
  // LATINO es la pestaña POR DEFECTO del catálogo
  const activaLatino = !tipo && (idioma ? idioma === "latino" : true);
  const activaSub = !tipo && idioma === "sub";
  const activaPeliculas = tipo === "pelicula";
  const pestanas: { etiqueta: string; hash: string; activa: boolean }[] = [
    { etiqueta: "Latino", hash: "/latino", activa: activaLatino },
    { etiqueta: "Sub", hash: "/sub", activa: activaSub },
    { etiqueta: "Películas", hash: "/peliculas", activa: activaPeliculas },
  ];
  return (
    <div
      role="tablist"
      aria-label="Pestañas del catálogo"
      className="flex flex-wrap gap-2"
    >
      {pestanas.map((p) => (
        <button
          key={p.hash}
          type="button"
          role="tab"
          aria-selected={p.activa}
          onClick={() => navegar(p.hash)}
          className={`inline-flex h-11 items-center gap-2 rounded-full border px-5 text-sm font-bold transition-all focus-visible:outline focus-visible:outline-2 focus-visible:outline-red-500 ${
            p.activa
              ? "border-red-600 bg-red-950/60 text-red-300"
              : "border-zinc-800 bg-zinc-900 text-zinc-400 hover:border-zinc-600 hover:text-zinc-200"
          }`}
        >
          {p.etiqueta === "Latino" && <Star className="h-4 w-4" aria-hidden="true" />}
          {p.etiqueta === "Sub" && <Film className="h-4 w-4" aria-hidden="true" />}
          {p.etiqueta === "Películas" && <Film className="h-4 w-4" aria-hidden="true" />}
          {p.etiqueta}
        </button>
      ))}
    </div>
  );
}

export function VistaCatalogo({
  titulo,
  descripcion,
  idioma,
  genero,
  tipo,
}: {
  titulo: string;
  descripcion?: string;
  idioma?: "latino" | "sub";
  genero?: string;
  tipo?: string;
}) {
  const catalogo = useCatalogo(idioma, genero, tipo);
  const ultimos = useUltimos();
  const curados = useCurados();

  // Controles de la grilla: orden y filtro de estado.
  const [orden, setOrden] = useState<OrdenCatalogo>("populares");
  const [estadoFiltro, setEstadoFiltro] = useState<EstadoFiltro>("todos");
  // Scroll infinito: cuántas tarjetas están visibles. El lote lleva una
  // "firma" de los filtros activos: si cambian, se reinicia sin efecto.
  const firmaFiltros = `${idioma ?? ""}|${genero ?? ""}|${tipo ?? ""}|${orden}|${estadoFiltro}`;
  const [lote, setLote] = useState<{ cantidad: number; firma: string }>({
    cantidad: LOTE_CATALOGO,
    firma: "",
  });
  const cantidad = lote.firma === firmaFiltros ? lote.cantidad : LOTE_CATALOGO;
  const setCantidad = (n: number | ((c: number) => number)) =>
    setLote((prev) => {
      const base = prev.firma === firmaFiltros ? prev.cantidad : LOTE_CATALOGO;
      const siguiente = typeof n === "function" ? n(base) : n;
      return { cantidad: siguiente, firma: firmaFiltros };
    });

  const filtrarEpisodios = () => {
    const eps = ultimos.data?.episodios ?? [];
    if (!idioma) return eps;
    return eps.filter((e) =>
      idioma === "latino" ? esIdiomaLatino(e.idioma) : esIdiomaSub(e.idioma)
    );
  };

  const episodiosFallback = filtrarEpisodios();
  const resultadosCatalogo = catalogo.data?.resultados;
  const resultados = resultadosCatalogo ?? [];
  const destacados = (curados.data?.curados ?? []).slice(0, 24);

  // Orden + filtro de estado aplicados sobre el catálogo.
  const filtrados = useMemo(() => {
    const resultados = resultadosCatalogo ?? [];
    const porEstado =
      estadoFiltro === "emision"
        ? resultados.filter((c) => esEnEmision(c.estado))
        : estadoFiltro === "finalizado"
          ? resultados.filter((c) => esFinalizado(c.estado))
          : resultados;
    if (orden === "populares") return porEstado;
    // "Recientes": posición en el feed de últimos episodios (el feed llega
    // ordenado por fecha), los que no están en el feed van al final.
    const indiceFeed = new Map<string, number>();
    (ultimos.data?.episodios ?? []).forEach((e, i) => {
      if (!indiceFeed.has(e.slug)) indiceFeed.set(e.slug, i);
    });
    const copia = [...porEstado];
    if (orden === "az") {
      copia.sort((a, b) => a.titulo.localeCompare(b.titulo, "es", { sensitivity: "base" }));
    } else if (orden === "episodios") {
      copia.sort(
        (a, b) =>
          (b.totalEpisodios ?? 0) - (a.totalEpisodios ?? 0) ||
          a.titulo.localeCompare(b.titulo, "es")
      );
    } else {
      copia.sort(
        (a, b) =>
          (indiceFeed.get(a.slug) ?? Number.MAX_SAFE_INTEGER) -
          (indiceFeed.get(b.slug) ?? Number.MAX_SAFE_INTEGER)
      );
    }
    return copia;
  }, [resultadosCatalogo, orden, estadoFiltro, ultimos.data]);

  const visibles = filtrados.slice(0, cantidad);
  const hayMas = cantidad < filtrados.length;

  // Scroll infinito: sentinel + IntersectionObserver carga el siguiente lote.
  const centinelaRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = centinelaRef.current;
    if (!el || !hayMas) return;
    const io = new IntersectionObserver(
      (entradas) => {
        if (entradas[0]?.isIntersecting) {
          setCantidad((c) => Math.min(c + LOTE_CATALOGO, filtrados.length));
        }
      },
      { rootMargin: "600px 0px" }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [hayMas, filtrados.length]);

  return (
    <div className="space-y-10">
      {/* Encabezado + pestañas (LATINO por defecto) */}
      <div className="space-y-4">
        <div className="space-y-2">
          <h1 className="text-2xl font-black tracking-tight text-zinc-100 sm:text-3xl">
            {idioma === "latino" && (
              <span className="mr-2 inline-flex h-7 items-center rounded bg-emerald-500 px-2 align-middle text-sm font-bold text-black">
                LATINO
              </span>
            )}
            {idioma === "sub" && (
              <span className="mr-2 inline-flex h-7 items-center rounded bg-amber-500 px-2 align-middle text-sm font-bold text-black">
                SUB
              </span>
            )}
            {tipo === "pelicula" && (
              <span className="mr-2 inline-flex h-7 items-center rounded bg-red-600 px-2 align-middle text-sm font-bold text-white">
                PELÍCULAS
              </span>
            )}
            {titulo}
          </h1>
          {descripcion && <p className="max-w-2xl text-sm text-zinc-400">{descripcion}</p>}
        </div>
        <PestanasCatalogo idioma={idioma} tipo={tipo} />
      </div>

      {/* Destacados curados — "no te quedas sin anime" */}
      <section aria-label="Destacados curados" className="space-y-3">
        <h2 className="flex items-center gap-2 text-lg font-bold tracking-tight text-zinc-100 sm:text-xl">
          <Flame className="h-4 w-4 text-red-500" aria-hidden="true" />
          Destacados · no te quedas sin anime
        </h2>
        {curados.isLoading ? (
          <div className="flex gap-3 overflow-hidden">
            {Array.from({ length: 8 }, (_, i) => (
              <div
                key={i}
                className="aspect-[2/3] w-32 shrink-0 animate-pulse rounded-xl bg-zinc-800 sm:w-36"
              />
            ))}
          </div>
        ) : destacados.length === 0 ? null : (
          <div className={`flex gap-3 overflow-x-auto pb-2`}>
            {destacados.map((c) => (
              <button
                key={c.slug}
                type="button"
                onClick={() => navegar(`/anime/${encodeURIComponent(c.slug)}`)}
                aria-label={`Ver ${c.titulo}${c.disponible ? "" : " (resolviendo fuentes)"}`}
                className="group relative w-32 shrink-0 overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900 text-left transition-all duration-200 hover:scale-[1.03] hover:border-red-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-red-500 sm:w-36"
              >
                <div className="relative aspect-[2/3] w-full overflow-hidden bg-zinc-800">
                  <ImgPortada
                    src={c.portada}
                    alt={`Portada de ${c.titulo}`}
                    loading="lazy"
                    decoding="async"
                    className="h-full w-full object-cover"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-zinc-950/90 via-zinc-950/10 to-transparent" />
                  <div className="absolute inset-x-0 bottom-0 p-2">
                    <p className="line-clamp-2 text-xs font-semibold leading-tight text-zinc-50">
                      {c.titulo}
                    </p>
                  </div>
                </div>
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Fallback: últimos episodios filtrados por idioma */}
      {episodiosFallback.length > 0 && (
        <Carrusel
          titulo={`Últimos episodios${idioma ? ` ${idioma === "latino" ? "latino" : "subtitulado"}` : ""}`}
          verMas={() => navegar("/ultimos")}
        >
          {episodiosFallback.map((ep) => (
            <ItemCarrusel key={`${ep.slug}-${ep.numero}-${ep.fuente}`}>
              <TarjetaEpisodio ep={ep} />
            </ItemCarrusel>
          ))}
        </Carrusel>
      )}

      {/* Catálogo */}
      <section aria-label={`Catálogo: ${titulo}`} className="space-y-4">
        <h2 className="flex items-center gap-2 text-lg font-bold tracking-tight text-zinc-100 sm:text-xl">
          <Bookmark className="h-4 w-4 text-red-500" aria-hidden="true" />
          {tipo === "pelicula" ? "Películas detectadas" : "Catálogo completo"}
        </h2>
        {catalogo.isLoading ? (
          <SkeletonGrid n={18} />
        ) : catalogo.isError ? (
          <ErrorEstado
            mensaje={
              catalogo.error instanceof Error
                ? catalogo.error.message
                : "No se pudo cargar el catálogo."
            }
            onReintentar={() => void catalogo.refetch()}
          />
        ) : resultados.length === 0 ? (
          <VacioEstado
            titulo={tipo === "pelicula" ? "Sin películas todavía" : "Catálogo vacío"}
            mensaje={
              tipo === "pelicula"
                ? "Aún no hay películas indexadas. El catálogo crece solo a medida que se scrappean las fuentes: usa el buscador con la palabra «pelicula» para acelerarlo."
                : "No hay títulos disponibles para esta selección ahora mismo. Vuelve a intentarlo más tarde."
            }
          />
        ) : (
          <>
            {/* Barra de controles: orden + estado */}
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2">
                <span
                  id="etiqueta-ordenar-catalogo"
                  className="text-xs font-semibold uppercase tracking-wider text-zinc-500"
                >
                  Ordenar
                </span>
                <Select
                  value={orden}
                  onValueChange={(v) => setOrden(v as OrdenCatalogo)}
                >
                  <SelectTrigger
                    aria-labelledby="etiqueta-ordenar-catalogo"
                    className="h-11 w-40 border-zinc-700 bg-zinc-900 text-sm font-medium text-zinc-200 hover:border-zinc-500 data-[size=default]:h-11"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="border-zinc-800 bg-zinc-900 text-zinc-200">
                    <SelectItem
                      value="populares"
                      className="focus:bg-red-950/60 focus:text-red-200"
                    >
                      Populares
                    </SelectItem>
                    <SelectItem
                      value="az"
                      className="focus:bg-red-950/60 focus:text-red-200"
                    >
                      A-Z
                    </SelectItem>
                    <SelectItem
                      value="episodios"
                      className="focus:bg-red-950/60 focus:text-red-200"
                    >
                      Más episodios
                    </SelectItem>
                    <SelectItem
                      value="recientes"
                      className="focus:bg-red-950/60 focus:text-red-200"
                    >
                      Recientes
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="flex items-center gap-2">
                <span
                  id="etiqueta-estado-catalogo"
                  className="text-xs font-semibold uppercase tracking-wider text-zinc-500"
                >
                  Estado
                </span>
                <Select
                  value={estadoFiltro}
                  onValueChange={(v) => setEstadoFiltro(v as EstadoFiltro)}
                >
                  <SelectTrigger
                    aria-labelledby="etiqueta-estado-catalogo"
                    className="h-11 w-40 border-zinc-700 bg-zinc-900 text-sm font-medium text-zinc-200 hover:border-zinc-500 data-[size=default]:h-11"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="border-zinc-800 bg-zinc-900 text-zinc-200">
                    <SelectItem
                      value="todos"
                      className="focus:bg-red-950/60 focus:text-red-200"
                    >
                      Todos
                    </SelectItem>
                    <SelectItem
                      value="emision"
                      className="focus:bg-red-950/60 focus:text-red-200"
                    >
                      En emisión
                    </SelectItem>
                    <SelectItem
                      value="finalizado"
                      className="focus:bg-red-950/60 focus:text-red-200"
                    >
                      Finalizado
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            {filtrados.length === 0 ? (
              <p className="rounded-xl border border-dashed border-zinc-800 bg-zinc-900/40 p-6 text-sm text-zinc-500">
                No hay títulos que coincidan con estos filtros. Prueba con otro
                estado o vuelve a «Todos».
              </p>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
                  {visibles.map((card: AnimeCard) => (
                    <TarjetaAnime key={card.slug} card={card} />
                  ))}
                </div>
                {/* Sentinel del scroll infinito */}
                <div ref={centinelaRef} aria-hidden="true" className="h-px w-full" />
                <div className="flex flex-col items-center gap-2 pt-1">
                  {hayMas && (
                    <button
                      type="button"
                      onClick={() =>
                        setCantidad((c) => Math.min(c + LOTE_CATALOGO, filtrados.length))
                      }
                      className="inline-flex h-11 items-center gap-2 rounded-lg border border-zinc-700 bg-zinc-900 px-6 text-sm font-semibold text-zinc-200 transition-colors hover:border-red-700 hover:text-red-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-red-500"
                    >
                      <ChevronDown className="h-4 w-4" aria-hidden="true" />
                      Cargar más
                    </button>
                  )}
                  <p className="text-xs text-zinc-500" aria-live="polite">
                    Mostrando {visibles.length} de {filtrados.length} títulos
                  </p>
                </div>
              </>
            )}
          </>
        )}
      </section>
    </div>
  );
}
