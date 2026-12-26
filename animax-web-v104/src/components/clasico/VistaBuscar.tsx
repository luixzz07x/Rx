"use client";

/* ============================================================
 * ANIMAX CLÁSICO · VISTA BUSCAR
 * Búsqueda UltraSearch: sugerencias instantáneas del índice RAM
 * (<30 ms) + ronda 1 rápida + ultraronda 2 que engorda sola.
 * Búsquedas recientes + géneros.
 * ============================================================ */

import { useEffect, useMemo, useRef, useState } from "react";
import {
  etiquetaIdioma,
  esLatino,
  navegar,
  useBuscarUltra,
  useGeneros,
  useTurboSugerencias,
} from "./api";
import { useUsuario } from "./usuario";
import { Chip, EsqueletoFila, Giro, Latido, Seccion, Sello } from "./nucleo";
import { PosterAnime } from "./tarjetas";
import { IconoBuscar, IconoCerrar, IconoLupaUltra, IconoVisto } from "./iconos";

export function VistaBuscar({ qInicial = "" }: { qInicial?: string }) {
  const [texto, setTexto] = useState(qInicial);
  const [consulta, setConsulta] = useState(qInicial);
  const inputRef = useRef<HTMLInputElement>(null);
  const usuario = useUsuario();

  /* Debounce de 280 ms: suficientemente ágil y sin bombardear. */
  useEffect(() => {
    const t = setTimeout(() => setConsulta(texto.trim()), 280);
    return () => clearTimeout(t);
  }, [texto]);

  useEffect(() => {
    if (!qInicial) return;
    // Diferido: patrón lint-safe (sin setState síncrono en efectos).
    const t = setTimeout(() => {
      if (qInicial !== texto) {
        setTexto(qInicial);
        setConsulta(qInicial);
      }
    }, 0);
    return () => clearTimeout(t);
  }, [qInicial]);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const ultra = useBuscarUltra(consulta);
  const sugerencias = useTurboSugerencias(consulta);
  const generos = useGeneros();

  const recientes = useMemo(() => usuario.busquedas.slice(0, 10), [usuario.busquedas]);
  const hayConsulta = consulta.length >= 2;
  const verSugerencias = hayConsulta && sugerencias.data && sugerencias.data.sugerencias.length > 0 && ultra.cargando;

  return (
    <div className="space-y-7">
      {/* Caja de búsqueda */}
      <div className="sticky top-[57px] z-30 -mx-4 bg-[#060609]/92 px-4 py-2 backdrop-blur-xl sm:-mx-6 sm:px-6">
        <div className="relative">
          <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[#FFD400]">
            <IconoBuscar tamano={20} />
          </span>
          <input
            ref={inputRef}
            type="search"
            inputMode="search"
            enterKeyHint="search"
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            placeholder="Escribe el nombre de tu anime…"
            aria-label="Buscar anime"
            className="h-14 w-full rounded-2xl border border-white/10 bg-[#101018] pl-12 pr-11 text-sm font-medium text-white placeholder:text-zinc-600 focus:border-[#FFD400]/60 focus:outline-none focus:ring-2 focus:ring-[#FFD400]/30"
          />
          {texto && (
            <button
              type="button"
              aria-label="Limpiar búsqueda"
              onClick={() => {
                setTexto("");
                setConsulta("");
                inputRef.current?.focus();
              }}
              className="absolute right-3 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full text-zinc-500 transition-colors hover:bg-white/10 hover:text-white"
            >
              <IconoCerrar tamano={16} />
            </button>
          )}
        </div>

        {/* Estado UltraSearch */}
        {hayConsulta && (
          <div className="mt-2 flex items-center gap-2 px-1 text-[10px] font-black uppercase tracking-[0.16em]">
            {ultra.cargando ? (
              <span className="flex items-center gap-1.5 text-zinc-500">
                <Giro tamano={12} /> Buscando en todas las fuentes…
              </span>
            ) : ultra.ultraCargando ? (
              <span className="flex items-center gap-1.5 text-[#FFD400]">
                <Latido tono="acento" /> Ultraronda · el pool completo está contestando
              </span>
            ) : (
              <span className="flex items-center gap-1.5 text-emerald-400">
                <IconoVisto tamano={13} />
                {ultra.resultados.length} resultado{ultra.resultados.length === 1 ? "" : "s"} ·{" "}
                {ultra.fuentesOk.length} fuentes respondieron
              </span>
            )}
          </div>
        )}
      </div>

      {/* Sugerencias instantáneas mientras carga */}
      {verSugerencias && (
        <Seccion titulo="Mientras tanto… sugerencias al instante">
          <div className="grid gap-1.5">
            {sugerencias.data!.sugerencias.slice(0, 6).map((s) => (
              <button
                key={s.slug}
                type="button"
                onClick={() => navegar(`/anime/${encodeURIComponent(s.slug)}`)}
                className="flex items-center gap-3 rounded-xl border border-white/[0.06] bg-[#101018] p-2 text-left transition-all hover:border-[#FFD400]/40 active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFD400]"
              >
                <img
                  src={s.portada ? `/api/v1/imagen?url=${encodeURIComponent(s.portada)}` : ""}
                  alt=""
                  referrerPolicy="no-referrer"
                  className="h-12 w-9 rounded-md object-cover"
                  loading="lazy"
                />
                <div className="min-w-0 flex-1">
                  <p className="line-clamp-1 text-xs font-bold text-white">{s.titulo}</p>
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                    {s.totalEpisodios} eps · {etiquetaIdioma(s.idioma)}
                  </p>
                </div>
                <Sello tono="acento">Ir</Sello>
              </button>
            ))}
          </div>
        </Seccion>
      )}

      {/* Resultados */}
      {hayConsulta ? (
        ultra.cargando ? (
          <EsqueletoFila n={6} alto="h-[210px]" />
        ) : ultra.resultados.length === 0 && !ultra.cargando ? (
          <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-white/10 bg-white/[0.02] px-6 py-14 text-center">
            <span className="text-zinc-600">
              <IconoLupaUltra tamano={34} />
            </span>
            <p className="text-sm font-black uppercase tracking-[0.16em] text-zinc-300">
              Sin resultados todavía
            </p>
            <p className="max-w-sm text-xs leading-relaxed text-zinc-500">
              La ultraronda sigue buscando en el pool completo. Si el anime existe en la web
              hispana, aparecerá aquí en unos segundos.
            </p>
          </div>
        ) : (
          <Seccion titulo={`Resultados de “${consulta}”`}>
            <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6">
              {ultra.resultados.map((t) => (
                <div key={t.slug} className="w-full [&>button]:w-full">
                  <PosterAnime tarjeta={t} ancho="w-full" />
                </div>
              ))}
            </div>
          </Seccion>
        )
      ) : (
        <>
          {/* Recientes */}
          {recientes.length > 0 && (
            <Seccion titulo="Búsquedas recientes">
              <div className="flex flex-wrap gap-2">
                {recientes.map((r) => (
                  <Chip key={r} onClick={() => setTexto(r)}>
                    {r}
                  </Chip>
                ))}
              </div>
            </Seccion>
          )}

          {/* Géneros */}
          <Seccion titulo="Explorar por género">
            {generos.isLoading ? (
              <div className="flex flex-wrap gap-2">
                {Array.from({ length: 14 }).map((_, i) => (
                  <div key={i} className="h-10 w-24 animate-pulse rounded-full bg-[#12121a]" />
                ))}
              </div>
            ) : (
              <div className="flex flex-wrap gap-2">
                {(generos.data?.generos ?? []).slice(0, 30).map((g) => (
                  <Chip key={g.nombre} onClick={() => navegar(`/genero/${encodeURIComponent(g.nombre)}`)}>
                    {g.nombre}
                    <span className="ml-1 text-[9px] font-bold text-zinc-500">{g.total}</span>
                  </Chip>
                ))}
              </div>
            )}
          </Seccion>
        </>
      )}
    </div>
  );
}
