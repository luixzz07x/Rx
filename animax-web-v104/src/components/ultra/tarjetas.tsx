"use client";

/* ============================================================
 * ANIMAX CLÁSICO v11 · «LA SEÑAL» · TARJETAS
 * Posters, resultados de búsqueda y episodios del feed —
 * todo con cortes diagonales, sellos angulares y glow naranja.
 * ============================================================ */

import { motion } from "framer-motion";
import type { ReactNode } from "react";
import {
  esLatino,
  etiquetaIdioma,
  navegar,
  type EpisodioFeed,
  type TarjetaAnime,
} from "./api";
import { DEGRADADO_SENAL, FRANJAS_PELIGRO, corte } from "./estilo";
import { Imagen, Sello } from "./nucleo";
import { IconoCheque, IconoEpisodios, IconoEstrella, IconoPlay } from "./iconos";

/* ── Poster de anime (carruseles y grillas) ────────────── */

export function PosterAnime({
  tarjeta,
  ancho = "w-[132px] sm:w-[156px]",
  prioridad = false,
  progreso,
  etiqueta,
  onClick,
}: {
  tarjeta: TarjetaAnime;
  ancho?: string;
  prioridad?: boolean;
  /** 0-1: barra de progreso (continuar viendo) */
  progreso?: number;
  /** etiqueta extra (p. ej. «E12») */
  etiqueta?: string;
  onClick?: () => void;
}) {
  const t = tarjeta;
  return (
    <button
      type="button"
      onClick={onClick ?? (() => navegar(`/anime/${encodeURIComponent(t.slug)}`))}
      className={`group relative shrink-0 text-left focus-visible:outline-none ${ancho}`}
      aria-label={`${t.titulo} — abrir ficha`}
    >
      <div
        className="relative aspect-[2/3] overflow-hidden border border-white/10 bg-[#101012] transition-all duration-200 group-hover:border-[#FF3D00]/70 group-hover:shadow-[0_0_36px_-8px_rgba(255,61,0,0.65)]"
        style={{ clipPath: corte(16) }}
      >
        <Imagen
          src={t.portada}
          alt={t.titulo}
          className="h-full w-full transition-transform duration-300 group-hover:scale-105"
          cargando={prioridad ? "transparent" : "skeleton"}
        />
        {/* sellos */}
        <div className="absolute left-1.5 top-1.5 flex flex-col items-start gap-1">
          <Sello tono={esLatino(t.idioma) ? "senal" : "negro"}>{etiquetaIdioma(t.idioma)}</Sello>
          {t.puntuacion !== undefined && t.puntuacion >= 70 && (
            <Sello tono="negro" className="gap-0.5">
              <IconoEstrella tamano={9} /> {Math.round(t.puntuacion)}
            </Sello>
          )}
          {etiqueta && <Sello tono="borde">{etiqueta}</Sello>}
        </div>
        {/* play al hover */}
        <span
          aria-hidden
          className="absolute inset-0 flex items-center justify-center bg-black/55 opacity-0 transition-opacity duration-200 group-hover:opacity-100"
        >
          <span
            className="flex h-12 w-12 -skew-x-6 items-center justify-center bg-[#FF3D00] text-[#1A0500] shadow-[0_0_30px_rgba(255,61,0,0.8)]"
            style={{ clipPath: corte(12) }}
          >
            <IconoPlay tamano={20} className="skew-x-6" />
          </span>
        </span>
        {/* progreso */}
        {progreso !== undefined && progreso > 0 && (
          <span className="absolute inset-x-2 bottom-2 h-1.5 overflow-hidden bg-white/20" style={{ clipPath: corte(5) }}>
            <span
              className="block h-full"
              style={{ width: `${Math.min(100, progreso * 100)}%`, background: DEGRADADO_SENAL }}
            />
          </span>
        )}
        {/* franja inferior técnica */}
        <span
          aria-hidden
          className="absolute inset-x-0 bottom-0 h-1 opacity-0 transition-opacity group-hover:opacity-100"
          style={{ background: FRANJAS_PELIGRO }}
        />
      </div>
      <p className="mt-1.5 line-clamp-2 text-[12px] font-black uppercase italic leading-tight tracking-tight text-zinc-200 group-hover:text-white">
        {t.titulo}
      </p>
      <p className="text-[10px] font-bold uppercase tracking-wider text-zinc-600">
        {t.tipo === "pelicula" || t.formato === "MOVIE"
          ? "Película"
          : t.totalEpisodios
            ? `${t.totalEpisodios} eps`
            : t.anio
              ? String(t.anio)
              : "ANIMAX"}
      </p>
    </button>
  );
}

/* ── Episodio del feed (últimos) ──────────────────────── */

