"use client";

/* ============================================================
 * ANIMAX CLÁSICO v11 · VISTA MI LISTA (desde cero)
 * Continuar viendo + favoritos + medalla de episodios vistos.
 * ============================================================ */

import { useMemo } from "react";
import { toast } from "sonner";
import { navegar, type TarjetaAnime } from "./api";
import { borrarProgreso, useUsuario } from "./usuario";
import { BarraSenal, BotonCorte, BotonAng, EstadoVacio, Seccion } from "./nucleo";
import { Carrusel, PosterAnime } from "./tarjetas";
import { DEGRADADO_SENAL, FRANJAS_PELIGRO, REJILLA_SENAL, corte } from "./estilo";
import { IconoMiLista, IconoPapelera, IconoPlay, IconoRefrescar } from "./iconos";

export function VistaMiLista() {
  const usuario = useUsuario();

  const continuar = useMemo(
    () =>
      Object.values(usuario.progreso)
        .sort((a, b) => b.actualizado - a.actualizado)
        .slice(0, 12),
    [usuario.progreso]
  );

  const favoritos = useMemo(
    () =>
      Object.values(usuario.favoritos)
        .sort((a, b) => b.agregado - a.agregado)
        .map<TarjetaAnime>((f) => ({
          titulo: f.titulo,
          slug: f.slug,
          portada: f.portada,
          generos: [],
          idioma: f.idioma as TarjetaAnime["idioma"],
          fuentes: [],
          totalEpisodios: f.totalEpisodios,
          tipo: f.tipo,
        })),
    [usuario.favoritos]
  );

  const vistos = Object.keys(usuario.vistos).length;

  return (
    <div className="space-y-9">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1
            className="text-2xl font-black uppercase italic tracking-tighter text-white sm:text-3xl"
            style={{ textShadow: "2.5px 2.5px 0 rgba(255,61,0,0.4)" }}
          >
            Mi lista
          </h1>
          <p className="mt-1 text-xs font-bold uppercase tracking-wider text-zinc-500">
            {favoritos.length} animes guardados /// {vistos} episodios vistos
          </p>
        </div>
        {/* Medalla de vistos */}
        <div
          className="flex h-16 w-16 shrink-0 items-center justify-center border-2 border-[#FF3D00]/50"
          style={{ background: REJILLA_SENAL, clipPath: corte(16) }}
        >
          <div className="text-center leading-none">
            <p className="text-lg font-black italic text-[#FF3D00]">{vistos}</p>
            <p className="text-[8px] font-black uppercase tracking-wider text-zinc-500">vistos</p>
          </div>
        </div>
      </div>

      {/* Continuar viendo */}
      {continuar.length > 0 && (
        <Seccion
          titulo="Continuar viendo"
          subtitulo="Tus episodios en curso"
          accion={
            <BotonCorte
              etiqueta="Borrar progreso"
              className="h-8 w-8"
              onClick={() => {
                continuar.forEach((c) => borrarProgreso(c.slug));
                toast("Progreso borrado");
              }}
            >
              <IconoPapelera tamano={14} />
            </BotonCorte>
          }
        >
          <Carrusel>
            {continuar.map((p) => (
              <div key={p.slug} className="w-[104px] shrink-0 snap-start sm:w-[146px]">
                <button
                  type="button"
                  onClick={() => navegar(`/ver/${encodeURIComponent(p.slug)}/${p.ep}`)}
                  className="group block w-full text-left focus-visible:outline-none"
                  aria-label={`Continuar ${p.titulo} episodio ${p.ep}`}
                >
                  <div
                    className="relative aspect-[2/3] overflow-hidden border border-white/8 bg-[#141418] transition-all group-hover:border-[#FF3D00]/60"
                    style={{ clipPath: corte(14) }}
                  >
                    { }
                    <img
                      src={p.portada}
                      alt={`Portada de ${p.titulo}`}
                      loading="lazy"
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                      onError={(e) => {
                        (e.currentTarget as HTMLImageElement).style.opacity = "0.2";
                      }}
                    />
                    <div className="absolute inset-0 flex items-center justify-center bg-black/45 opacity-0 transition-opacity group-hover:opacity-100">
                      <span
                        className="flex h-11 w-11 -skew-x-6 items-center justify-center text-[#1A0500]"
                        style={{ background: DEGRADADO_SENAL, clipPath: corte(11) }}
                      >
                        <IconoPlay tamano={20} className="skew-x-6" />
                      </span>
                    </div>
                    <div className="absolute inset-x-1.5 bottom-1.5">
                      <BarraSenal valor={p.duracion > 0 ? p.posicion / p.duracion : 0} />
                    </div>
                  </div>
                  <p className="mt-2 line-clamp-2 text-[11px] font-black italic leading-tight text-zinc-200 sm:text-xs">
                    {p.titulo}
                  </p>
                  <span
                    className="mt-1 inline-flex bg-black/60 px-2 py-0.5 text-[9px] font-black uppercase tracking-wider text-zinc-400"
                    style={{ clipPath: corte(5) }}
                  >
                    E{p.ep}
                    {p.posicion > 0 && p.duracion > 0
                      ? ` · ${Math.round((p.posicion / p.duracion) * 100)}%`
                      : ""}
                  </span>
                </button>
              </div>
            ))}
          </Carrusel>
        </Seccion>
      )}

      {/* Favoritos */}
      <Seccion titulo="Favoritos" subtitulo="Tu colección personal">
        {favoritos.length === 0 ? (
          <EstadoVacio
            icono={<IconoMiLista tamano={26} />}
            titulo="Tu lista está vacía"
            texto="Guarda cualquier ficha con el botón MI LISTA. Se guarda en tu dispositivo, sin cuenta."
            accion={
              <BotonAng variante="senal" onClick={() => navegar("/buscar")} className="px-8">
                BUSCAR ANIME
              </BotonAng>
            }
          />
        ) : (
          <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6">
            {favoritos.map((t) => (
              <PosterAnime key={t.slug} tarjeta={t} ancho="w-full" />
            ))}
          </div>
        )}
      </Seccion>

      {/* Nota de privacidad */}
      <div
        className="flex items-start gap-4 border border-white/8 bg-[#101012] p-5"
        style={{ clipPath: corte(18) }}
      >
        <span
          className="flex h-11 w-11 shrink-0 items-center justify-center text-[#FF3D00]"
          style={{ background: FRANJAS_PELIGRO, clipPath: corte(11) }}
        >
          <IconoRefrescar tamano={20} />
        </span>
        <p className="text-xs leading-relaxed text-zinc-500">
          Todo se guarda <b className="text-zinc-300">solo en tu navegador</b>: sin cuentas, sin
          nube, sin rastreo. Si borras los datos del navegador, tu lista se reinicia.
        </p>
      </div>
    </div>
  );
}
