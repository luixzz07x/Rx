"use client";

import { useEffect, useState } from "react";
import { Bell, BellRing, Building2, Calendar, Check, Clapperboard, Heart, Languages, Layers, Play, PlayCircle, RotateCw, Star } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { navegar, precalentarCarrera, precalentarServidores, useAnime, useCatalogo, usePrefetchServidores, useUltimos } from "./api";
import { BadgeIdioma, TarjetaAnime } from "./TarjetaAnime";
import { ImgPortada } from "./ImgPortada";
import { ErrorEstado, SkeletonDetalle, CLASE_SCROLL } from "./Estados";
import { alternarFavorito, aplicarPreferenciaIdioma, contarVistos, episodioVisto, useUsuario } from "./usuario";
import type { TemporadaRef } from "./api";

/* ============================================================
 * VISTA ANIME — detalle + episodios + prefetch de servidores
 * ============================================================ */

/** v2 · tamaño del bloque de paginación de episodios (series largas). */
const TAMANO_BLOQUE = 100;

export function VistaAnime({ slug }: { slug: string }) {
  const anime = useAnime(slug);
  const prefetchServidores = usePrefetchServidores();
  const usuario = useUsuario();
  // v2 · bloque de paginación de episodios (hooks SIEMPRE antes de returns)
  const [bloque, setBloque] = useState(0);

  const detalle = anime.data;
  const fuentes = detalle?.fuentes ?? [];

  // Ficha AniList sin fuente hispana (aún): la ficha oficial se
  // muestra igual y el backend re-busca fuentes on-demand.
  const sinFuentes = (detalle?.fuentes?.length ?? 0) === 0;

  // Fuente activa 100% AUTOMÁTICA (modelo "todo en 1 página"): el
  // usuario nunca elige — se prefiere audio LATINO/DUAL y si no, la
  // fuente que coincide con este detalle. El reproductor resuelve el
  // video entre todas las fuentes por sí solo.
  const esLatinosa = (f: (typeof fuentes)[number]) =>
    f.idioma === "latino" || f.idioma === "dual";
  const idxLatino = fuentes.findIndex(esLatinosa);
  const fuenteIdx = detalle
    ? Math.max(
        0,
        idxLatino >= 0 ? idxLatino : fuentes.findIndex((f) => f.slugLocal === detalle.slug)
      )
    : 0;

  const fuenteActiva = fuentes[fuenteIdx];
  // Slug global con prefijo de fuente: "{fuente}~{slugLocal}" (resuelve el backend)
  const slugNav = fuenteActiva ? `${fuenteActiva.fuente}~${fuenteActiva.slugLocal}` : slug;

  // Prefetch en background: el servidor cachea 6 h, así el episodio 1
  // ya está caliente cuando el usuario pulse reproducir. Con fuente
  // resuelta se prefiere SU slug (el anilist: no tiene servidores).
  // TURBO: además se pide al backend que RESUELVA los servidores ya
  // (precalentar) — así el "Reproducir" sale del caché RAM (< 5 ms).
  const slugPrefetch = fuenteActiva ? slugNav : slug;
  useEffect(() => {
    prefetchServidores(slugPrefetch, 1);
    // Precalienta el episodio 1 y el SIGUIENTE al último visto
    // ("seguir viendo" al instante).
    precalentarServidores(slugPrefetch, 1);
    // RESOLUCIÓN ESPECULATIVA (motor de carrera): mientras el usuario
    // lee la ficha, la carrera del ep 1 y el siguiente YA se corrió —
    // al pulsar Reproducir el ganador sale del caché (~0 ms).
    const siguienteEp = (usuario.progreso[slug]?.ep ?? 0) + 1;
    precalentarCarrera(slugPrefetch, [1]);
    if (siguienteEp > 1) {
      precalentarServidores(slugPrefetch, siguienteEp);
      precalentarCarrera(slugPrefetch, [siguienteEp]);
    }
     
  }, [slugPrefetch, slug]);

  // v2 · al cargar el detalle, abre la LISTA de episodios en el bloque
  // donde va el usuario (último visto + 1), no siempre en el 1–100.
  // Sin efectos: ajuste de estado durante el render (patrón oficial
  // de React para reiniciar estado cuando cambian props/datos).
  const epGuardado = usuario.progreso[slug]?.ep ?? 0;
  const claveProgreso = detalle ? `${detalle.slug}:${epGuardado}` : "";
  const [claveBloque, setClaveBloque] = useState(claveProgreso);
  if (claveProgreso && claveProgreso !== claveBloque) {
    setClaveBloque(claveProgreso);
    if (epGuardado >= 1) setBloque(Math.floor(epGuardado / TAMANO_BLOQUE));
  }

  // AVISO "Avisarme en latino" (idea 31): estado consultado al backend
  // (tabla AvisoLatino). Hooks ANTES de los returns condicionales.
  const slugDetalle = detalle?.slug ?? "";
  const [aviso, setAviso] = useState<{ suscrito: boolean; notificado: boolean } | null>(null);
  useEffect(() => {
    if (!slugDetalle) return;
    let viva = true;
    fetch(`/api/v1/doblaje?slug=${encodeURIComponent(slugDetalle)}`)
      .then((r) => r.json())
      .then((j: { ok?: boolean; data?: { suscrito: boolean; notificado: boolean } }) => {
        if (viva && j.ok && j.data) setAviso(j.data);
      })
      .catch(() => undefined);
    return () => {
      viva = false;
    };
  }, [slugDetalle]);

  if (anime.isLoading) {
    return <SkeletonDetalle />;
  }

  if (anime.isError || !detalle) {
    return (
      <ErrorEstado
        mensaje={
          anime.error instanceof Error
            ? anime.error.message
            : "No se pudo cargar el detalle de este anime."
        }
        onReintentar={() => void anime.refetch()}
      />
    );
  }

  const episodios = aplicarPreferenciaIdioma(
    [...detalle.episodios].sort((a, b) => a.numero - b.numero),
    usuario.idiomaPreferido
  );

  const alternarAviso = async () => {
    if (aviso?.suscrito) {
      await fetch(`/api/v1/doblaje?slug=${encodeURIComponent(detalle.slug)}`, {
        method: "DELETE",
      }).catch(() => undefined);
      setAviso({ suscrito: false, notificado: false });
      toast.success("Aviso de latino eliminado");
      return;
    }
    await fetch("/api/v1/doblaje", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        slug: detalle.slug,
        titulo: detalle.titulo,
        portada: detalle.portada,
      }),
    }).catch(() => undefined);
    setAviso({ suscrito: true, notificado: false });
    toast.success("Te avisaremos cuando salga en latino");
  };

  // Datos locales del usuario (sin login): favorito, vistos y episodio actual.
  const esFavorito = Boolean(usuario.favoritos[detalle.slug]);
  const totalVistos = contarVistos(usuario, detalle.slug);
  const epActual = usuario.progreso[detalle.slug]?.ep;

  const alternar = () => {
    const agregado = alternarFavorito({
      slug: detalle.slug,
      titulo: detalle.titulo,
      portada: detalle.portada,
      idioma: detalle.idioma,
      totalEpisodios: detalle.totalEpisodios,
      tipo: detalle.tipo,
    });
    if (agregado) toast.success("Añadido a tu lista");
    else toast.success("Quitado de tu lista");
  };

  // v2 · paginación por bloques de 100 para series largas (One Piece 1180)
  const totalBloques = Math.max(1, Math.ceil(episodios.length / TAMANO_BLOQUE));
  const epsBloque = episodios.filter(
    (e) => e.numero > bloque * TAMANO_BLOQUE && e.numero <= (bloque + 1) * TAMANO_BLOQUE
  );

  return (
    <article className="space-y-8">
      {/* Cabecera: si hay banner oficial queda DETRÁS del contenido como
          franja de fondo (h-40/48, object-cover, fundido al color de la
          app) y la grilla baja con padding-top para pisarlo — estilo ficha
          de plataforma de streaming. Sin banner no ocupa nada. */}
      <div className="relative">
        {detalle.banner && (
          <div
            className="absolute inset-x-0 top-0 h-40 overflow-hidden sm:h-48"
            aria-hidden="true"
          >
            <ImgPortada
              src={detalle.banner}
              alt=""
              loading="eager"
              className="h-full w-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-zinc-950 via-zinc-950/40 to-zinc-950/10" />
          </div>
        )}
        <div
          className={`relative grid gap-6 md:grid-cols-[240px_1fr] lg:grid-cols-[300px_1fr] ${
            detalle.banner ? "pt-16 sm:pt-24" : ""
          }`}
        >
          {/* Portada */}
          <div className="mx-auto w-full max-w-[240px] md:mx-0 md:max-w-none">
            <div className="overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900 shadow-xl shadow-black/40">
              <ImgPortada
                src={detalle.portada}
                alt={`Portada de ${detalle.titulo}`}
                loading="eager"
                className="aspect-[2/3] w-full object-cover"
              />
            </div>
            <button
              type="button"
              onClick={() => navegar(`/ver/${encodeURIComponent(slugNav)}/1`)}
              className="mt-4 inline-flex h-12 w-full items-center justify-center gap-2 rounded-lg bg-red-600 text-sm font-bold text-white shadow-lg shadow-red-950/50 transition-all hover:scale-[1.01] hover:bg-red-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-500 active:scale-95"
            >
              <Play className="h-5 w-5 fill-current" aria-hidden="true" />
              {sinFuentes ? "Buscar fuentes y reproducir" : "Reproducir episodio 1"}
            </button>
            {sinFuentes && (
              <p className="mt-2 text-center text-xs leading-relaxed text-zinc-500">
                Ficha oficial AniList · ANIMAX buscará una fuente viva al abrir el episodio
              </p>
            )}
          </div>

          {/* Info */}
          <div className="min-w-0 space-y-4">
            <h1 className="text-2xl font-black leading-tight tracking-tight text-zinc-50 sm:text-4xl">
              {detalle.titulo}
            </h1>

            {/* Chips de metadatos enriquecidos (solo los que tienen datos) */}
            {(detalle.estudio ||
              typeof detalle.anio === "number" ||
              typeof detalle.puntuacion === "number" ||
              detalle.tituloJp) && (
              <div className="flex flex-wrap items-center gap-2">
                {detalle.estudio && (
                  <Badge
                    variant="secondary"
                    className="h-7 max-w-[240px] gap-1.5 rounded-full px-3 text-xs font-medium"
                    title={`Estudio: ${detalle.estudio}`}
                  >
                    <Building2 className="text-zinc-300" aria-hidden="true" />
                    <span className="truncate">{detalle.estudio}</span>
                  </Badge>
                )}
                {typeof detalle.anio === "number" && (
                  <Badge
                    variant="secondary"
                    className="h-7 gap-1.5 rounded-full px-3 text-xs font-medium"
                  >
                    <Calendar className="text-zinc-300" aria-hidden="true" />
                    {detalle.anio}
                  </Badge>
                )}
                {typeof detalle.puntuacion === "number" && (
                  <Badge
                    variant="secondary"
                    className="h-7 gap-1.5 rounded-full border-amber-700/50 bg-amber-950/40 px-3 text-xs font-bold text-amber-300"
                    title={`Puntuación de la comunidad: ${detalle.puntuacion}%`}
                  >
                    <Star className="fill-current text-amber-400" aria-hidden="true" />
                    {detalle.puntuacion}%
                  </Badge>
                )}
                {detalle.tituloJp && (
                  <Badge
                    variant="secondary"
                    className="h-7 max-w-[240px] gap-1.5 rounded-full px-3 text-xs font-normal text-zinc-300"
                    title={`Título original: ${detalle.tituloJp}`}
                  >
                    <Languages className="text-zinc-400" aria-hidden="true" />
                    <span className="truncate" lang="ja">
                      {detalle.tituloJp}
                    </span>
                  </Badge>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <BadgeIdioma idioma={detalle.idioma} className="h-6 px-2 text-xs" />
              {detalle.estado && (
                <span className="inline-flex h-6 items-center rounded border border-zinc-700 bg-zinc-900 px-2 text-xs font-medium text-zinc-300">
                  {detalle.estado}
                </span>
              )}
              {detalle.tipo && (
                <span className="inline-flex h-6 items-center rounded border border-zinc-700 bg-zinc-900 px-2 text-xs font-medium text-zinc-300">
                  {detalle.tipo}
                </span>
              )}
              <span className="inline-flex h-6 items-center rounded border border-zinc-700 bg-zinc-900 px-2 text-xs font-medium text-zinc-300">
                {detalle.totalEpisodios} episodios
              </span>
              {typeof detalle.latinoHasta === "number" && detalle.latinoHasta > 0 && (
                <span
                  className="inline-flex h-6 items-center rounded border border-amber-600/60 bg-amber-950/40 px-2 text-xs font-bold text-amber-300"
                  title={`La serie tiene doblaje latino confirmado hasta el episodio ${detalle.latinoHasta}`}
                >
                  LATINO hasta el {detalle.latinoHasta}
                </span>
              )}
              {/* AVISARME EN LATINO (idea 31): fichas cuyo doblaje está
                  incompleto o inexistente; con un clic queda suscrito y
                  la campana del header avisa cuando estrene doblaje. */}
              {(detalle.idioma === "sub" ||
                (typeof detalle.latinoHasta === "number"
                  ? detalle.latinoHasta < detalle.totalEpisodios
                  : true)) && (
                <button
                  type="button"
                  onClick={() => void alternarAviso()}
                  aria-pressed={aviso?.suscrito ?? false}
                  aria-label={
                    aviso?.suscrito
                      ? `Quitar el aviso de doblaje latino para ${detalle.titulo}`
                      : `Avisarme cuando ${detalle.titulo} tenga doblaje latino`
                  }
                  title={
                    aviso?.suscrito
                      ? "Aviso activo: clic para quitarlo"
                      : "Te avisamos cuando estrene doblaje latino"
                  }
                  className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-red-500 ${
                    aviso?.suscrito
                      ? "border-amber-600/60 bg-amber-950/40 text-amber-300 hover:border-amber-500"
                      : "border-zinc-700 bg-zinc-900/80 text-zinc-300 hover:border-amber-700 hover:text-amber-300"
                  }`}
                >
                  {aviso?.suscrito ? (
                    <BellRing className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Bell className="h-4 w-4" aria-hidden="true" />
                  )}
                  {aviso?.suscrito ? "Aviso activo" : "Avisarme en latino"}
                </button>
              )}
              <button
                type="button"
                onClick={alternar}
                aria-pressed={esFavorito}
                aria-label={
                  esFavorito
                    ? `Quitar ${detalle.titulo} de mi lista`
                    : `Añadir ${detalle.titulo} a mi lista`
                }
                className={`inline-flex h-11 items-center gap-2 rounded-lg border px-4 text-sm font-semibold transition-all focus-visible:outline focus-visible:outline-2 focus-visible:outline-red-500 ${
                  esFavorito
                    ? "border-red-600 bg-red-950/60 text-red-300 hover:border-red-500 hover:bg-red-900/60"
                    : "border-zinc-700 bg-zinc-900 text-zinc-300 hover:border-red-700 hover:text-red-300"
                }`}
              >
                <Heart
                  className={`h-4 w-4 ${esFavorito ? "fill-current" : ""}`}
                  aria-hidden="true"
                />
                {esFavorito ? "En mi lista" : "Mi lista"}
              </button>
              {detalle.trailer && (
                <a
                  href={detalle.trailer}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`Ver el tráiler de ${detalle.titulo} (se abre en pestaña nueva)`}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900/80 px-3 text-xs font-semibold text-zinc-300 transition-colors hover:border-red-700 hover:text-red-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-red-500"
                >
                  <PlayCircle className="h-4 w-4 text-red-500" aria-hidden="true" />
                  Tráiler
                </a>
              )}
            </div>

            {detalle.generos.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {detalle.generos.map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => navegar(`/genero/${encodeURIComponent(g)}`)}
                    className="inline-flex h-8 items-center rounded-full border border-zinc-800 bg-zinc-900 px-3 text-xs font-medium text-zinc-400 transition-colors hover:border-red-700 hover:text-red-400"
                  >
                    {g}
                  </button>
                ))}
              </div>
            )}

            {detalle.sinopsis && (
              <p className="max-w-3xl whitespace-pre-line text-sm leading-relaxed text-zinc-300">
                {detalle.sinopsis}
              </p>
            )}

            {/* Modelo "todo en 1 página": sin selector de fuentes —
                la ficha unifica todo y el reproductor elige solo.
                Solo una línea informativa discreta. */}
            {fuentes.length > 1 && (
              <p className="flex items-center gap-2 pt-2 text-xs text-zinc-500">
                <Layers className="h-3.5 w-3.5 shrink-0 text-red-500/70" aria-hidden="true" />
                {fuentes.length} fuentes unifican este título — al reproducir, ANIMAX elige la mejor
                conexión automáticamente
                {idxLatino >= 0 && (
                  <BadgeIdioma idioma="latino" className="h-5 px-1.5 text-[10px]" />
                )}
              </p>
            )}
          </div>
        </div>
      </div>

      {/* TEMPORADAS Y SAGA COMPLETA (relaciones AniList): chips que
          navegan entre temporadas/películas de la franquicia — el
          usuario SIEMPRE sabe qué temporada está viendo. */}
      {(() => {
        const temps = detalle.temporadas ?? [];
        const series = temps.filter((t) => t.esTemporada);
        const otras = temps.filter((t) => !t.esTemporada);
        if (temps.length <= 1) return null;
        return (
          <section aria-label="Temporadas y saga" className="space-y-3">
            <h2 className="flex items-center gap-2 text-lg font-bold tracking-tight text-zinc-100 sm:text-xl">
              <Layers className="h-5 w-5 text-red-500" aria-hidden="true" />
              Temporadas y saga
            </h2>
            <div
              className={`flex gap-2 overflow-x-auto pb-2 ${CLASE_SCROLL}`}
              role="list"
              aria-label="Temporadas de la saga"
            >
              {series.map((t) => (
                <ChipSaga key={t.anilistId} t={t} tipo="serie" />
              ))}
            </div>
            {otras.length > 0 && (
              <div
                className={`flex gap-2 overflow-x-auto pb-1 ${CLASE_SCROLL}`}
                role="list"
                aria-label="Películas y especiales de la saga"
              >
                {otras.map((t) => (
                  <ChipSaga key={t.anilistId} t={t} tipo="pelicula" />
                ))}
              </div>
            )}
          </section>
        );
      })()}

      {/* Episodios */}
      <section aria-label="Lista de episodios" className="space-y-3">
        <h2 className="text-lg font-bold tracking-tight text-zinc-100 sm:text-xl">
          Episodios{" "}
          <span className="text-sm font-normal text-zinc-500">({episodios.length})</span>
          {totalVistos > 0 && (
            <span className="ml-1 text-sm font-normal text-emerald-500">
              · {totalVistos} {totalVistos === 1 ? "visto" : "vistos"}
            </span>
          )}
        </h2>
        {episodios.length === 0 ? (
          <div className="rounded-xl border border-dashed border-zinc-800 bg-zinc-900/40 p-6">
            <p className="text-sm font-semibold text-zinc-200">
              {sinFuentes
                ? "Aún no hay fuente hispana para este título"
                : "No disponible ahora — intentaremos otras fuentes"}
            </p>
            <p className="mt-1 max-w-xl text-sm leading-relaxed text-zinc-500">
              {sinFuentes
                ? "Esta es la ficha oficial del anime (AniList). Las fuentes hispanas lo tendrán cuando lo publiquen; ANIMAX re-busca automáticamente cada vez que abres el episodio o recargas esta página."
                : "Las fuentes que conocían este título están tardando o dormidas. Al abrir un episodio, ANIMAX re-busca automáticamente en todas las fuentes activas por título y episodio (reproductor universal), así que prueba «Reproducir episodio 1» o los botones Anterior / Siguiente."}
            </p>
            <button
              type="button"
              onClick={() => void anime.refetch()}
              className="mt-3 inline-flex h-10 items-center gap-2 rounded-lg border border-zinc-700 bg-zinc-900 px-4 text-sm font-medium text-zinc-300 transition-colors hover:border-red-700 hover:text-red-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-red-500"
            >
              <RotateCw className="h-4 w-4" aria-hidden="true" />
              Reintentar búsqueda de fuentes
            </button>
          </div>
        ) : (
          <div
            className={`grid max-h-96 grid-cols-5 gap-2 overflow-y-auto rounded-xl border border-zinc-800 bg-zinc-900/50 p-3 sm:grid-cols-8 md:grid-cols-10 lg:grid-cols-12 ${CLASE_SCROLL}`}
          >
            {epsBloque.map((ep) => {
              // Visto (y no es el episodio en curso): check esmeralda + atenuado.
              const visto = episodioVisto(usuario, detalle.slug, ep.numero) && epActual !== ep.numero;
              return (
                <button
                  key={ep.numero}
                  type="button"
                  onClick={() => navegar(`/ver/${encodeURIComponent(slugNav)}/${ep.numero}`)}
                  aria-label={`Reproducir episodio ${ep.numero}${
                    ep.titulo ? `: ${ep.titulo}` : ""
                  }${visto ? " (visto)" : ""}${
                    ep.idioma === "latino" ? " (doblado al latino)" : ""
                  }`}
                  title={ep.titulo ? `Episodio ${ep.numero}: ${ep.titulo}` : `Episodio ${ep.numero}`}
                  className={`relative flex h-11 w-full flex-col items-center justify-center rounded-md border text-sm font-semibold leading-none transition-all hover:scale-105 focus-visible:outline focus-visible:outline-2 focus-visible:outline-red-500 ${
                    visto
                      ? "border-emerald-600/60 bg-emerald-950/30 text-emerald-300/90 opacity-80 hover:border-emerald-400 hover:bg-emerald-950/50 hover:text-emerald-200 hover:opacity-100"
                      : ep.idioma === "latino"
                        ? "border-amber-500/50 bg-amber-500/10 text-amber-300 hover:border-amber-400 hover:bg-amber-500/20 hover:text-amber-200"
                        : "border-zinc-800 bg-zinc-900 text-zinc-300 hover:border-red-600 hover:bg-red-950/50 hover:text-red-300"
                  }`}
                >
                  <span>{ep.numero}</span>
                  {/* Título del episodio (PLUS): línea secundaria pequeña,
                      truncada — el completo va en tooltip/aria-label */}
                  {ep.titulo && (
                    <span
                      className="mt-0.5 w-full truncate px-0.5 text-center text-xs font-normal leading-tight opacity-60"
                      aria-hidden="true"
                    >
                      {ep.titulo}
                    </span>
                  )}
                  {ep.idioma === "latino" && (
                    <span className="absolute -right-1 -top-1 rounded bg-amber-500 px-1 text-[9px] font-black leading-3 text-black shadow">
                      LAT
                    </span>
                  )}
                  {visto && (
                    <span
                      className="absolute bottom-0.5 right-1 text-emerald-400"
                      aria-hidden="true"
                    >
                      <Check className="h-3 w-3" strokeWidth={3} />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}
        {/* Navegación de bloques: 1-100 · 101-200 · … (series largas) */}
        {episodios.length > TAMANO_BLOQUE && (
          <div className="flex flex-wrap items-center gap-1.5">
            {Array.from({ length: totalBloques }, (_, i) => {
              const desde = i * TAMANO_BLOQUE + 1;
              const hasta = Math.min((i + 1) * TAMANO_BLOQUE, episodios.length);
              const activo = i === bloque;
              return (
                <button
                  key={i}
                  type="button"
                  onClick={() => setBloque(i)}
                  aria-current={activo ? "true" : undefined}
                  aria-label={`Episodios ${desde} a ${hasta}`}
                  className={`h-7 rounded border px-2 text-[11px] font-semibold transition-colors ${
                    activo
                      ? "border-red-600 bg-red-950/60 text-red-300"
                      : "border-zinc-800 bg-zinc-900/60 text-zinc-500 hover:border-zinc-600 hover:text-zinc-300"
                  }`}
                >
                  {desde}–{hasta}
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Relacionados: mismo género, mismo universo de gustos */}
      <Relacionados slug={detalle.slug} genero={detalle.generos[0]} />
    </article>
  );
}

/* ============================================================
 * CHIP DE SAGA — temporada/película de la misma franquicia.
 * La ficha actual se resalta; el resto navega a su ficha oficial
 * (anilist:{id} — el backend busca fuentes al abrirla).
 * ============================================================ */

function ChipSaga({ t, tipo }: { t: TemporadaRef; tipo: "serie" | "pelicula" }) {
  const meta = [
    t.anio ? String(t.anio) : null,
    t.totalEpisodios ? `${t.totalEpisodios} eps` : null,
  ].filter(Boolean);
  return (
    <button
      type="button"
      role="listitem"
      onClick={() => navegar(`/anime/${encodeURIComponent(`anilist:${t.anilistId}`)}`)}
      aria-current={t.actual ? "true" : undefined}
      aria-label={
        t.actual
          ? `Estás viendo la ficha de ${t.titulo || "esta temporada"}`
          : `Ir a ${tipo === "serie" ? "la temporada" : "la película"} ${t.titulo}${t.anio ? ` (${t.anio})` : ""}`
      }
      className={`inline-flex h-11 shrink-0 items-center gap-2 rounded-full border px-4 text-sm font-medium transition-all focus-visible:outline focus-visible:outline-2 focus-visible:outline-red-500 ${
        t.actual
          ? "border-red-600 bg-red-950/60 text-red-300"
          : "border-zinc-800 bg-zinc-900 text-zinc-400 hover:border-red-700 hover:text-red-300"
      }`}
    >
      {tipo === "pelicula" ? (
        <Clapperboard className="h-4 w-4 shrink-0 opacity-70" aria-hidden="true" />
      ) : null}
      <span className="max-w-[220px] truncate">{t.titulo || "Esta ficha"}</span>
      {meta.length > 0 && (
        <span className="text-[10px] font-normal text-zinc-500">{meta.join(" · ")}</span>
      )}
      {t.actual && (
        <span className="rounded bg-red-600 px-1.5 py-0.5 text-[9px] font-black text-white">
          ACTUAL
        </span>
      )}
    </button>
  );
}

/* ============================================================
 * RELACIONADOS — hasta 12 títulos del primer género del detalle.
 * El índice local aún no tiene géneros para todos los títulos, así
 * que si el catálogo por género no alcanza, se cae a los populares
 * del feed ("si te gustó esto, prueba…").
 * ============================================================ */

function Relacionados({ slug, genero }: { slug: string; genero?: string }) {
  const catalogo = useCatalogo(undefined, genero, undefined);
  const ultimos = useUltimos();

  if (catalogo.isLoading) return null;

  const porGenero = (catalogo.data?.resultados ?? []).filter((c) => c.slug !== slug);
  const tituloSeccion = porGenero.length >= 3 && genero ? `Relacionados · ${genero}` : "Si te gustó esto, prueba…";
  const resultados =
    porGenero.length >= 3
      ? porGenero.slice(0, 12)
      : (ultimos.data?.populares ?? []).filter((c) => c.slug !== slug).slice(0, 12);

  // Sólo tiene sentido mostrar la sección con un mínimo de títulos.
  if (resultados.length < 3) return null;
  return (
    <section aria-label="Relacionados" className="space-y-3">
      <h2 className="text-lg font-bold tracking-tight text-zinc-100 sm:text-xl">
        {tituloSeccion}
      </h2>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
        {resultados.map((c) => (
          <TarjetaAnime key={c.slug} card={c} />
        ))}
      </div>
    </section>
  );
}