export function TarjetaEpisodio({ ep }: { ep: EpisodioFeed }) {
  return (
    <button
      type="button"
      onClick={() => navegar(`/ver/${encodeURIComponent(ep.slug)}/${ep.numero}`)}
      className="group w-[218px] shrink-0 text-left focus-visible:outline-none sm:w-[252px]"
      aria-label={`Ver ${ep.titulo} episodio ${ep.numero}`}
    >
      <div
        className="relative aspect-video overflow-hidden border border-white/10 bg-[#101012] transition-all group-hover:border-[#FF3D00]/70"
        style={{ clipPath: corte(14) }}
      >
        <Imagen src={ep.portada} alt={ep.titulo} className="h-full w-full opacity-90 transition-transform duration-300 group-hover:scale-105" />
        <div className="absolute inset-0 bg-gradient-to-t from-black/85 to-transparent" />
        <div className="absolute left-2 top-2 flex flex-col items-start gap-1">
          <Sello tono={esLatino(ep.idioma) ? "senal" : "negro"}>{etiquetaIdioma(ep.idioma)}</Sello>
        </div>
        <span
          className="absolute bottom-2 left-2 flex h-8 min-w-8 items-center justify-center px-1.5 text-[11px] font-black italic text-[#1A0500]"
          style={{ background: DEGRADADO_SENAL, clipPath: corte(7) }}
        >
          E{ep.numero}
        </span>
        <span className="absolute bottom-3 right-2 flex items-center gap-1 text-[9px] font-black uppercase tracking-widest text-white/85">
          <IconoPlay tamano={9} /> VER
        </span>
      </div>
      <p className="mt-1.5 line-clamp-1 text-[12px] font-black uppercase italic tracking-tight text-zinc-200 group-hover:text-white">
        {ep.titulo}
      </p>
      <p className="text-[10px] font-bold uppercase tracking-wider text-zinc-600">
        {ep.fecha
          ? new Date(ep.fecha).toLocaleDateString("es", { day: "numeric", month: "short" })
          : ep.nombreFuente}
      </p>
    </button>
  );
}

/* ── Resultado de búsqueda (horizontal) ────────────────── */

export function TarjetaResultado({ tarjeta }: { tarjeta: TarjetaAnime }) {
  const t = tarjeta;
  return (
    <button
      type="button"
      onClick={() => navegar(`/anime/${encodeURIComponent(t.slug)}`)}
      className="group flex w-full items-stretch gap-3 border border-white/8 bg-[#101012] p-2.5 text-left transition-all duration-150 hover:border-[#FF3D00]/60 hover:bg-[#141418] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF3D00]"
      style={{ clipPath: corte(14) }}
    >
      <div className="relative h-[104px] w-[72px] shrink-0 overflow-hidden" style={{ clipPath: corte(10) }}>
        <Imagen src={t.portada} alt={t.titulo} className="h-full w-full" />
      </div>
      <div className="flex min-w-0 flex-1 flex-col justify-between py-0.5">
        <div className="min-w-0 space-y-1">
          <p className="truncate text-sm font-black uppercase italic tracking-tight text-white group-hover:text-[#FF8A4D]">
            {t.titulo}
          </p>
          {t.sinopsis && <p className="line-clamp-2 text-[11px] leading-snug text-zinc-500">{t.sinopsis}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Sello tono={esLatino(t.idioma) ? "senal" : "negro"}>{etiquetaIdioma(t.idioma)}</Sello>
          {t.totalEpisodios ? <Sello tono="borde">{t.totalEpisodios} eps</Sello> : null}
          {t.anio ? <Sello tono="borde">{t.anio}</Sello> : null}
          {t.puntuacion !== undefined && (
            <Sello tono="borde" className="gap-0.5">
              <IconoEstrella tamano={9} /> {Math.round(t.puntuacion)}
            </Sello>
          )}
          {t.disponible === false && <Sello tono="rojo">buscar fuentes</Sello>}
        </div>
      </div>
    </button>
  );
}

/* ── Botón favorito (corazón → corte) ─────────────────── */

export function BotonFavorito({
  activo,
  onClick,
  etiqueta,
}: {
  activo: boolean;
  onClick: () => void;
  etiqueta?: string;
}) {
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      aria-label={etiqueta ?? (activo ? "Quitar de Mi lista" : "Agregar a Mi lista")}
      aria-pressed={activo}
      className={`flex h-10 w-10 items-center justify-center transition-all active:scale-90 ${
        activo ? "bg-[#FF3D00] text-[#1A0500]" : "bg-black/70 text-zinc-300 hover:text-[#FF3D00]"
      }`}
      style={{ clipPath: corte(10) }}
    >
      <IconoCheque tamano={18} />
    </button>
  );
}

/* ── Acción de sección («Ver todo») ────────────────────── */

export function AccionSeccion({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="shrink-0 text-[11px] font-black uppercase italic tracking-widest text-[#FF8A4D] transition-colors hover:text-[#FF3D00]"
    >
      {children} »
    </button>
  );
}

/* ── Fila horizontal con scroll (carrusel) ─────────────── */

export function Carrusel({ children }: { children: ReactNode }) {
  return (
    <div className={`flex gap-3 overflow-x-auto pb-2 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden`}>
      {children}
    </div>
  );
}

/* ── Entrada animada (stagger) ─────────────────────────── */

export function EntradaAnimada({
  delay = 0,
  children,
  className = "",
}: {
  delay?: number;
  children: ReactNode;
  className?: string;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, x: -14, skewX: -3 }}
      animate={{ opacity: 1, x: 0, skewX: 0 }}
      transition={{ duration: 0.3, delay, ease: [0.22, 1, 0.36, 1] }}
      className={className}
    >
      {children}
    </motion.div>
  );
}
