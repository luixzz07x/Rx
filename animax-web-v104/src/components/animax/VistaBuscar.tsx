"use client";

import { Sparkles, Zap } from "lucide-react";
import { navegar, useBuscar, useIABuscar, useTurboBuscar, type AnimeCard } from "./api";
import { TarjetaAnime } from "./TarjetaAnime";
import { ErrorEstado, SkeletonGrid, VacioEstado } from "./Estados";
import { aplicarPreferenciaIdioma, useUsuario } from "./usuario";
import { parsearConsulta } from "@/lib/animax/consulta";

/* ============================================================
 * VISTA BUSCAR — grid de resultados mixtos (anime, doramas,
 * películas y series) con la consulta interpretada a lenguaje
 * natural: "quiero ver el dorama X" se entiende y se busca.
 * Con ia=true usa la búsqueda inteligente (endpoint /ia/buscar)
 * y muestra un banner con lo que la IA entendió.
 * ============================================================ */

const ETIQUETA_TIPO: Record<string, { texto: string; clase: string }> = {
  dorama: { texto: "Dorama", clase: "bg-sky-500/15 text-sky-300 border-sky-500/40" },
  minidrama: { texto: "Minidrama", clase: "bg-fuchsia-500/15 text-fuchsia-300 border-fuchsia-500/40" },
  pelicula: { texto: "Película", clase: "bg-amber-500/15 text-amber-300 border-amber-500/40" },
  serie: { texto: "Serie", clase: "bg-emerald-500/15 text-emerald-300 border-emerald-500/40" },
  anime: { texto: "Anime", clase: "bg-red-500/15 text-red-300 border-red-500/40" },
};

function BadgeTipo({ tipo }: { tipo?: string }) {
  const e = ETIQUETA_TIPO[(tipo || "anime").toLowerCase()] ?? ETIQUETA_TIPO.anime;
  return (
    <span className={`inline-flex h-5 items-center rounded border px-1.5 text-[10px] font-bold uppercase tracking-wide ${e.clase}`}>
      {e.texto}
    </span>
  );
}

