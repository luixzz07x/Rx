"use client";

/* ============================================================
 * ANIMAX CLÁSICO v11 · VISTA INICIO (desde cero)
 * Búsqueda rápida, chips angulares de exploración, hero con
 * corte diagonal, continuar viendo, feed EN VIVO, populares,
 * destacados curados y universos (franquicias).
 * ============================================================ */

import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { navegar, useCurados, useFranquicias, useUltimos, type TarjetaAnime } from "./api";
import { borrarProgreso, leerProgreso, useUsuario } from "./usuario";
import { DEGRADADO_SENAL, FRANJAS_PELIGRO, REJILLA_SENAL, corte } from "./estilo";
import {
  BotonCorte,
  EsqueletoFila,
  EsqueletoLineas,
  EstadoVacio,
  FilaLocal,
  Imagen,
  Sello,
  Seccion,
} from "./nucleo";
import { AccionSeccion, Carrusel, PosterAnime, TarjetaEpisodio } from "./tarjetas";
import {
  IconoBuscar,
  IconoCheque,
  IconoFuego,
  IconoIdioma,
  IconoPelicula,
  IconoPlay,
  IconoReloj,
  IconoSerie,
  IconoTurbulencia,
} from "./iconos";
import { esLatino } from "./api";

/* ── Chip de exploración angular ── */

