"use client";

/* ============================================================
 * ANIMAX CLÁSICO · TARJETAS
 * Pósters, episodios del feed, hero cinematográfico y banners
 * de universo. Todo con esqueleto de carga, badges de idioma y
 * foco visible.
 * ============================================================ */

import { useRef, useState } from "react";
import type { EpisodioFeed, TarjetaAnime } from "./api";
import { esLatino, navegar } from "./api";
import { Imagen, Sello, Boton, EstadoVacio, Fila, FilaConFlechas, SCROLL_OCULTO } from "./nucleo";
import {
  IconoCorazon,
  IconoCorazonLleno,
  IconoPlay,
  IconoVisto,
} from "./iconos";
import { agregarFavorito, enFavoritos, quitarFavorito, estaVisto } from "./usuario";

/* ── Póster de anime (portada vertical 2:3) ── */
export function PosterAnime({
  tarjeta,
  progreso = 0,
  etiqueta,
  ancho = "w-[132px] sm:w-[150px]",
  prioridad = false,
  onClick,
}: {
  tarjeta: TarjetaAnime;
  progreso?: number;
  etiqueta?: string;
  ancho?: string;
  prioridad?: boolean;
  onClick?: () => void;
}) {
  const latino = esLatino(tarjeta.idioma);
  const keyVisto = `${tarjeta.slug}#1`;
  const visto = estaVisto(keyVisto);
  return (
    <button
      type="button"
      onClick={onClick ?? (() => navegar(`/anime/${encodeURIComponent(tarjeta.slug)}`))}
      aria-label={`Abrir ${tarjeta.titulo}`}
      className={`group relative shrink-0 snap-start overflow-hidden rounded-xl text-left transition-transform duration-200 hover:-translate-y-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFD400] focus-visible:ring-offset-2 focus-visible:ring-offset-[#060609] ${ancho}`}
    >
      <div className="relative aspect-[2/3] overflow-hidden rounded-xl border border-white/[0.06] bg-[#14141c]">
        <Imagen
          src={tarjeta.portada}
          alt={`Portada de ${tarjeta.titulo}`}
          className="h-full w-full"
          prioridad={prioridad}
        />
        {/* Degradé inferior */}
        <div className="absolute inset-x-0 bottom-0 h-2/5 bg-gradient-to-t from-[#060609]/95 to-transparent" />
        {/* Badges */}
        <div className="absolute left-1.5 top-1.5 flex flex-col gap-1">
          <Sello tono={latino ? "latino" : "sub"}>{latino ? "LATINO" : "SUB"}</Sello>
          {visto && <Sello tono="verde">VISTO</Sello>}
        </div>
        {etiqueta && (
          <span className="absolute right-1.5 top-1.5 rounded-md bg-[#060609]/85 px-1.5 py-0.5 text-[9px] font-black uppercase tracking-widest text-[#FFD400] backdrop-blur">
            {etiqueta}
          </span>
        )}
        {/* Título */}
        <p className="absolute inset-x-0 bottom-0 line-clamp-2 px-2 pb-2.5 pt-6 text-[11px] font-bold leading-snug text-white [display:-webkit-box]">
          {tarjeta.titulo}
        </p>
        {/* Barra de progreso */}
        {progreso > 0.01 && (
          <div className="absolute inset-x-0 bottom-0 h-[3px] bg-white/10">
            <div
              className="h-full bg-[#FFD400]"
              style={{ width: `${Math.min(100, progreso * 100)}%` }}
            />
          </div>
        )}
        {/* Play al hover (desktop) */}
        <div className="absolute inset-0 hidden items-center justify-center bg-[#060609]/40 opacity-0 transition-opacity duration-200 group-hover:opacity-100 sm:flex">
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[#FFD400] text-[#141005] shadow-[0_0_30px_rgba(255,212,0,0.5)]">
            <IconoPlay tamano={22} />
          </span>
        </div>
      </div>
    </button>
  );
}

/* ── Tarjeta de episodio del feed (horizontal) ── */
export function TarjetaEpisodio({ ep }: { ep: EpisodioFeed }) {
  const latino = ep.idioma.toLowerCase().includes("lat");
  return (
    <button
      type="button"
      onClick={() => navegar(`/ver/${encodeURIComponent(ep.slug)}/${ep.numero}`)}
      aria-label={`Ver ${ep.titulo} episodio ${ep.numero}`}
      className="group relative w-[248px] shrink-0 snap-start overflow-hidden rounded-xl border border-white/[0.06] bg-[#101018] text-left transition-all duration-200 hover:-translate-y-0.5 hover:border-[#FFD400]/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFD400]"
    >
      <div className="relative aspect-video overflow-hidden">
        <Imagen src={ep.portada} alt={`Portada de ${ep.titulo}`} className="h-full w-full" />
        <div className="absolute inset-0 bg-gradient-to-t from-[#060609]/80 via-transparent to-transparent" />
        <span className="absolute right-1.5 top-1.5 flex h-7 min-w-7 items-center justify-center rounded-lg bg-[#FFD400] px-1.5 text-[11px] font-black text-[#141005]">
          {ep.numero}
        </span>
        <div className="absolute left-1.5 top-1.5">
          <Sello tono={latino ? "latino" : "sub"}>{latino ? "LATINO" : "SUB"}</Sello>
        </div>
        <div className="absolute inset-0 flex items-center justify-center opacity-0 transition-opacity group-hover:opacity-100">
          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-[#FFD400]/95 text-[#141005]">
            <IconoPlay tamano={20} />
          </span>
        </div>
      </div>
      <div className="p-2.5">
        <p className="line-clamp-1 text-xs font-bold text-white">{ep.titulo}</p>
        <p className="mt-0.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
          {ep.nombreFuente} · recién salido
        </p>
      </div>
    </button>
  );
}

/* ── Botón de favorito flotante ── */
export function BotonFavorito({ tarjeta }: { tarjeta: TarjetaAnime }) {
  const [enLista, setEnLista] = useState(() => enFavoritos(tarjeta.slug));
  return (
    <Boton
      variante={enLista ? "solido" : "borde"}
      tam="sm"
      etiqueta={enLista ? `Quitar ${tarjeta.titulo} de mi lista` : `Añadir ${tarjeta.titulo} a mi lista`}
      onClick={() => {
        if (enLista) quitarFavorito(tarjeta.slug);
        else
          agregarFavorito({
            slug: tarjeta.slug,
            titulo: tarjeta.titulo,
            portada: tarjeta.portada,
            idioma: tarjeta.idioma,
            totalEpisodios: tarjeta.totalEpisodios,
            tipo: tarjeta.tipo,
            agregado: Date.now(),
          });
        setEnLista(!enLista);
      }}
    >
      {enLista ? <IconoCorazonLleno tamano={15} /> : <IconoCorazon tamano={15} />}
      {enLista ? "En mi lista" : "Mi lista"}
    </Boton>
  );
}

/* ── Hero cinematográfico del Inicio ── */
export function Hero({ tarjeta }: { tarjeta: TarjetaAnime }) {
  const [cargada, setCargada] = useState(false);
  const [estaEnLista, setEstaEnLista] = useState(() => enFavoritos(tarjeta.slug));
  const refFondo = useRef<HTMLDivElement>(null);
  const latino = esLatino(tarjeta.idioma);
  const srcSeguro = tarjeta.portada && /^https?:\/\//.test(tarjeta.portada)
    ? `/api/v1/imagen?url=${encodeURIComponent(tarjeta.portada)}`
    : tarjeta.portada;

  return (
    <section
      aria-label={`${tarjeta.titulo} · destacado`}
      className="relative overflow-hidden rounded-2xl border border-white/[0.06]"
    >
      {/* Fondo con blur */}
      <div ref={refFondo} className="absolute inset-0" aria-hidden>
        {srcSeguro && (
           
          <img
            src={srcSeguro}
            alt=""
            referrerPolicy="no-referrer"
            onLoad={() => setCargada(true)}
            className={`h-full w-full scale-110 object-cover blur-2xl saturate-[1.2] transition-opacity duration-700 ${cargada ? "opacity-80 sm:opacity-60" : "opacity-0"}`}
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-r from-[#060609]/95 via-[#060609]/60 to-[#060609]/20" />
        <div className="absolute inset-0 bg-gradient-to-t from-[#060609] via-transparent to-[#060609]/40" />
      </div>

      <div className="relative flex gap-4 p-4 sm:gap-6 sm:p-7">
        {/* Póster */}
        <div className="hidden w-[172px] shrink-0 sm:block">
          <div className="relative aspect-[2/3] overflow-hidden rounded-xl border border-white/10 shadow-[0_18px_50px_-12px_rgba(0,0,0,0.9)]">
            <Imagen src={tarjeta.portada} alt={`Portada de ${tarjeta.titulo}`} className="h-full w-full" prioridad />
          </div>
        </div>

        {/* Info */}
        <div className="flex min-w-0 flex-1 flex-col justify-end gap-2.5 py-2 sm:py-4">
          <div className="flex flex-wrap items-center gap-2">
            <Sello tono="acento">Destacado</Sello>
            <Sello tono={latino ? "latino" : "sub"}>{latino ? "LATINO" : "SUB"}</Sello>
            {tarjeta.puntuacion ? (
              <span className="text-[10px] font-black uppercase tracking-widest text-zinc-400">
                ★ {tarjeta.puntuacion.toFixed(1)}
              </span>
            ) : null}
          </div>
          <h1 className="line-clamp-2 text-2xl font-black uppercase leading-[0.95] tracking-tight text-white drop-shadow-lg sm:text-4xl">
            {tarjeta.titulo}
          </h1>
          {tarjeta.sinopsis && (
            <p className="line-clamp-2 max-w-xl text-xs leading-relaxed text-zinc-300/90 sm:line-clamp-3 sm:text-sm">
              {tarjeta.sinopsis}
            </p>
          )}
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            <Boton
              tam="lg"
              onClick={() =>
                navegar(`/ver/${encodeURIComponent(tarjeta.slug)}/1`)
              }
            >
              <IconoPlay tamano={17} /> Reproducir ep. 1
            </Boton>
            <Boton
              variante="borde"
              tam="lg"
              onClick={() => {
                if (estaEnLista) quitarFavorito(tarjeta.slug);
                else
                  agregarFavorito({
                    slug: tarjeta.slug,
                    titulo: tarjeta.titulo,
                    portada: tarjeta.portada,
                    idioma: tarjeta.idioma,
                    totalEpisodios: tarjeta.totalEpisodios,
                    tipo: tarjeta.tipo,
                    agregado: Date.now(),
                  });
                setEstaEnLista(!estaEnLista);
              }}
            >
              {estaEnLista ? <IconoCorazonLleno tamano={16} /> : <IconoCorazon tamano={16} />}
              {estaEnLista ? "En mi lista" : "Mi lista"}
            </Boton>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ── Tarjeta de universo / franquicia (banner horizontal) ── */
export function TarjetaFranquicia({
  id,
  nombre,
  descripcion,
  total,
  portada,
}: {
  id: string;
  nombre: string;
  descripcion: string;
  total: number;
  portada?: string;
}) {
  return (
    <button
      type="button"
      onClick={() => navegar(`/buscar?q=${encodeURIComponent(nombre)}`)}
      aria-label={`Explorar universo ${nombre}`}
      className="group relative h-[124px] w-[260px] shrink-0 snap-start overflow-hidden rounded-xl border border-white/[0.06] text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFD400] sm:h-[136px] sm:w-[290px]"
    >
      <Imagen src={portada} alt="" className="absolute inset-0 h-full w-full" />
      <div className="absolute inset-0 bg-gradient-to-t from-[#060609] via-[#060609]/55 to-transparent" />
      <div className="absolute inset-x-0 bottom-0 p-3">
        <p className="text-sm font-black uppercase italic tracking-wide text-[#FFD400] drop-shadow">
          {nombre}
        </p>
        <p className="mt-0.5 line-clamp-1 text-[10px] font-medium text-zinc-300/80">{descripcion}</p>
        <p className="mt-1 text-[9px] font-black uppercase tracking-[0.2em] text-zinc-500">
          {total} títulos · maratón completa
        </p>
      </div>
    </button>
  );
}

/* ── Fila de pósters con flechas en desktop ── */
export function FilaPosters({ tarjetas }: { tarjetas: TarjetaAnime[] }) {
  return (
    <FilaConFlechas>
      {tarjetas.map((t) => (
        <PosterAnime key={t.slug} tarjeta={t} />
      ))}
    </FilaConFlechas>
  );
}
