"use client";

/* ============================================================
 * ANIMAX CLÁSICO · VISTA MI LISTA
 * Favoritos guardados localmente, con búsqueda interna y
 * acción rápida de continuar.
 * ============================================================ */

import { useMemo, useState } from "react";
import { esLatino, navegar } from "./api";
import { borrarBusquedas, useUsuario } from "./usuario";
import { Boton, EstadoVacio, Sello, Seccion } from "./nucleo";
import { PosterAnime } from "./tarjetas";
import { IconoBuscar, IconoMiLista } from "./iconos";

export function VistaMiLista() {
  const usuario = useUsuario();
  const [filtro, setFiltro] = useState("");

  const favoritos = useMemo(() => {
    const lista = Object.values(usuario.favoritos).sort((a, b) => b.agregado - a.agregado);
    if (!filtro.trim()) return lista;
    const q = filtro.trim().toLowerCase();
    return lista.filter((f) => f.titulo.toLowerCase().includes(q));
  }, [usuario.favoritos, filtro]);

  const continuar = useMemo(
    () => Object.values(usuario.progreso).sort((a, b) => b.actualizado - a.actualizado).slice(0, 10),
    [usuario.progreso]
  );

  return (
    <div className="space-y-8">
      <h1 className="flex items-center gap-2.5 text-lg font-black uppercase tracking-[0.2em] text-white">
        <span className="inline-block h-5 w-1 rounded-full bg-[#FFD400]" aria-hidden />
        Mi lista
      </h1>

      {/* Continuar viendo */}
      {continuar.length > 0 && (
        <Seccion titulo="Continuar viendo">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {continuar.map((p) => (
              <button
                key={p.slug}
                type="button"
                onClick={() => navegar(`/ver/${encodeURIComponent(p.slug)}/${p.ep}`)}
                aria-label={`Continuar ${p.titulo} episodio ${p.ep}`}
                className="group flex items-center gap-3 rounded-2xl border border-white/[0.07] bg-[#101018] p-2.5 text-left transition-all hover:border-[#FFD400]/40 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFD400]"
              >
                <img
                  src={p.portada ? `/api/v1/imagen?url=${encodeURIComponent(p.portada)}` : ""}
                  alt=""
                  referrerPolicy="no-referrer"
                  loading="lazy"
                  className="h-16 w-11 shrink-0 rounded-lg object-cover"
                />
                <div className="min-w-0 flex-1">
                  <p className="line-clamp-2 text-xs font-bold text-white">{p.titulo}</p>
                  <p className="mt-1 text-[10px] font-black uppercase tracking-widest text-[#FFD400]">
                    E{p.ep}
                    <span className="ml-1.5 text-zinc-500">
                      {p.duracion > 0 ? `${Math.round((p.posicion / p.duracion) * 100)}%` : ""}
                    </span>
                  </p>
                  {p.duracion > 0 && (
                    <div className="mt-1.5 h-[3px] overflow-hidden rounded-full bg-white/10">
                      <div
                        className="h-full bg-[#FFD400]"
                        style={{ width: `${Math.min(100, (p.posicion / p.duracion) * 100)}%` }}
                      />
                    </div>
                  )}
                </div>
              </button>
            ))}
          </div>
        </Seccion>
      )}

      {/* Favoritos */}
      <Seccion
        titulo={`Favoritos (${favoritos.length})`}
        accion={
          favoritos.length > 4 ? (
            <div className="relative">
              <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-600">
                <IconoBuscar tamano={14} />
              </span>
              <input
                value={filtro}
                onChange={(e) => setFiltro(e.target.value)}
                placeholder="Filtrar…"
                aria-label="Filtrar favoritos"
                className="h-8 w-32 rounded-full border border-white/10 bg-[#101018] pl-7 pr-3 text-[11px] font-medium text-white placeholder:text-zinc-600 focus:border-[#FFD400]/50 focus:outline-none sm:w-44"
              />
            </div>
          ) : undefined
        }
      >
        {favoritos.length === 0 ? (
          <EstadoVacio
            icono={<IconoMiLista tamano={30} />}
            titulo={filtro ? "Nada coincide con el filtro" : "Tu lista está vacía"}
            texto={
              filtro
                ? "Prueba con otra palabra."
                : "Toca «Mi lista» en cualquier ficha de anime para guardarlo aquí."
            }
            accion={
              !filtro ? (
                <Boton variante="borde" tam="sm" onClick={() => navegar("/buscar")}>
                  Buscar anime
                </Boton>
              ) : undefined
            }
          />
        ) : (
          <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6">
            {favoritos.map((f) => (
              <PosterAnime
                key={f.slug}
                tarjeta={{
                  titulo: f.titulo,
                  slug: f.slug,
                  portada: f.portada,
                  generos: [],
                  idioma: f.idioma as "latino" | "sub" | "dual",
                  fuentes: [],
                  totalEpisodios: f.totalEpisodios,
                  tipo: f.tipo,
                }}
                ancho="w-full"
              />
            ))}
          </div>
        )}
      </Seccion>

      {/* Búsquedas recientes */}
      {usuario.busquedas.length > 0 && (
        <Seccion
          titulo="Búsquedas recientes"
          accion={
            <button
              type="button"
              onClick={() => borrarBusquedas()}
              className="text-[10px] font-black uppercase tracking-widest text-zinc-600 transition-colors hover:text-[#FF3D5A]"
            >
              Borrar
            </button>
          }
        >
          <div className="flex flex-wrap gap-2">
            {usuario.busquedas.slice(0, 12).map((b) => (
              <button
                key={b}
                type="button"
                onClick={() => navegar(`/buscar?q=${encodeURIComponent(b)}`)}
                className="min-h-9 rounded-full border border-white/10 bg-[#101018] px-3.5 text-[10px] font-black uppercase tracking-widest text-zinc-400 transition-all hover:border-[#FFD400]/50 hover:text-[#FFD400] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFD400]"
              >
                {b}
              </button>
            ))}
          </div>
        </Seccion>
      )}
    </div>
  );
}