function ChipSenal({
  icono,
  etiqueta,
  onClick,
}: {
  icono: React.ReactNode;
  etiqueta: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-h-11 shrink-0 items-center gap-2.5 border border-white/12 bg-[#101012] px-5 py-2 text-xs font-black uppercase italic tracking-wider text-zinc-300 transition-all hover:border-[#FF3D00]/70 hover:bg-[#FF3D00]/10 hover:text-[#FF3D00] active:translate-y-px"
      style={{ clipPath: corte(12) }}
    >
      <span className="text-[#FF3D00]">{icono}</span>
      {etiqueta}
    </button>
  );
}

/* ── Hero con corte diagonal ── */

function Hero({ tarjeta }: { tarjeta: TarjetaAnime }) {
  const progreso = leerProgreso(tarjeta.slug);
  const pct = progreso && progreso.duracion > 0 ? progreso.posicion / progreso.duracion : 0;
  const epActual = progreso?.ep ?? 1;

  return (
    <div
      className="relative overflow-hidden border border-white/10 shadow-[0_24px_64px_-24px_#000]"
      style={{ clipPath: corte(26) }}
    >
      <div className="relative aspect-[16/10] w-full sm:aspect-[16/8]">
        <Imagen
          src={tarjeta.portada}
          alt=""
          cargando="transparent"
          className="absolute inset-0 h-full w-full scale-110 blur-2xl"
        />
        <Imagen
          src={tarjeta.portada}
          alt={`Portada de ${tarjeta.titulo}`}
          className="absolute bottom-5 right-5 hidden h-[72%] w-auto border border-white/12 object-cover shadow-[0_16px_48px_-12px_#000] sm:block"
          cargando="transparent"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-black via-black/70 to-black/10" />
        <div className="absolute inset-0 flex items-end p-5 sm:p-8">
          <div className="max-w-xl space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <Sello tono="senal">
                <IconoFuego tamano={10} /> POPULAR
              </Sello>
              {tarjeta.puntuacion != null && tarjeta.puntuacion > 0 && (
                <Sello tono="negro">
                  <IconoCheque tamano={10} /> {(tarjeta.puntuacion / 10).toFixed(1)}/10
                </Sello>
              )}
              {tarjeta.anio ? <Sello tono="borde">{tarjeta.anio}</Sello> : null}
              {tarjeta.totalEpisodios ? <Sello tono="borde">{tarjeta.totalEpisodios} eps</Sello> : null}
              <Sello tono="borde">{esLatino(tarjeta.idioma) ? "LATINO" : "SUB"}</Sello>
            </div>
            <h2
              className="line-clamp-3 text-2xl font-black uppercase italic leading-none tracking-tighter text-white drop-shadow-lg sm:text-4xl"
              style={{ textShadow: "3px 3px 0 rgba(255,61,0,0.4)" }}
            >
              {tarjeta.titulo}
            </h2>
            {tarjeta.sinopsis && (
              <p className="hidden line-clamp-2 max-w-lg text-sm leading-relaxed text-zinc-300/90 sm:block">
                {tarjeta.sinopsis}
              </p>
            )}
            <div className="flex items-center gap-3 pt-1">
              <button
                type="button"
                onClick={() => navegar(`/ver/${encodeURIComponent(tarjeta.slug)}/${epActual}`)}
                className="flex min-h-12 items-center gap-2 px-7 text-sm font-black uppercase italic tracking-widest text-[#1A0500] transition-all hover:-translate-y-0.5 hover:brightness-110 active:translate-y-0"
                style={{
                  background: DEGRADADO_SENAL,
                  clipPath: corte(14),
                  boxShadow: "0 12px 40px -10px rgba(255,61,0,0.8)",
                }}
              >
                <IconoPlay tamano={18} />
                {progreso ? `SEGUIR · E${epActual}` : "VER EPISODIO 1"}
              </button>
            </div>
            {pct > 0 && (
              <div className="max-w-sm pt-1">
                <div className="h-1.5 overflow-hidden bg-white/15" style={{ clipPath: corte(6) }}>
                  <div
                    className="h-full"
                    style={{ width: `${Math.min(100, pct * 100)}%`, background: DEGRADADO_SENAL }}
                  />
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
      <div className="absolute inset-x-0 bottom-0 h-[3px]" style={{ background: FRANJAS_PELIGRO }} aria-hidden />
    </div>
  );
}

export function VistaInicio() {
  const ultimos = useUltimos();
  const curados = useCurados();
  const franquicias = useFranquicias();
  const usuario = useUsuario();

  const continuar = useMemo(() => {
    return Object.values(usuario.progreso)
      .sort((a, b) => b.actualizado - a.actualizado)
      .slice(0, 12);
  }, [usuario.progreso]);

  const hero =
    ultimos.data?.populares.find((t) => t.portada && t.disponible !== false) ??
    ultimos.data?.populares[0];

  return (
    <div className="space-y-10">
      {/* Búsqueda */}
      <section aria-label="Buscar anime">
        <button
          type="button"
          onClick={() => navegar("/buscar")}
          className="flex h-14 w-full items-center gap-3 border border-white/10 bg-[#101012] px-5 text-left transition-all hover:border-[#FF3D00]/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF3D00]"
          style={{ clipPath: corte(16) }}
        >
          <span className="text-[#FF3D00]">
            <IconoBuscar tamano={22} />
          </span>
          <span className="flex-1 text-sm font-bold italic text-zinc-500">
            Busca tu anime, película o serie…
          </span>
          <Sello tono="negro">{"/// "}ULTRA</Sello>
        </button>
      </section>

      {/* Explorar */}
      <Seccion titulo="Explorar" subtitulo="Por categoría e idioma">
        <FilaLocal>
          <ChipSenal icono={<IconoSerie tamano={18} />} etiqueta="Series" onClick={() => navegar("/descubrir")} />
          <ChipSenal icono={<IconoIdioma tamano={18} />} etiqueta="Latino" onClick={() => navegar("/latino")} />
          <ChipSenal icono={<IconoTurbulencia tamano={18} />} etiqueta="Subtitulado" onClick={() => navegar("/sub")} />
          <ChipSenal icono={<IconoPelicula tamano={18} />} etiqueta="Películas" onClick={() => navegar("/peliculas")} />
        </FilaLocal>
      </Seccion>

      {/* Hero */}
      <section aria-label="Lo más popular">
        {ultimos.isLoading ? (
          <div className="aspect-[16/10] w-full animate-pulse bg-[#101012] sm:aspect-[16/8]" style={{ clipPath: corte(26) }} />
        ) : hero ? (
          <Hero tarjeta={hero} />
        ) : null}
      </section>

      {/* Continuar viendo */}
      {continuar.length > 0 && (
        <Seccion
          titulo="Continuar viendo"
          subtitulo="Retoma donde lo dejaste"
          accion={
            <BotonCorte
              etiqueta="Borrar historial de progreso"
              className="h-8 w-8"
              onClick={() => {
                continuar.forEach((c) => borrarProgreso(c.slug));
                toast("Progreso borrado", { description: "Tu lista de continuar viendo quedó limpia" });
              }}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M4.6 7 H19.4" />
                <path d="M9.4 7 V5 H14.6 V7" />
                <path d="M6.4 7 L7.4 19.4 H16.6 L17.6 7" />
              </svg>
            </BotonCorte>
          }
        >
          <Carrusel>
            {continuar.map((p) => (
              <PosterAnime
                key={p.slug}
                tarjeta={{
                  titulo: p.titulo,
                  slug: p.slug,
                  portada: p.portada,
                  generos: [],
                  idioma: p.idioma as TarjetaAnime["idioma"],
                  fuentes: [],
                }}
                progreso={p.duracion > 0 ? p.posicion / p.duracion : 0}
                etiqueta={`E${p.ep}`}
                onClick={() => navegar(`/ver/${encodeURIComponent(p.slug)}/${p.ep}`)}
              />
            ))}
          </Carrusel>
        </Seccion>
      )}

      {/* Últimos episodios */}
      <Seccion
        titulo="Últimos episodios"
        subtitulo="Recién publicados en todas las fuentes"
        accion={
          <div className="flex items-center gap-3">
            <IndicadorEnVivo
              actualizado={ultimos.dataUpdatedAt}
              actualizando={ultimos.isFetching}
              error={ultimos.isError}
            />
            <AccionSeccion onClick={() => navegar("/descubrir")}>Ver todo</AccionSeccion>
          </div>
        }
      >
        {ultimos.isLoading ? (
          <EsqueletoFila />
        ) : ultimos.isError ? (
          <EstadoVacio
            titulo="El feed no cargó"
            texto="Las fuentes están tardando. Reintenta en un momento."
            accion={
              <button
                type="button"
                onClick={() => void ultimos.refetch()}
                className="px-4 py-2 text-[11px] font-black uppercase italic text-[#1A0500]"
                style={{ background: DEGRADADO_SENAL, clipPath: corte(8) }}
              >
                Reintentar
              </button>
            }
          />
        ) : (
          <Carrusel>
            {(ultimos.data?.episodios ?? []).slice(0, 18).map((ep, i) => (
              <TarjetaEpisodio key={`${ep.slug}-${ep.numero}-${ep.fuente}-${i}`} ep={ep} />
            ))}
          </Carrusel>
        )}
      </Seccion>

      {/* Populares */}
      <Seccion titulo="Lo más popular" subtitulo="Lo que todos están viendo">
        {ultimos.isLoading ? (
          <EsqueletoFila />
        ) : (
          <Carrusel>
            {(ultimos.data?.populares ?? []).slice(0, 14).map((t, i) => (
              <PosterAnime key={`${t.slug}-${i}`} tarjeta={t} />
            ))}
          </Carrusel>
        )}
      </Seccion>

      {/* Destacados */}
      <Seccion titulo="Destacados" subtitulo="Curados para que nunca te quedes sin anime">
        {curados.isLoading ? (
          <EsqueletoFila />
        ) : (
          <Carrusel>
            {(curados.data?.curados ?? []).slice(0, 12).map((c, i) => (
              <PosterAnime
                key={`${c.slug}-${i}`}
                tarjeta={{
                  titulo: c.titulo,
                  slug: c.slug,
                  portada: c.portada ?? "",
                  generos: [],
                  idioma: c.idioma,
                  fuentes: [],
                  disponible: c.disponible,
                }}
                etiqueta={c.disponible ? undefined : "PRÓXIMAMENTE"}
              />
            ))}
          </Carrusel>
        )}
      </Seccion>

      {/* Universos */}
      <Seccion titulo="Universos" subtitulo="Franquicias completas en español">
        {franquicias.isLoading ? (
          <EsqueletoLineas n={3} />
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {(franquicias.data?.franquicias ?? []).slice(0, 6).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => {
                  const entrada = f.entradas.find((e) => e.disponible) ?? f.entradas[0];
                  if (entrada) navegar(`/anime/${encodeURIComponent(entrada.slug)}`);
                }}
                className="group relative h-24 overflow-hidden border border-white/8 bg-[#141418] p-4 text-left transition-all hover:border-[#FF3D00]/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF3D00]"
                style={{ clipPath: corte(18) }}
              >
                {f.entradas[0]?.portada && (
                  <Imagen
                    src={f.entradas[0].portada}
                    alt=""
                    cargando="transparent"
                    className="absolute inset-0 h-full w-full opacity-25 blur-xl transition-opacity group-hover:opacity-40"
                  />
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-black/90 to-black/40" />
                <div className="relative flex h-full flex-col justify-end">
                  <p className="text-sm font-black uppercase italic tracking-wide text-white">{f.nombre}</p>
                  <p className="mt-0.5 line-clamp-1 text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                    {f.entradas.length} títulos para maratonear
                  </p>
                </div>
              </button>
            ))}
          </div>
        )}
      </Seccion>

      {/* Nota del reproductor */}
      <section
        className="flex items-start gap-4 border border-[#FF3D00]/25 bg-gradient-to-br from-[#FF3D00]/8 to-transparent p-5"
        style={{ clipPath: corte(20) }}
      >
        <div
          className="flex h-12 w-12 shrink-0 items-center justify-center text-[#FF3D00]"
          style={{ background: REJILLA_SENAL, clipPath: corte(12) }}
        >
          <IconoReloj tamano={22} />
        </div>
        <div>
          <p className="text-sm font-black uppercase italic tracking-wide text-[#FF3D00]">
            Animax Reproductor v2
          </p>
          <p className="mt-1 text-xs leading-relaxed text-zinc-400">
            Con <b className="text-zinc-200">descarga por adelantado de 90 a 300 s</b>: el video viaja
            por delante de lo que ves y si la señal se congela, el reproductor se recupera solo.
            Activa el <b className="text-zinc-200">modo turbulencia</b> en Ajustes o deja que se
            detecte solo.
          </p>
        </div>
      </section>
    </div>
  );
}

/* ── Indicador EN VIVO ── */

function IndicadorEnVivo({
  actualizado,
  actualizando,
  error,
}: {
  actualizado: number;
  actualizando: boolean;
  error: boolean;
}) {
  const [ahora, setAhora] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setAhora(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  if (error) {
    return (
      <span className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider text-red-400">
        <span className="h-1.5 w-1.5 -skew-x-12 bg-red-400" aria-hidden />
        Sin conexión
      </span>
    );
  }

  const hace = Math.max(0, Math.floor((ahora - actualizado) / 1000));
  const texto = actualizando
    ? "Actualizando…"
    : actualizado === 0
      ? "Sincronizando…"
      : hace < 5
        ? "Recién"
        : hace < 90
          ? `Hace ${hace}s`
          : `Hace ${Math.floor(hace / 60)} min`;

  return (
    <span
      className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider text-zinc-500"
      title="El feed se actualiza solo cada 90 segundos y al volver a la app"
    >
      <span className="relative flex h-1.5 w-1.5" aria-hidden>
        <span
          className={`absolute inline-flex h-full w-full ${
            actualizando ? "animate-ping bg-[#FF3D00]" : "bg-emerald-400"
          } opacity-60`}
        />
        <span
          className={`relative inline-flex h-1.5 w-1.5 -skew-x-12 ${
            actualizando ? "bg-[#FF3D00]" : "bg-emerald-400"
          }`}
        />
      </span>
      {texto}
    </span>
  );
}
