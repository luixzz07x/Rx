"use client";

/* ============================================================
 * ANIMAX CLÁSICO v11 · VISTA DETALLE (desde cero)
 * Ficha del anime: banner ambiental, portada con corte diagonal,
 * temporadas AniList, episodios en bloques de 100, salto rápido.
 * Todo lo de servidores OCULTO: solo el botón Reproduir y el
 * selector de idioma del mega (LATINO / SUB).
 * ============================================================ */

import { useEffect, useState } from "react";
import { toast } from "sonner";
import {
  navegar,
  precalentarServidores,
  useAnime,
  esLatino,
  etiquetaIdioma,
} from "./api";
import {
  alternarFavorito,
  aplicarPreferenciaIdioma,
  contarVistos,
  episodioVisto,
  esFavorito,
  guardarIdiomaAnime,
  leerIdiomaAnime,
  useUsuario,
} from "./usuario";
import { DEGRADADO_SENAL, FRANJAS_PELIGRO, corte } from "./estilo";
import {
  AnilloSenal,
  BarraSenal,
  BotonAng,
  BotonCorte,
  EstadoVacio,
  FilaLocal,
  Imagen,
  Sello,
  Seccion,
} from "./nucleo";
import { AccionSeccion, Carrusel } from "./tarjetas";
import {
  IconoBuscar,
  IconoCheque,
  IconoEpisodios,
  IconoFlechaAtras,
  IconoIdioma,
  IconoInfo,
  IconoPlay,
  IconoRefrescar,
} from "./iconos";

const TAMANO_BLOQUE = 100;