export function VistaBuscar({ q, ia }: { q: string; ia?: boolean }) {
  const modoIA = ia === true;
  // Se llaman todos los hooks invariablemente (regla de hooks) pero solo
  // los activos disparan peticiones: los demás reciben "" y quedan deshabilitados.
  // TURBO: el índice RAM responde en milisegundos — los resultados se
  // pintan AL INSTANTE y el híbrido (AniList + scrapers) los enriquece
  // cuando llega (fusión por slug, sin duplicados).
  const turbo = useTurboBuscar(modoIA ? "" : q, 24);
  const busquedaNormal = useBuscar(modoIA ? "" : q);
  const busquedaIA = useIABuscar(modoIA ? q : "");
  const consulta = parsearConsulta(q);
  const usuario = useUsuario();

  // Fusión TURBO + HÍBRIDO: turbo primero (instantáneo), híbrido añade
  // slugs nuevos y ACTUALIZA los existentes (portada XL, sinopsis ES,
  // score) sin perder el orden de relevancia del motor.
  const resultadosCrudos = (() => {
    if (modoIA) return busquedaIA.data?.resultados ?? [];
    const base = new Map<string, AnimeCard>();
    for (const t of turbo.data?.resultados ?? []) base.set(t.slug, t);
    for (const h of busquedaNormal.data?.resultados ?? []) {
      const prev = base.get(h.slug);
      base.set(h.slug, prev ? { ...h, ...prev, fuentes: prev.fuentes.length ? prev.fuentes : h.fuentes } : h);
    }
    return [...base.values()];
  })();

  const cargando =
    modoIA
      ? busquedaIA.isLoading
      : turbo.isLoading && busquedaNormal.isLoading;
  const error = modoIA ? busquedaIA.error : busquedaNormal.error && turbo.error;
  // PREFERENCIA GLOBAL DE IDIOMA (idea 33): filtra/reordena resultados
  // según el selector del header ("solo latino" / "priorizar latino").
  const resultados = aplicarPreferenciaIdioma(resultadosCrudos, usuario.idiomaPreferido);
  const reintentar = () => {
    void turbo.refetch();
    void (modoIA ? busquedaIA.refetch() : busquedaNormal.refetch());
  };

  const tituloIA = (
    <h1 className="flex flex-wrap items-center gap-2 text-2xl font-black tracking-tight text-zinc-100 sm:text-3xl">
      <Sparkles className="h-6 w-6 text-red-500" aria-hidden="true" />
      Búsqueda inteligente
    </h1>
  );

  // Consulta vacía (o de 1 letra): los hooks quedan deshabilitados
  // (exigen 2+ caracteres), así que se muestra un estado amigable en
  // lugar de una grilla vacía. Funciona en ambos modos.
  if (q.trim().length < 2) {
    return (
      <div className="space-y-6">
        {modoIA ? (
          tituloIA
        ) : (
          <h1 className="text-2xl font-black tracking-tight text-zinc-100 sm:text-3xl">
            Buscar
          </h1>
        )}
        <VacioEstado
          titulo={modoIA ? "Pide lo que quieras ver" : "Empieza a buscar"}
          mensaje={
            modoIA
              ? "Escribe en el buscador de arriba lo que te apetece: «one piece en latino», «un dorama romántico subtitulado»… (mínimo 2 letras)."
              : "Escribe en el buscador de arriba un título, un género o lo que quieras ver (mínimo 2 letras)."
          }
          accion={
            <button
              type="button"
              onClick={() => navegar("/")}
              className="inline-flex h-11 items-center rounded-lg border border-zinc-700 bg-zinc-900 px-5 text-sm font-medium text-zinc-200 transition-colors hover:border-red-700 hover:text-red-400"
            >
              Volver al inicio
            </button>
          }
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        {modoIA ? (
          <>
            {tituloIA}
            <p className="text-sm text-zinc-400">
              Resultados para <span className="font-semibold text-red-500">“{q}”</span>
            </p>
          </>
        ) : (
          <>
            <h1 className="text-2xl font-black tracking-tight text-zinc-100 sm:text-3xl">
              Resultados para <span className="text-red-500">“{q}”</span>
            </h1>
            {/* Consulta interpretada: muestra que el buscador "entendió" la
                intención (título, tipo, idioma, episodio) — fase busca-y-encuentra */}
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-zinc-500">Interpreté:</span>
              <span className="rounded bg-zinc-900 px-2 py-0.5 font-mono text-[11px] text-zinc-300">
                “{consulta.titulo}”
              </span>
              {consulta.tipo && <BadgeTipo tipo={consulta.tipo} />}
              {consulta.idioma && (
                <span className="rounded bg-zinc-900 px-2 py-0.5 text-[11px] font-semibold text-zinc-400">
                  {consulta.idioma}
                </span>
              )}
              {consulta.episodio != null && (
                <span className="rounded bg-zinc-900 px-2 py-0.5 text-[11px] font-semibold text-zinc-400">
                  EP {consulta.episodio}
                </span>
              )}
            </div>
            {turbo.data && !modoIA && (
              <p
                className="flex flex-wrap items-center gap-2 text-xs font-mono text-zinc-500"
                aria-label={`Motor turbo respondió en ${turbo.data.ms} milisegundos`}
              >
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-sans font-bold uppercase tracking-wider ${
                    turbo.data.ms < 30
                      ? "bg-emerald-500/15 text-emerald-400"
                      : "bg-amber-500/15 text-amber-400"
                  }`}
                >
                  <Zap className="h-3 w-3" aria-hidden="true" />
                  Turbo {turbo.data.ms} ms
                </span>
                <span className="font-sans">{turbo.data.estrategia} · índice RAM</span>
                {busquedaNormal.data && (
                  <span className="font-sans">· híbrido {busquedaNormal.data.ms} ms</span>
                )}
                {!busquedaNormal.data && !busquedaNormal.isLoading && (
                  <span className="font-sans">· híbrido enriqueciendo…</span>
                )}
              </p>
            )}
            {busquedaNormal.data && !modoIA && (
              <p
                className="text-xs font-mono text-zinc-500"
                aria-label={`Búsqueda completada en ${busquedaNormal.data.ms} milisegundos`}
              >
                {busquedaNormal.data.ms} ms · {busquedaNormal.data.fuentesOk.length} fuentes OK ·{" "}
                {busquedaNormal.data.fuentesFallidas.length} fallidas (omitidas)
              </p>
            )}
          </>
        )}
      </div>

      {/* Banner de interpretación (solo modo IA): qué entendió la IA.
          El badge "IA" solo aparece cuando la interpretación vino de la IA
          (data.ia === false significa caída a heurística). */}
      {modoIA &&
        (busquedaIA.isLoading ? (
          <div
            className="space-y-2 rounded-xl border border-red-800/60 bg-red-950/30 p-4"
            aria-hidden="true"
          >
            <div className="h-3.5 w-44 animate-pulse rounded bg-red-900/50" />
            <div className="h-3 w-3/4 animate-pulse rounded bg-red-900/50" />
          </div>
        ) : busquedaIA.data ? (
          <div className="rounded-xl border border-red-800/60 bg-red-950/30 p-4">
            <div className="flex items-start gap-3">
              <Sparkles className="mt-0.5 h-5 w-5 shrink-0 text-red-400" aria-hidden="true" />
              <div className="min-w-0 flex-1 space-y-2">
                <p className="text-sm leading-relaxed text-zinc-200">
                  {busquedaIA.data.interpretacion}
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  {busquedaIA.data.ia && (
                    <span className="inline-flex items-center rounded bg-red-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                      IA
                    </span>
                  )}
                  <span
                    className="font-mono text-xs text-zinc-500"
                    aria-label={`Búsqueda inteligente completada en ${busquedaIA.data.ms} milisegundos`}
                  >
                    {busquedaIA.data.ms} ms
                  </span>
                </div>
              </div>
            </div>
          </div>
        ) : null)}

      {/* Aviso híbrido: fichas oficiales AniList sin fuente hispana aún.
          Explica el badge "FICHA" de las tarjetas, sin jerga técnica. */}
      {!cargando && !error && resultados.some((c) => c.disponible === false) && (
        <p className="rounded-lg border border-zinc-800 bg-zinc-900/50 px-3 py-2 text-xs leading-relaxed text-zinc-400">
          <span className="font-semibold text-zinc-300">FICHA</span> = ficha oficial del anime
          (AniList): portada, sinopsis en español y puntuación reales. Al abrirla, ANIMAX busca
          automáticamente una fuente donde verlo.
        </p>
      )}

      {cargando ? (
        <SkeletonGrid n={12} />
      ) : error ? (
        <ErrorEstado
          mensaje={error instanceof Error ? error.message : "Error desconocido"}
          onReintentar={reintentar}
        />
      ) : resultados.length === 0 && (modoIA ? busquedaIA.data : busquedaNormal.data ?? turbo.data) ? (
        <VacioEstado
          titulo="Sin resultados"
          mensaje={`No encontramos nada para “${q}”. Prueba con otro título, revisa la ortografía o pídelo con más detalle (p. ej. “dorama crash landing on you subtitulado”).`}
          accion={
            <button
              type="button"
              onClick={() => navegar("/")}
              className="inline-flex h-11 items-center rounded-lg border border-zinc-700 bg-zinc-900 px-5 text-sm font-medium text-zinc-200 transition-colors hover:border-red-700 hover:text-red-400"
            >
              Volver al inicio
            </button>
          }
        />
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
          {resultados.map((card) => (
            <div key={card.slug} className="relative">
              <TarjetaAnime card={card} />
              {/* Badge bajo la tarjeta SOLO para tipos que la portada no
                  pinta ya (la película ya lleva su badge sobre la imagen):
                  así no se duplica «PELÍCULA» dos veces en la misma card. */}
              {card.tipo && card.tipo !== "anime" && card.tipo !== "pelicula" && (
                <div className="mt-1 flex">
                  <BadgeTipo tipo={card.tipo} />
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
