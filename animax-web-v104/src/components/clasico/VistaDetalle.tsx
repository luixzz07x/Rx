"use client";

/* ============================================================
 * ANIMAX CLÁSICO · VISTA DETALLE
 * Ficha del anime: ambiente difuso, temporadas navegables,
 * carrusel de episodios, rejilla de salto rápido, precalenta-
 * miento instantáneo del episodio a reproducir.
 * ============================================================ */

import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
  navegar,
  precalentarCarrera,
  precalentarServidores,
  useAnime,
} from "./api";
import {
  aplicarPreferenciaIdioma,
  alternarFavorito,
  contarVistos,
  episodioVisto,
  esFavorito,
  useUsuario,
} from "./usuario";
import { Boton, EstadoError, Imagen, Sello, Seccion, SCROLL_OCULTO, Fila } from "./nucleo";
import {
  IconoAlerta,
  IconoCorazon,
  IconoCorazonLleno,
  IconoEpisodios,
  IconoPlay,
  IconoVisto,
  IconoVolver,
} from "./iconos";

const TAMANO_BLOQUE = 100;

export function VistaDetalle({ slug }: { slug: string }) {
  const anime = useAnime(slug);
  const usuario = useUsuario();
  const [bloque, setBloque] = useState(0);
  const [salto, setSalto] = useState("");

  /* Lista de episodios memoizada SIEMPRE (reglas de hooks: ningún
   * hook puede ir detrás de un return condicional). */
  const eps = useMemo(
    () =>
      anime.data
        ? aplicarPreferenciaIdioma([...anime.data.episodios].sort((a, b) => a.numero - b.numero))
        : [],
    [anime.data]
  );

  /* Precalentamiento agresivo: al abrir la ficha ya se calientan
   * el episodio 1 y el último visto → reproducción instantánea. */
  useEffect(() => {
    if (!anime.data) return;
    precalentarServidores(slug, 1);
    precalentarCarrera(slug, [1]);
    const ultimo = usuario.progreso[slug]?.ep;
    if (ultimo && ultimo > 1) {
      precalentarServidores(slug, ultimo);
      precalentarCarrera(slug, [ultimo]);
    }
  }, [anime.data, slug, usuario.progreso]);

  if (anime.isLoading) return <EsqueletoDetalle />;

  if (anime.isError || !anime.data) {
    return (
      <EstadoError
        titulo="No se pudo abrir la ficha"
        texto="Las fuentes están tardando más de la cuenta. Reintenta: ANIMAX re-busca en vivo."
        onReintentar={() => void anime.refetch()}
      />
    );
  }

  const d = anime.data;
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

  return (
    <div className="space-y-7">
      {/* Ambiente */}
      <div className="relative -mx-4 -mt-5 sm:-mx-6 sm:-mt-7">
        <div className="relative h-52 overflow-hidden sm:h-72">
          <Imagen
            src={d.banner || portada}
            alt=""
            className="absolute inset-0 h-full w-full scale-110 object-cover opacity-50 blur-2xl"
          />
          <div className="absolute inset-0 bg-gradient-to-b from-[#060609]/30 via-[#060609]/80 to-[#060609]" />
          <div className="absolute left-4 top-4 sm:left-6">
            <Boton
              variante="fantasma"
              tam="icono"
              etiqueta="Volver al inicio"
              onClick={() => navegar("/")}
              className="border border-white/10 bg-[#060609]/60 backdrop-blur"
            >
              <IconoVolver tamano={19} />
            </Boton>
          </div>
        </div>
      </div>

      {/* Ficha */}
      <div className="-mt-24 flex flex-col gap-5 sm:-mt-32 sm:flex-row sm:items-end">
        <div className="mx-auto w-[148px] shrink-0 sm:mx-0 sm:w-[186px]">
          <div className="relative aspect-[2/3] overflow-hidden rounded-2xl border border-white/10 shadow-[0_24px_60px_-20px_#000]">
            <Imagen src={portada} alt={`Portada de ${d.titulo}`} className="h-full w-full" prioridad />
            {pctSerie > 0 && (
              <div className="absolute inset-x-0 bottom-0 h-[4px] bg-white/10">
                <div className="h-full bg-[#FFD400]" style={{ width: `${pctSerie * 100}%` }} />
              </div>
            )}
          </div>
        </div>
        <div className="min-w-0 flex-1 space-y-3 pt-1">
          <h1 className="text-2xl font-black uppercase leading-[0.95] tracking-tight text-white sm:text-4xl">
            {d.titulo}
          </h1>
          <div className="flex flex-wrap items-center gap-2">
            {d.puntuacion != null && d.puntuacion > 0 && (
              <span className="flex items-center gap-1.5 rounded-full bg-[#FFD400]/10 px-2.5 py-1 text-[11px] font-black text-[#FFD400]">
                ★ {d.puntuacion.toFixed(1)}
              </span>
            )}
            {d.anio ? <Sello>{d.anio}</Sello> : null}
            {d.estado ? <Sello>{d.estado}</Sello> : null}
            <Sello tono={d.idioma === "latino" || d.idioma === "dual" ? "latino" : "sub"}>
              {d.idioma === "latino" ? "Latino" : d.idioma === "dual" ? "Latino + Sub" : "Sub"}
            </Sello>
            {d.totalEpisodios > 0 && <Sello>{d.totalEpisodios} eps</Sello>}
          </div>
        </div>
      </div>

      {/* Acciones */}
      <div className="flex flex-wrap items-center gap-2.5">
        <Boton
          tam="lg"
          onClick={() => {
            if (sinFuentes) {
              void anime.refetch();
              toast.info("Buscando fuentes vivas…", {
                description: "UltraSearch re-sondea todas las fuentes para este título.",
              });
              return;
            }
            navegar(`/ver/${encodeURIComponent(slug)}/${epActual}`);
          }}
        >
          <IconoPlay tamano={17} />
          {sinFuentes
            ? "Buscar fuentes y reproducir"
            : progreso
              ? `Reanudar episodio ${epActual}`
              : "Reproducir episodio 1"}
        </Boton>
        <Boton
          variante="borde"
          tam="lg"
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
          {esFav ? <IconoCorazonLleno tamano={15} /> : <IconoCorazon tamano={15} />}
          {esFav ? "En mi lista" : "Mi lista"}
        </Boton>
        <Boton
          variante="borde"
          tam="lg"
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
          Compartir
        </Boton>
      </div>

      {/* Sinopsis */}
      <Seccion titulo="Sinopsis">
        <div className="rounded-2xl border border-white/[0.07] bg-[#101018] p-5">
          <p className="text-sm leading-relaxed text-zinc-400">
            {d.sinopsisEs || d.sinopsis || "Sin sinopsis disponible todavía."}
          </p>
          {d.estudio && (
            <p className="mt-3 text-[10px] font-black uppercase tracking-[0.2em] text-zinc-600">
              Estudio · {d.estudio}
            </p>
          )}
          {d.tituloEn && d.tituloEn !== d.titulo && (
            <p className="mt-1 text-[10px] font-black uppercase tracking-[0.2em] text-zinc-600">
              También conocida como · {d.tituloEn}
            </p>
          )}
        </div>
      </Seccion>

      {/* Géneros */}
      {d.generos.length > 0 && (
        <Seccion titulo="Géneros">
          <Fila>
            {d.generos.map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => navegar(`/genero/${encodeURIComponent(g)}`)}
                className="min-h-9 shrink-0 rounded-full border border-white/10 bg-white/[0.04] px-4 text-[10px] font-black uppercase tracking-[0.14em] text-zinc-300 transition-all hover:border-[#FFD400]/50 hover:text-[#FFD400] active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFD400]"
              >
                {g}
              </button>
            ))}
          </Fila>
        </Seccion>
      )}

      {/* Temporadas */}
      {d.temporadas && d.temporadas.length > 1 && (
        <Seccion titulo="Cambiar temporada">
          <Fila>
            {d.temporadas.map((t) => (
              <button
                key={t.anilistId}
                type="button"
                onClick={() => navegar(`/anime/${encodeURIComponent(`anilist:${t.anilistId}`)}`)}
                className={`flex w-[200px] shrink-0 flex-col gap-1.5 rounded-xl border p-4 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFD400] ${
                  t.actual
                    ? "border-[#FFD400]/70 bg-[#FFD400]/[0.08]"
                    : "border-white/[0.08] bg-[#101018] hover:border-[#FFD400]/40"
                }`}
              >
                <span className="flex items-center gap-2">
                  <span className={`h-2 w-2 rounded-full ${t.actual ? "bg-[#FFD400]" : "bg-zinc-700"}`} />
                  <span className="line-clamp-2 text-xs font-black uppercase tracking-wide text-white">
                    {t.titulo}
                  </span>
                </span>
                <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                  {t.formato === "MOVIE" ? "Película" : "Temporada"}
                  {t.anio ? ` · ${t.anio}` : ""}
                  {t.totalEpisodios ? ` · ${t.totalEpisodios} eps` : ""}
                </span>
              </button>
            ))}
          </Fila>
        </Seccion>
      )}

      {/* Salto rápido */}
      {!sinFuentes && (
        <div className="flex items-center gap-3 rounded-2xl border border-white/[0.07] bg-[#101018] p-3.5">
          <span className="text-[#FFD400]">
            <IconoEpisodios tamano={19} />
          </span>
          <p className="flex-1 text-xs font-medium text-zinc-500">
            Escribe el número del episodio y salta directo.
          </p>
          <form
            className="flex items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const n = parseInt(salto, 10);
              if (Number.isFinite(n) && n > 0) irAEpisodio(n);
            }}
          >
            <input
              value={salto}
              onChange={(e) => setSalto(e.target.value.replace(/\D/g, ""))}
              inputMode="numeric"
              placeholder="Nº"
              aria-label="Número de episodio"
              className="h-10 w-16 rounded-xl border border-white/10 bg-[#14141c] text-center text-sm font-bold text-white placeholder:text-zinc-600 focus:border-[#FFD400]/60 focus:outline-none"
            />
            <Boton tam="sm" tipo="submit">
              Ir
            </Boton>
          </form>
        </div>
      )}

      {/* Episodios */}
      <Seccion
        titulo="Episodios"
        accion={
          eps.length > TAMANO_BLOQUE ? (
            <div className="flex gap-1.5">
              {Array.from({ length: totalBloques }).map((_, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => setBloque(i)}
                  aria-label={`Bloque ${i + 1}: episodios ${i * TAMANO_BLOQUE + 1} a ${(i + 1) * TAMANO_BLOQUE}`}
                  className={`h-8 min-w-8 rounded-lg px-2 text-[10px] font-black transition-all ${
                    bloque === i
                      ? "bg-[#FFD400] text-[#141005]"
                      : "bg-white/[0.05] text-zinc-500 hover:text-white"
                  }`}
                >
                  {i * TAMANO_BLOQUE + 1}-{Math.min((i + 1) * TAMANO_BLOQUE, eps.length)}
                </button>
              ))}
            </div>
          ) : undefined
        }
      >
        {sinFuentes ? (
          <div className="flex items-start gap-4 rounded-2xl border border-dashed border-white/10 bg-[#101018]/60 p-6">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#FFD400]/10 text-[#FFD400]">
              <IconoAlerta tamano={21} />
            </span>
            <div>
              <p className="text-sm font-black uppercase tracking-wide text-zinc-200">
                Aún no hay fuente hispana
              </p>
              <p className="mt-1 max-w-xl text-xs leading-relaxed text-zinc-500">
                Esta es la ficha oficial del anime. Las fuentes lo tendrán cuando lo publiquen;
                ANIMAX re-busca automáticamente cada vez que abres esta página.
              </p>
              <Boton variante="borde" tam="sm" className="mt-3" onClick={() => void anime.refetch()}>
                Reintentar búsqueda
              </Boton>
            </div>
          </div>
        ) : (
          <>
            {/* Carrusel: últimos 10 */}
            <Fila>
              {eps.slice(-10).map((ep) => {
                const visto = episodioVisto(usuario, slug, ep.numero);
                return (
                  <button
                    key={ep.numero}
                    type="button"
                    onClick={() => irAEpisodio(ep.numero)}
                    aria-label={`Reproducir episodio ${ep.numero}`}
                    className={`w-[218px] shrink-0 snap-start rounded-xl text-left transition-transform hover:scale-[1.02] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFD400] sm:w-[248px] ${
                      epActual === ep.numero ? "ring-2 ring-[#FFD400]" : ""
                    }`}
                  >
                    <div className="relative aspect-video overflow-hidden rounded-xl border border-white/[0.08]">
                      <Imagen src={portada} alt="" className="h-full w-full opacity-80" />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/85 to-black/10" />
                      {visto && (
                        <Sello tono="verde" className="absolute left-2 top-2">
                          Visto
                        </Sello>
                      )}
                      {ep.idioma === "latino" && (
                        <Sello tono="latino" className="absolute right-2 top-2">
                          LAT
                        </Sello>
                      )}
                      <span className="absolute bottom-2 left-2 flex h-9 w-9 items-center justify-center rounded-full bg-[#FFD400] text-xs font-black text-[#141005]">
                        {ep.numero}
                      </span>
                      <span className="absolute bottom-3.5 left-14 flex items-center gap-1 text-[10px] font-black uppercase tracking-widest text-white/90">
                        <IconoPlay tamano={10} />
                        {epActual === ep.numero ? "En curso" : "Ver"}
                      </span>
                    </div>
                    <p className="mt-2 line-clamp-1 text-xs font-bold text-zinc-200">
                      {ep.titulo || `Episodio ${ep.numero}`}
                    </p>
                    <p className="mt-0.5 text-[10px] text-zinc-600">
                      {ep.fecha
                        ? new Date(ep.fecha).toLocaleDateString("es", { day: "numeric", month: "short" })
                        : "—"}
                    </p>
                  </button>
                );
              })}
            </Fila>

            {/* Rejilla completa */}
            <div
              className={`grid max-h-72 grid-cols-6 gap-2 overflow-y-auto rounded-2xl border border-white/[0.07] bg-[#101018] p-3 sm:grid-cols-9 md:grid-cols-11 ${SCROLL_OCULTO}`}
            >
              {epsBloque.map((ep) => {
                const visto = episodioVisto(usuario, slug, ep.numero) && epActual !== ep.numero;
                return (
                  <button
                    key={ep.numero}
                    type="button"
                    onClick={() => irAEpisodio(ep.numero)}
                    title={ep.titulo ? `Ep. ${ep.numero}: ${ep.titulo}` : `Episodio ${ep.numero}`}
                    aria-label={`Ir al episodio ${ep.numero}`}
                    className={`relative flex h-11 items-center justify-center rounded-lg text-sm font-black transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFD400] ${
                      epActual === ep.numero
                        ? "bg-[#FFD400] text-[#141005]"
                        : visto
                          ? "bg-emerald-400/10 text-emerald-300/80 hover:bg-emerald-400/20"
                          : "bg-white/[0.05] text-zinc-300 hover:bg-white/[0.12] hover:text-white"
                    }`}
                  >
                    {ep.numero}
                    {visto && (
                      <span className="absolute right-1 top-1 text-emerald-400">
                        <IconoVisto tamano={10} />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
            {eps.length > TAMANO_BLOQUE && (
              <p className="px-1 text-[10px] font-semibold uppercase tracking-widest text-zinc-600">
                {eps.length} episodios · {vistos} vistos
                {d.latinoHasta ? ` · doblaje latino hasta el ${d.latinoHasta}` : ""}
              </p>
            )}
          </>
        )}
      </Seccion>
    </div>
  );
}

/* ── Esqueleto de la ficha ── */
function EsqueletoDetalle() {
  return (
    <div className="space-y-6">
      <div className="h-52 w-full animate-pulse rounded-2xl bg-[#101018] sm:h-72" />
      <div className="flex gap-5">
        <div className="h-[210px] w-[140px] shrink-0 animate-pulse rounded-2xl bg-[#101018] sm:h-[264px] sm:w-[176px]" />
        <div className="flex-1 space-y-4 pt-2">
          <div className="h-7 w-2/3 animate-pulse rounded-full bg-[#101018]" />
          <div className="h-4 w-1/2 animate-pulse rounded-full bg-[#101018]" />
          <div className="h-4 w-1/3 animate-pulse rounded-full bg-[#101018]" />
        </div>
      </div>
      <div className="h-28 animate-pulse rounded-2xl bg-[#101018]" />
    </div>
  );
}