export function VistaDetalle({ slug }: { slug: string }) {
  const anime = useAnime(slug);
  const usuario = useUsuario();
  const [bloque, setBloque] = useState(0);
  const [salto, setSalto] = useState("");
  const [idiomaElegido, setIdiomaElegido] = useState<"latino" | "sub">(
    () => leerIdiomaAnime(slug) ?? "latino"
  );

  // Prefetch en background del episodio 1 y del último visto
  useEffect(() => {
    if (!anime.data) return;
    precalentarServidores(slug, 1);
    const ultimo = usuario.progreso[slug]?.ep;
    if (ultimo && ultimo > 1) precalentarServidores(slug, ultimo);
     
  }, [anime.data, slug]);

  if (anime.isLoading) {
    return (
      <div className="space-y-6">
        <div className="aspect-[16/9] w-full animate-pulse bg-[#101012]" style={{ clipPath: corte(22) }} />
        <div className="flex gap-6">
          <div className="h-[180px] w-[122px] shrink-0 animate-pulse bg-[#101012]" style={{ clipPath: corte(14) }} />
          <div className="flex-1 space-y-4 pt-2">
            <div className="h-7 w-2/3 animate-pulse bg-[#101012]" />
            <div className="h-4 w-1/2 animate-pulse bg-[#101012]" />
          </div>
        </div>
        <div className="h-32 animate-pulse bg-[#101012]" style={{ clipPath: corte(18) }} />
      </div>
    );
  }

  if (anime.isError || !anime.data) {
    return (
      <EstadoVacio
        icono={<IconoRefrescar tamano={24} />}
        titulo="No se pudo abrir la ficha"
        texto="Las fuentes están tardando más de la cuenta. Reintenta: ANIMAX re-busca en vivo."
        accion={
          <BotonAng variante="senal" onClick={() => void anime.refetch()}>
            <IconoRefrescar tamano={14} /> Reintentar
          </BotonAng>
        }
      />
    );
  }

  const d = anime.data;
  const eps = aplicarPreferenciaIdioma([...d.episodios].sort((a, b) => a.numero - b.numero));
  const sinFuentes = eps.length === 0;
  const progreso = usuario.progreso[slug];
  const epActual = progreso?.ep ?? 1;
  const esFav = esFavorito(slug) || Boolean(usuario.favoritos[slug]);
  const vistos = contarVistos(usuario, slug);
  const pctSerie = eps.length > 0 ? vistos / eps.length : 0;
  const portada = d.portadaHD || d.portada;

  const totalBloques = Math.max(1, Math.ceil(eps.length / TAMANO_BLOQUE));
  const epsBloque = eps.filter(
    (e) => e.numero > bloque * TAMANO_BLOQUE && e.numero <= (bloque + 1) * TAMANO_BLOQUE
  );

  const irAEpisodio = (n: number) => {
    if (n < 1 || (eps.length > 0 && n > eps[eps.length - 1].numero)) return;
    navegar(`/ver/${encodeURIComponent(slug)}/${n}`);
  };

  const reproducir = () => {
    guardarIdiomaAnime(slug, idiomaElegido);
    if (sinFuentes) {
      void anime.refetch();
      toast("Buscando fuentes vivas…", {
        description: "El UltraSearch re-sondea todas las fuentes para este título.",
      });
      return;
    }
    navegar(`/ver/${encodeURIComponent(slug)}/${epActual}`);
  };

  return (
    <div className="space-y-8">
      {/* Ambiente + volver */}
      <div className="relative -mx-4 -mt-6 sm:-mx-6 sm:-mt-8">
        <div className="relative h-56 overflow-hidden sm:h-72">
          <Imagen
            src={d.banner || portada}
            alt=""
            cargando="transparent"
            className="absolute inset-0 h-full w-full scale-125 object-cover opacity-40 blur-2xl"
          />
          <div className="absolute inset-0 bg-gradient-to-b from-black/50 via-black/80 to-black" />
          <div className="absolute left-4 top-4 sm:left-6">
            <BotonCorte etiqueta="Volver" onClick={() => navegar("/")}>
              <IconoFlechaAtras tamano={18} />
            </BotonCorte>
          </div>
          <div className="absolute inset-x-0 bottom-0 h-[3px]" style={{ background: FRANJAS_PELIGRO }} aria-hidden />
        </div>
      </div>

      {/* Ficha */}
      <div className="-mt-28 flex flex-col gap-5 sm:-mt-36 sm:flex-row sm:items-end">
        <div className="mx-auto w-[150px] shrink-0 sm:mx-0 sm:w-[190px]">
          <div
            className="relative aspect-[2/3] overflow-hidden border border-white/12 shadow-[0_24px_60px_-20px_#000]"
            style={{ clipPath: corte(20) }}
          >
            <Imagen src={portada} alt={`Portada de ${d.titulo}`} className="h-full w-full" />
            {pctSerie > 0 && (
              <div className="absolute inset-x-2 bottom-2">
                <BarraSenal valor={pctSerie} />
              </div>
            )}
          </div>
        </div>
        <div className="min-w-0 flex-1 space-y-3 pt-1">
          <h1
            className="text-2xl font-black uppercase italic leading-none tracking-tighter text-white sm:text-4xl"
            style={{ textShadow: "2.5px 2.5px 0 rgba(255,61,0,0.4)" }}
          >
            {d.titulo}
          </h1>
          <div className="flex flex-wrap items-center gap-2">
            {d.puntuacion != null && d.puntuacion > 0 && (
              <span className="flex items-center gap-2">
                <AnilloSenal valor={d.puntuacion} />
                <span className="text-[11px] font-black uppercase tracking-wider text-[#FF8A4D]">AniList</span>
              </span>
            )}
            {d.anio ? <Sello tono="borde">{d.anio}</Sello> : null}
            {d.estado ? <Sello tono="borde">{d.estado}</Sello> : null}
            <Sello tono={esLatino(d.idioma) ? "senal" : "negro"}>{etiquetaIdioma(d.idioma)}</Sello>
            {d.totalEpisodios > 0 ? <Sello tono="borde">{d.totalEpisodios} eps</Sello> : null}
          </div>
        </div>
      </div>

      {/* Acciones + idioma del mega */}
      <div className="flex flex-wrap items-center gap-3">
        <BotonAng
          variante={esFav ? "senal" : "superficie"}
          onClick={() => {
            const agregado = alternarFavorito({
              slug,
              titulo: d.titulo,
              portada,
              idioma: d.idioma,
              totalEpisodios: d.totalEpisodios,
              tipo: d.tipo,
              agregado: Date.now(),
            });
            toast[agregado ? "success" : "info"](agregado ? "Añadido a tu lista" : "Quitado de tu lista", {
              description: d.titulo,
            });
          }}
        >
          {esFav ? "EN TU LISTA" : "MI LISTA"}
        </BotonAng>
        {d.trailer && (
          <BotonAng variante="superficie" onClick={() => window.open(d.trailer, "_blank", "noopener")}>
            TRÁILER
          </BotonAng>
        )}
        <BotonAng
          variante="superficie"
          onClick={async () => {
            const datos = { title: d.titulo, text: "Míralo en ANIMAX", url: location.href };
            try {
              if (navigator.share) await navigator.share(datos);
              else {
                await navigator.clipboard.writeText(location.href);
                toast.success("Enlace copiado");
              }
            } catch {
              /* cancelado */
            }
          }}
        >
          COMPARTIR
        </BotonAng>
        <div className="flex items-center gap-1.5" role="group" aria-label="Idioma del mega">
          {(["latino", "sub"] as const).map((idioma) => (
            <button
              key={idioma}
              type="button"
              onClick={() => {
                setIdiomaElegido(idioma);
                guardarIdiomaAnime(slug, idioma);
              }}
              aria-pressed={idiomaElegido === idioma}
              className={`flex h-10 items-center gap-1.5 px-3 text-[10px] font-black uppercase italic tracking-wider transition-all ${
                idiomaElegido === idioma
                  ? "text-[#1A0500]"
                  : "border border-white/10 bg-[#101012] text-zinc-400 hover:border-[#FF3D00]/50 hover:text-white"
              }`}
              style={
                idiomaElegido === idioma
                  ? { background: DEGRADADO_SENAL, clipPath: corte(9) }
                  : { clipPath: corte(9) }
              }
            >
              <IconoIdioma tamano={13} />
              {idioma === "latino" ? "LATINO" : "SUB"}
            </button>
          ))}
        </div>
      </div>

      {/* CTA principal */}
      <button
        type="button"
        onClick={reproducir}
        className="group relative flex h-14 w-full items-center justify-center gap-3 text-base font-black uppercase italic tracking-widest text-[#1A0500] transition-all hover:-translate-y-0.5 hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF3D00]"
        style={{
          background: DEGRADADO_SENAL,
          clipPath: corte(18),
          boxShadow: "0 14px 50px -14px rgba(255,61,0,0.8)",
        }}
      >
        <IconoPlay tamano={22} className="transition-transform group-hover:scale-110" />
        {sinFuentes
          ? "BUSCAR FUENTES Y REPRODUCIR"
          : progreso
            ? `REANUDAR EPISODIO ${epActual}`
            : "REPRODUCIR EPISODIO 1"}
      </button>

      {/* Sinopsis */}
      <Seccion titulo="Sinopsis" subtitulo={d.tituloEn ? `También conocida como: ${d.tituloEn}` : undefined}>
        <div className="border border-white/8 bg-[#101012] p-5" style={{ clipPath: corte(18) }}>
          <p className="text-sm leading-relaxed text-zinc-400">
            {d.sinopsisEs || d.sinopsis || "Sin sinopsis disponible todavía."}
          </p>
          {d.estudio && (
            <p className="mt-3 text-[11px] font-black uppercase tracking-wider text-zinc-600">
              Estudio /// {d.estudio}
            </p>
          )}
        </div>
      </Seccion>

      {/* Géneros */}
      {d.generos.length > 0 && (
        <Seccion titulo="Géneros" subtitulo="Toca para explorar">
          <FilaLocal>
            {d.generos.map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => navegar(`/genero/${encodeURIComponent(g)}`)}
                className="min-h-9 shrink-0 px-4 text-[11px] font-black uppercase italic tracking-wider text-[#1A0500] transition-transform hover:-translate-y-0.5 active:translate-y-0"
                style={{ background: DEGRADADO_SENAL, clipPath: corte(9) }}
              >
                {g}
              </button>
            ))}
          </FilaLocal>
        </Seccion>
      )}

      {/* Temporadas (relaciones AniList) */}
      {d.temporadas && d.temporadas.length > 1 && (
        <Seccion
          titulo="Cambiar temporada"
          subtitulo="Cada temporada es su propia ficha — nunca te lleva a otra por error"
        >
          <Carrusel>
            {d.temporadas.map((t) => (
              <button
                key={t.anilistId}
                type="button"
                onClick={() => navegar(`/anime/${encodeURIComponent(`anilist:${t.anilistId}`)}`)}
                className={`flex w-[184px] shrink-0 flex-col gap-1.5 border p-4 text-left transition-all hover:-translate-y-0.5 ${
                  t.actual
                    ? "border-[#FF3D00]/70 bg-gradient-to-b from-[#FF3D00]/15 to-transparent"
                    : "border-white/8 bg-[#141418] hover:border-[#FF3D00]/40"
                }`}
                style={{ clipPath: corte(16) }}
              >
                <span className="flex items-center gap-2">
                  <span
                    className={`h-2 w-2 shrink-0 -skew-x-12 ${t.actual ? "bg-[#FF3D00]" : "bg-zinc-700"}`}
                  />
                  <span className="line-clamp-1 text-xs font-black uppercase italic tracking-wide text-white">
                    {t.titulo}
                  </span>
                </span>
                <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-500">
                  {t.formato === "MOVIE" ? "Película" : "Temporada"}
                  {t.anio ? ` · ${t.anio}` : ""}
                  {t.totalEpisodios ? ` · ${t.totalEpisodios} eps` : ""}
                </span>
              </button>
            ))}
          </Carrusel>
        </Seccion>
      )}

      {/* Salto directo de episodio */}
      <div
        className="flex items-center gap-3 border border-white/8 bg-[#101012] p-4"
        style={{ clipPath: corte(14) }}
      >
        <IconoEpisodios tamano={20} className="shrink-0 text-[#FF3D00]" />
        <p className="flex-1 text-xs font-medium leading-relaxed text-zinc-500">
          Escribe el número del episodio y salta directo.
        </p>
        <form
          className="flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            const n = parseInt(salto, 10);
            if (Number.isFinite(n)) irAEpisodio(n);
          }}
        >
          <input
            value={salto}
            onChange={(e) => setSalto(e.target.value.replace(/\D/g, ""))}
            inputMode="numeric"
            placeholder="Nº"
            aria-label="Número de episodio"
            className="h-11 w-16 border border-white/12 bg-[#141418] text-center text-sm font-black italic text-white placeholder:text-zinc-600 focus:border-[#FF3D00]/60 focus:outline-none"
            style={{ clipPath: corte(8) }}
          />
          <BotonCorte etiqueta="Ir al episodio" type="submit">
            <IconoBuscar tamano={16} />
          </BotonCorte>
        </form>
      </div>

      {/* Episodios */}
      <Seccion
        titulo="Episodios"
        subtitulo={
          sinFuentes
            ? "Sin fuente hispana todavía — se re-busca al abrir"
            : `${eps.length} episodios · ${vistos} vistos${d.latinoHasta ? ` · doblaje hasta el ${d.latinoHasta}` : ""}`
        }
        accion={
          !sinFuentes && (
            <AccionSeccion
              onClick={() => {
                const idx = eps.findIndex((e) => e.numero === epActual);
                irAEpisodio(eps[Math.max(0, idx)]?.numero ?? 1);
              }}
            >
              Continuar
            </AccionSeccion>
          )
        }
      >
        {sinFuentes ? (
          <div
            className="flex items-start gap-4 border border-dashed border-white/12 bg-[#101012]/70 p-6"
            style={{ clipPath: corte(18) }}
          >
            <span
              className="flex h-12 w-12 shrink-0 items-center justify-center text-[#FF3D00]"
              style={{ background: FRANJAS_PELIGRO, clipPath: corte(12) }}
            >
              <IconoInfo tamano={22} />
            </span>
            <div>
              <p className="text-sm font-black uppercase italic tracking-tight text-zinc-200">
                Aún no hay fuente hispana
              </p>
              <p className="mt-1 max-w-xl text-sm leading-relaxed text-zinc-500">
                Esta es la ficha oficial del anime. Las fuentes lo tendrán cuando lo publiquen;
                ANIMAX re-busca automáticamente cada vez que abres esta página.
              </p>
              <BotonAng variante="superficie" tam="sm" className="mt-3" onClick={() => void anime.refetch()}>
                <IconoRefrescar tamano={13} /> Reintentar búsqueda
              </BotonAng>
            </div>
          </div>
        ) : (
          <>
            {/* Últimos episodios en carrusel */}
            <Carrusel>
              {eps.slice(-10).map((ep) => {
                const visto = episodioVisto(usuario, slug, ep.numero);
                return (
                  <button
                    key={ep.numero}
                    type="button"
                    onClick={() => irAEpisodio(ep.numero)}
                    className={`w-[218px] shrink-0 snap-start text-left transition-transform hover:-translate-y-1 focus-visible:outline-none sm:w-[252px] ${
                      epActual === ep.numero ? "outline outline-2 outline-[#FF3D00]" : ""
                    }`}
                    aria-label={`Reproducir episodio ${ep.numero}${ep.titulo ? `: ${ep.titulo}` : ""}`}
                  >
                    <div
                      className="relative aspect-video overflow-hidden border border-white/10"
                      style={{ clipPath: corte(14) }}
                    >
                      <Imagen src={portada} alt="" className="h-full w-full opacity-80" />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/85 to-black/10" />
                      {visto && (
                        <Sello tono="verde" className="absolute left-2 top-2">
                          Visto
                        </Sello>
                      )}
                      {ep.idioma === "latino" && (
                        <Sello tono="senal" className="absolute right-2 top-2">
                          LAT
                        </Sello>
                      )}
                      <span
                        className="absolute bottom-2 left-2 flex h-9 w-9 items-center justify-center text-xs font-black italic text-[#1A0500]"
                        style={{ background: DEGRADADO_SENAL, clipPath: corte(8) }}
                      >
                        {ep.numero}
                      </span>
                      <span className="absolute bottom-3 left-14 flex items-center gap-1 text-[10px] font-black uppercase tracking-wider text-white/90">
                        <IconoPlay tamano={10} />
                        {epActual === ep.numero ? "En curso" : "Ver"}
                      </span>
                    </div>
                    <p className="mt-2 line-clamp-1 text-sm font-black italic text-zinc-200">
                      {ep.titulo || `Episodio ${ep.numero}`}
                    </p>
                    <p className="mt-0.5 text-[11px] font-bold text-zinc-600">
                      {ep.fecha
                        ? new Date(ep.fecha).toLocaleDateString("es", { day: "numeric", month: "short" })
                        : "—"}
                    </p>
                  </button>
                );
              })}
            </Carrusel>

            {/* Rejilla de salto rápido */}
            <div
              className="grid max-h-72 grid-cols-5 gap-2 overflow-y-auto border border-white/8 bg-[#101012] p-3 sm:grid-cols-8 md:grid-cols-10 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
              style={{ clipPath: corte(16) }}
            >
              {epsBloque.map((ep) => {
                const visto = episodioVisto(usuario, slug, ep.numero) && epActual !== ep.numero;
                return (
                  <button
                    key={ep.numero}
                    type="button"
                    onClick={() => irAEpisodio(ep.numero)}
                    title={ep.titulo ? `Episodio ${ep.numero}: ${ep.titulo}` : `Episodio ${ep.numero}`}
                    aria-label={`Reproducir episodio ${ep.numero}${visto ? " (visto)" : ""}`}
                    className={`relative flex h-11 items-center justify-center border text-sm font-black italic transition-all hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF3D00] ${
                      epActual === ep.numero
                        ? "border-[#FF3D00] bg-[#FF3D00] text-[#1A0500]"
                        : visto
                          ? "border-emerald-600/50 bg-emerald-950/30 text-emerald-300/80"
                          : ep.idioma === "latino"
                            ? "border-[#FF3D00]/40 bg-[#FF3D00]/10 text-[#FF3D00]"
                            : "border-white/10 bg-[#141418] text-zinc-300"
                    }`}
                    style={{ clipPath: corte(9) }}
                  >
                    {ep.numero}
                    {visto && (
                      <span className="absolute -right-0.5 -top-0.5 flex h-4 w-4 items-center justify-center bg-emerald-400 text-emerald-950" style={{ clipPath: corte(4) }}>
                        <IconoCheque tamano={10} strokeWidth={3} />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Bloques 1-100 / 101-200 */}
            {eps.length > TAMANO_BLOQUE && (
              <div className="flex flex-wrap items-center gap-2">
                {Array.from({ length: totalBloques }, (_, i) => {
                  const desde = i * TAMANO_BLOQUE + 1;
                  const hasta = Math.min((i + 1) * TAMANO_BLOQUE, eps.length);
                  return (
                    <button
                      key={i}
                      type="button"
                      onClick={() => setBloque(i)}
                      className={`min-h-9 px-4 text-[11px] font-black italic tracking-wide transition-all ${
                        i === bloque
                          ? "bg-[#FF3D00] text-[#1A0500]"
                          : "border border-white/10 bg-[#141418] text-zinc-400 hover:border-[#FF3D00]/50 hover:text-white"
                      }`}
                      style={{ clipPath: corte(8) }}
                    >
                      {desde}–{hasta}
                    </button>
                  );
                })}
              </div>
            )}
          </>
        )}
      </Seccion>
    </div>
  );
}
