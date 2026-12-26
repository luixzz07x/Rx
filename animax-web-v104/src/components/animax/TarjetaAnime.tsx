"use client";

import { useRef } from "react";
import { BookOpen, Heart, Play, Star, Tv } from "lucide-react";
import { toast } from "sonner";
import { etiquetaIdioma, navegar, precalentarServidores, type AnimeCard, type EpisodioFeed } from "./api";
import { ImgPortada } from "./ImgPortada";
import { alternarFavorito, useUsuario } from "./usuario";

/* ============================================================
 * BADGE DE IDIOMA — LATINO emerald sólido y destacado (con brillo
 * suave); DUAL/SUB neutros para que el doblado sea el protagonista
 * ============================================================ */

export function BadgeIdioma({ idioma, className = "" }: { idioma: string; className?: string }) {
  const etiqueta = etiquetaIdioma(idioma);
  const base = `inline-flex h-5 items-center rounded px-1.5 text-[10px] font-bold tracking-wide shadow-sm ${className}`;
  if (etiqueta === "LATINO") {
    return (
      <span
        className={`${base} bg-emerald-500 text-black shadow-[0_0_8px_rgba(16,185,129,0.45)]`}
      >
        {etiqueta}
      </span>
    );
  }
  if (etiqueta === "DUAL") {
    return <span className={`${base} bg-zinc-700/95 text-zinc-100`}>{etiqueta}</span>;
  }
  // SUB (y resto): estilo outline — discreto, solo el borde delata el idioma
  return (
    <span className={`${base} border border-zinc-400/60 bg-zinc-950/60 text-zinc-300 backdrop-blur-sm`}>
      {etiqueta}
    </span>
  );
}

/* ============================================================
 * TARJETA ANIME
 * ============================================================ */

export function TarjetaAnime({
  card,
  onClick,
  rango,
}: {
  card: AnimeCard;
  onClick?: () => void;
  /** Posición en un ranking (Tendencias): dibuja el número estilo Top 10. */
  rango?: number;
}) {
  const usuario = useUsuario();
  const ir = onClick ?? (() => navegar(`/anime/${encodeURIComponent(card.slug)}`));
  // IDEA TURBO · PREFETCH AL HOVER: si el puntero se detiene 300 ms
  // sobre la tarjeta, el backend empieza a resolver SUS servidores en
  // background — al hacer clic la ficha abre con los streams ya
  // calientes (el «Reproducir» sale del caché RAM en < 5 ms).
  const hoverRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onEntrar = () => {
    if (hoverRef.current) clearTimeout(hoverRef.current);
    hoverRef.current = setTimeout(() => {
      if (card.fuentes.length > 0) precalentarServidores(card.slug, 1, true);
    }, 300);
  };
  const onSalir = () => {
    if (hoverRef.current) clearTimeout(hoverRef.current);
  };
  const esFavorito = Boolean(usuario.favoritos[card.slug]);
  const progreso = usuario.progreso[card.slug];
  const pctProgreso =
    progreso && progreso.duracion > 0
      ? Math.min(100, Math.max(0, Math.round((progreso.posicion / progreso.duracion) * 100)))
      : 0;
  // Ficha AniList sin fuente hispana: el backend busca fuentes
  // vivas on-demand al abrirla — la tarjeta lo comunica sin engañar.
  const sinFuente = card.disponible === false;
  const subtitulo =
    typeof card.episodioReciente === "number" && card.episodioReciente > 0
      ? `Ep ${card.episodioReciente}`
      : typeof card.totalEpisodios === "number" && card.totalEpisodios > 0
        ? `${card.totalEpisodios} eps`
        : (card.estado ?? "");

  const alternar = () => {
    const agregado = alternarFavorito({
      slug: card.slug,
      titulo: card.titulo,
      portada: card.portada,
      idioma: card.idioma,
      totalEpisodios: card.totalEpisodios,
      tipo: card.tipo,
    });
    if (agregado) toast.success("Añadido a tu lista");
    else toast.success("Quitado de tu lista");
  };

  return (
    <div className="group relative w-full" onMouseEnter={onEntrar} onMouseLeave={onSalir}>
      <button
        type="button"
        onClick={ir}
        aria-label={
          sinFuente
            ? `Ver ficha de ${card.titulo} (se buscarán fuentes al abrirla)`
            : `Ver ${card.titulo}${rango ? `, número ${rango} en tendencias` : ""}`
        }
        className="relative w-full overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900 text-left transition-all duration-200 hover:scale-[1.03] hover:border-red-800 hover:shadow-lg hover:shadow-red-950/40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-red-500"
      >
        <div className="relative aspect-[2/3] w-full overflow-hidden bg-zinc-800">
          <ImgPortada
            src={card.portada}
            alt={`Portada de ${card.titulo}`}
            loading="lazy"
            decoding="async"
            className="h-full w-full object-cover transition-opacity duration-300 group-hover:opacity-90"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-zinc-950/90 via-zinc-950/10 to-transparent" />
          {/* Número de ranking (estilo Top 10): gigante, translúcido, esquina
              inferior izquierda — el título se desplaza para no taparse */}
          {typeof rango === "number" && rango > 0 && (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute -bottom-2 -left-1 select-none text-6xl font-black leading-none tracking-tighter text-zinc-100/90 [text-shadow:_0_2px_12px_rgb(0_0_0_/_80%)]"
            >
              {rango}
            </span>
          )}
          <div className="absolute left-1.5 top-1.5 flex flex-wrap gap-1">
            {sinFuente ? (
              <span className="inline-flex h-5 items-center rounded bg-zinc-600/95 px-1.5 text-[10px] font-bold tracking-wide text-white shadow-sm">
                FICHA
              </span>
            ) : (
              <BadgeIdioma idioma={card.idioma} />
            )}
            {sinFuente && typeof card.puntuacion === "number" && (
              <span className="inline-flex h-5 items-center gap-0.5 rounded bg-amber-500/90 px-1.5 text-[10px] font-bold tracking-wide text-black shadow-sm">
                <Star className="h-3 w-3 fill-current" aria-hidden="true" />
                {Math.round(card.puntuacion)}
              </span>
            )}
            {card.tipo === "pelicula" && (
              <span className="inline-flex h-5 items-center rounded bg-red-600 px-1.5 text-[10px] font-bold tracking-wide text-white shadow-sm">
                PELÍCULA
              </span>
            )}
          </div>
          {subtitulo && (
            <span className="absolute right-1.5 top-10 inline-flex h-5 items-center gap-1 rounded bg-zinc-950/80 px-1.5 text-[10px] font-semibold text-zinc-200 backdrop-blur-sm">
              <Tv className="h-3 w-3" aria-hidden="true" />
              {subtitulo}
            </span>
          )}
          <div className="absolute inset-x-0 bottom-0 p-2">
            <p
              className={`line-clamp-2 text-xs font-semibold leading-tight text-zinc-50 drop-shadow-sm ${
                typeof rango === "number" && rango > 0 ? "pl-9" : ""
              }`}
            >
              {card.titulo}
            </p>
          </div>
          <div className="absolute inset-0 hidden items-center justify-center opacity-0 transition-opacity duration-200 group-hover:opacity-100 sm:flex">
            <span
              className={`flex h-11 w-11 items-center justify-center rounded-full text-white shadow-lg ${
                sinFuente ? "bg-zinc-700/90" : "bg-red-600/90"
              }`}
            >
              {sinFuente ? (
                <BookOpen className="h-5 w-5" aria-hidden="true" />
              ) : (
                <Play className="h-5 w-5 fill-current" aria-hidden="true" />
              )}
            </span>
          </div>
          {/* Barra "continuar viendo": 4px abajo, encima del degradado */}
          {progreso && (
            <div
              className="absolute inset-x-0 bottom-0 z-10 h-1 bg-zinc-950/70"
              role="progressbar"
              aria-label={`Progreso: ${pctProgreso}%`}
              aria-valuenow={pctProgreso}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <div className="h-full bg-red-600" style={{ width: `${pctProgreso}%` }} />
            </div>
          )}
        </div>
      </button>
      {/* Corazón de favorito: esquina superior derecha, sobre el degradado.
          Siempre visible en móvil; en desktop aparece al pasar el cursor. */}
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          alternar();
        }}
        aria-pressed={esFavorito}
        aria-label={
          esFavorito ? `Quitar ${card.titulo} de mi lista` : `Añadir ${card.titulo} a mi lista`
        }
        className={`absolute right-1.5 top-1.5 z-20 flex h-8 w-8 items-center justify-center rounded-full bg-zinc-950/80 backdrop-blur-sm opacity-100 transition-all duration-200 hover:scale-110 focus-visible:opacity-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-red-500 sm:opacity-0 sm:group-hover:opacity-100 ${
          esFavorito ? "text-red-500" : "text-zinc-400 hover:text-red-400"
        }`}
      >
        <Heart
          className={`h-4 w-4 ${esFavorito ? "fill-current" : ""}`}
          aria-hidden="true"
        />
      </button>
    </div>
  );
}

