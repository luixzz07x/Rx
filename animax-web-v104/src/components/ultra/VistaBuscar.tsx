"use client";

/* ============================================================
 * ANIMAX CLÁSICO v11 · VISTA BUSCAR (desde cero)
 * UltraSearch de dos rondas (la lista se engorda sola), chips
 * angulares de recientes y géneros, ronda IA de respaldo.
 * ============================================================ */

import { useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import { navegar, useBuscarUltra, useGeneros, useIABuscar } from "./api";
import { borrarBusquedas, registrarBusqueda, useUsuario } from "./usuario";
import { BotonAng, BotonCorte, EstadoVacio, EsqueletoLineas, Sello } from "./nucleo";
import { TarjetaResultado } from "./tarjetas";
import { DEGRADADO_SENAL, FRANJAS_PELIGRO, corte } from "./estilo";
import {
  IconoBuscar,
  IconoChispa,
  IconoFlechaAtras,
  IconoX,
} from "./iconos";

const GENEROS_BASE = [
  "Acción",
  "Drama",
  "Romance",
  "Comedia",
  "Fantasía",
  "Aventura",
  "Misterio",
  "Ciencia ficción",
];

export function VistaBuscar({ qInicial }: { qInicial?: string }) {
  const [texto, setTexto] = useState(qInicial ?? "");
  const [consulta, setConsulta] = useState(qInicial ?? "");
  const inputRef = useRef<HTMLInputElement>(null);
  const usuario = useUsuario();

  const ultra = useBuscarUltra(consulta);

  const lanzar = (valor: string) => {
    const limpio = valor.trim();
    if (limpio.length < 2) return;
    registrarBusqueda(limpio);
    setConsulta(limpio);
    if (limpio !== texto) setTexto(limpio);
    inputRef.current?.blur();
  };

  const masResultados = ultra.ronda === 2 && ultra.ultraCargando === false;

  return (
    <div className="space-y-8">
      {/* Barra de búsqueda */}
      <div className="flex items-center gap-3">
        <BotonCorte etiqueta="Volver" onClick={() => navegar("/")}>
          <IconoFlechaAtras tamano={18} />
        </BotonCorte>
        <form
          className="relative flex-1"
          onSubmit={(e) => {
            e.preventDefault();
            lanzar(texto);
          }}
          role="search"
        >
          <div
            className="flex h-14 items-center gap-3 border border-white/10 bg-[#101012] pl-5 pr-2 transition-all focus-within:border-[#FF3D00]/70"
            style={{ clipPath: corte(16) }}
          >
            <span className="text-[#FF3D00]">
              <IconoBuscar tamano={20} />
            </span>
            <input
              ref={inputRef}
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              placeholder="Busca anime, películas o series…"
              aria-label="Buscar"
              enterKeyHint="search"
              className="min-w-0 flex-1 bg-transparent text-sm font-bold italic text-zinc-100 placeholder:text-zinc-600 focus:outline-none"
            />
            {texto && (
              <BotonCorte
                etiqueta="Limpiar búsqueda"
                className="h-9 w-9"
                onClick={() => {
                  setTexto("");
                  setConsulta("");
                  inputRef.current?.focus();
                }}
              >
                <IconoX tamano={15} />
              </BotonCorte>
            )}
          </div>
        </form>
      </div>

      {!consulta && (
        <>
          {/* Estado inicial */}
          <div className="border border-white/8 bg-[#101012]/70 p-5" style={{ clipPath: corte(18) }}>
            <p className="text-sm font-black uppercase italic tracking-tight text-zinc-300">
              Busca en todas las fuentes a la vez
            </p>
            <p className="mt-1 text-xs leading-relaxed text-zinc-500">
              El <b className="text-[#FF3D00]">UltraSearch</b> lanza dos rondas: la primera trae lo
              inmediato en milisegundos y la ultraronda sondea TODO el pool de fuentes — la lista
              se engorda sola.
            </p>
          </div>

          {/* Recientes */}
          {usuario.busquedas.length > 0 && (
            <section className="space-y-3" aria-label="Búsquedas recientes">
              <div className="flex items-center justify-between">
                <h2 className="flex items-center gap-3 text-sm font-black uppercase italic tracking-widest text-white">
                  <span className="h-5 w-1.5 -skew-x-12 bg-[#FF3D00]" aria-hidden />
                  Búsquedas recientes
                </h2>
                <BotonAng variante="superficie" tam="sm" onClick={() => borrarBusquedas()}>
                  BORRAR
                </BotonAng>
              </div>
              <div className="flex flex-wrap gap-2">
                {usuario.busquedas.map((b) => (
                  <button
                    key={b}
                    type="button"
                    onClick={() => lanzar(b)}
                    className="flex min-h-10 items-center gap-2 border border-white/12 bg-[#101012] px-4 text-xs font-black italic text-zinc-300 transition-all hover:border-[#FF3D00]/60 hover:text-[#FF3D00]"
                    style={{ clipPath: corte(9) }}
                  >
                    <span className="h-1.5 w-1.5 -skew-x-12 bg-[#FF3D00]/70" />
                    {b}
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* Géneros */}
          <GenerosChips />
        </>
      )}

      {consulta && (
        <>
          {/* Chip de estado UltraSearch */}
          <div className="flex flex-wrap items-center gap-2">
            {ultra.cargando ? (
              <Sello tono="borde" className="min-h-9 gap-2 px-4 text-[10px]">
                <span className="h-3 w-3 animate-spin rounded-full border-2 border-white/20 border-t-[#FF3D00]" />
                RONDA 1 · BUSCANDO EN LAS FUENTES ACTIVAS…
              </Sello>
            ) : (
              <Sello tono={ultra.ronda === 2 ? "senal" : "borde"} className="min-h-9 gap-2 px-4 text-[10px]">
                <IconoChispa tamano={12} />
                {ultra.ronda === 2
                  ? `ULTRASEARCH · ${ultra.resultados.length} RESULTADOS`
                  : "ULTRASEARCH · RESULTADOS LISTOS"}
              </Sello>
            )}
            {ultra.ultraCargando && (
              <motion.span
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                className="flex min-h-9 items-center gap-2 border border-[#FF3D00]/45 bg-[#FF3D00]/10 px-4 text-[10px] font-black uppercase italic tracking-wider text-[#FF3D00]"
                style={{ clipPath: corte(9) }}
              >
                <span className="h-3 w-3 animate-spin rounded-full border-2 border-[#FF3D00]/30 border-t-[#FF3D00]" />
                ULTRARONDA /// SONDEANDO TODO EL POOL…
              </motion.span>
            )}
            {masResultados && (
              <span className="text-[10px] font-black uppercase tracking-wider text-zinc-500">
                El pool completo ya contestó
              </span>
            )}
          </div>

          {/* Resultados */}
          {ultra.cargando ? (
            <div className="space-y-3">
              {Array.from({ length: 5 }, (_, i) => (
                <div key={i} className="flex gap-4 bg-[#141418] p-3" style={{ clipPath: corte(14) }}>
                  <div className="h-[126px] w-[84px] shrink-0 animate-pulse bg-[#191919]" />
                  <div className="flex-1 space-y-3 pt-2">
                    <EsqueletoLineas n={3} />
                  </div>
                </div>
              ))}
            </div>
          ) : ultra.error ? (
            <EstadoVacio
              titulo="La búsqueda falló"
              texto="La señal se cortó un momento. Reintenta: el mega responde en segundos."
              accion={
                <BotonAng variante="senal" onClick={ultra.refetch}>
                  REINTENTAR
                </BotonAng>
              }
            />
          ) : ultra.resultados.length === 0 ? (
            <SinResultados q={consulta} onIA={() => lanzar(consulta)} />
          ) : (
            <motion.div layout className="space-y-3">
              {ultra.resultados.map((t) => (
                <motion.div
                  key={`${t.slug}-${t.anilistId ?? ""}`}
                  layout
                  initial={{ opacity: 0, x: -14 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ duration: 0.25 }}
                >
                  <TarjetaResultado tarjeta={t} />
                </motion.div>
              ))}
            </motion.div>
          )}
        </>
      )}
    </div>
  );
}

function GenerosChips() {
  const generos = useGeneros();
  const lista = useMemo(() => {
    if (generos.data?.generos?.length) return generos.data.generos.slice(0, 12);
    return GENEROS_BASE.map((nombre) => ({ nombre, total: 0 }));
  }, [generos.data]);
  return (
    <section className="space-y-3" aria-label="Explorar por género">
      <h2 className="flex items-center gap-3 text-sm font-black uppercase italic tracking-widest text-white">
        <span className="h-5 w-1.5 -skew-x-12 bg-[#FF3D00]" aria-hidden />
        Explorar por género
      </h2>
      <div className="flex flex-wrap gap-2">
        {lista.map((g) => (
          <button
            key={g.nombre}
            type="button"
            onClick={() => navegar(`/genero/${encodeURIComponent(g.nombre)}`)}
            className="flex min-h-10 items-center gap-2 border border-white/12 bg-[#101012] px-4 text-xs font-black italic text-zinc-300 transition-all hover:border-[#FF3D00]/60 hover:text-[#FF3D00]"
            style={{ clipPath: corte(9) }}
          >
            <span className="h-1.5 w-1.5 -skew-x-12 bg-zinc-600" />
            {g.nombre}
            {g.total > 0 && <span className="text-[10px] text-zinc-600">{g.total}</span>}
          </button>
        ))}
      </div>
    </section>
  );
}

/** Sin resultados: búsqueda con IA (el "cerebro"). */
function SinResultados({ q, onIA }: { q: string; onIA: () => void }) {
  const ia = useIABuscar(q);
  return (
    <div className="space-y-4">
      <div
        className="flex flex-col items-center gap-4 border border-dashed border-white/12 bg-[#101012]/70 px-6 py-10 text-center"
        style={{ clipPath: corte(22) }}
      >
        <div
          className="flex h-16 w-16 items-center justify-center text-[#FF3D00]"
          style={{ background: FRANJAS_PELIGRO, clipPath: corte(16) }}
        >
          <IconoBuscar tamano={26} />
        </div>
        <div>
          <p className="text-base font-black uppercase italic text-zinc-100">Ninguna fuente tuvo «{q}»</p>
          <p className="mx-auto mt-1 max-w-md text-sm leading-relaxed text-zinc-500">
            Puede que las fuentes estén dormidas o el título sea muy nuevo. La búsqueda con IA
            interpreta lo que quieres ver y lo encuentra por descripción.
          </p>
        </div>
        {ia.isFetching ? (
          <Sello tono="borde" className="min-h-10 gap-2 px-5">
            <span className="h-3 w-3 animate-spin rounded-full border-2 border-white/20 border-t-[#FF3D00]" />
            LA IA ESTÁ PENSANDO…
          </Sello>
        ) : (
          <BotonAng variante="senal" onClick={onIA} className="px-8">
            <IconoChispa tamano={15} /> REINTENTAR CON LA RONDA IA
          </BotonAng>
        )}
      </div>
      {ia.data?.resultados?.length ? (
        <div className="space-y-3">
          <p
            className="px-3 py-2 text-xs font-black uppercase italic tracking-wider text-[#1A0500]"
            style={{ background: DEGRADADO_SENAL, clipPath: corte(8) }}
          >
            La IA entendió: «{ia.data.interpretacion}»
          </p>
          {ia.data.resultados.map((t) => (
            <TarjetaResultado key={t.slug} tarjeta={t} />
          ))}
        </div>
      ) : null}
    </div>
  );
}