/* ============================================================
 * TARJETA EPISODIO (feed de últimos)
 * ============================================================ */

export function TarjetaEpisodio({ ep, onClick }: { ep: EpisodioFeed; onClick?: () => void }) {
  const ir = onClick ?? (() => navegar(`/ver/${encodeURIComponent(ep.slug)}/${ep.numero}`));
  return (
    <button
      type="button"
      onClick={ir}
      aria-label={`Ver episodio ${ep.numero} de ${ep.titulo}`}
      className="group relative w-full overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900 text-left transition-all duration-200 hover:scale-[1.03] hover:border-red-800 hover:shadow-lg hover:shadow-red-950/40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-red-500"
    >
      <div className="relative aspect-[2/3] w-full overflow-hidden bg-zinc-800">
        <ImgPortada
          src={ep.portada}
          alt={`Portada de ${ep.titulo}, episodio ${ep.numero}`}
          loading="lazy"
          decoding="async"
          className="h-full w-full object-cover transition-opacity duration-300 group-hover:opacity-90"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-zinc-950/90 via-zinc-950/20 to-transparent" />
        <span className="absolute left-1.5 top-1.5 inline-flex h-6 items-center rounded-md bg-red-600 px-2 text-xs font-bold text-white shadow-md">
          EP {ep.numero}
        </span>
        <div className="absolute left-1.5 bottom-1.5">
          <BadgeIdioma idioma={ep.idioma} />
        </div>
        <div className="absolute inset-x-0 bottom-0 p-2 pt-6">
          <p className="line-clamp-2 text-xs font-semibold leading-tight text-zinc-50 drop-shadow-sm">
            {ep.titulo}
          </p>
          <p className="mt-0.5 line-clamp-1 text-[10px] text-zinc-400">{ep.nombreFuente}</p>
        </div>
      </div>
    </button>
  );
}
