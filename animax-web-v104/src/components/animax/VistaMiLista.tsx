"use client";

import { Heart, History, Play, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { navegar, useUltimos, etiquetaIdioma } from "./api";
import {
  useUsuario,
  listaContinuar,
  quitarFavorito,
  quitarProgreso,
  type ProgresoVideo,
  type EntradaFavorito,
} from "./usuario";
import { BadgeIdioma } from "./TarjetaAnime";
import { ImgPortada } from "./ImgPortada";
import { SkeletonGrid, VacioEstado } from "./Estados";

/* ============================================================
 * VISTA MI LISTA — favoritos + continuar viendo + vistos
 * (todo local, sin login)
 * ============================================================ */

function TarjetaContinuar({ p }: { p: ProgresoVideo }) {
  const pct = p.duracion > 0 ? Math.min(100, Math.round((p.posicion / p.duracion) * 100)) : 0;
  const minutos = Math.floor(p.posicion / 60);
  const segundos = Math.floor(p.posicion % 60);
  return (
    <div className="group relative w-full overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900 transition-all duration-200 hover:border-red-800">
      <button
        type="button"
        onClick={() => navegar(`/ver/${encodeURIComponent(p.slug)}/${p.ep}`)}
        aria-label={`Continuar ${p.titulo}, episodio ${p.ep} en ${minutos}:${String(segundos).padStart(2, "0")}`}
        className="block w-full text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-red-500"
      >
        <div className="relative aspect-video w-full overflow-hidden bg-zinc-800">
          <ImgPortada
            src={p.portada}
            alt={`Portada de ${p.titulo}`}
            loading="lazy"
            decoding="async"
            className="h-full w-full object-cover transition-opacity group-hover:opacity-80"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-zinc-950/90 via-zinc-950/20 to-transparent" />
          <span className="absolute right-1.5 top-1.5 inline-flex h-6 items-center rounded-md bg-red-600 px-2 text-xs font-bold text-white shadow-md">
            EP {p.ep}
          </span>
          <div className="absolute left-1.5 bottom-1.5">
            <BadgeIdioma idioma={p.idioma} />
          </div>
          <div className="absolute inset-0 flex items-center justify-center opacity-0 transition-opacity group-hover:opacity-100">
            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-red-600/90 text-white shadow-lg">
              <Play className="h-5 w-5 fill-current" aria-hidden="true" />
            </span>
          </div>
          {/* Barra de progreso */}
          <div className="absolute inset-x-0 bottom-0 h-1.5 bg-zinc-800">
            <div className="h-full bg-red-600" style={{ width: `${pct}%` }} />
          </div>
        </div>
        <div className="space-y-0.5 p-2">
          <p className="line-clamp-1 text-xs font-semibold text-zinc-100">{p.titulo}</p>
          <p className="text-[10px] text-zinc-500">
            Te quedaste en {minutos}:{String(segundos).padStart(2, "0")} · {pct}%
          </p>
        </div>
      </button>
      <button
        type="button"
        onClick={() => quitarProgreso(p.slug)}
        aria-label={`Quitar ${p.titulo} de continuar viendo`}
        className="absolute left-1.5 top-1.5 flex h-8 w-8 items-center justify-center rounded-full bg-zinc-950/80 text-zinc-400 opacity-0 backdrop-blur-sm transition-all hover:bg-red-600 hover:text-white focus-visible:opacity-100 group-hover:opacity-100"
      >
        <Trash2 className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}

function TarjetaFavorito({ f }: { f: EntradaFavorito }) {
  return (
    <div className="group relative">
      <button
        type="button"
        onClick={() => navegar(`/anime/${encodeURIComponent(f.slug)}`)}
        aria-label={`Ver ${f.titulo}`}
        className="block w-full overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900 text-left transition-all duration-200 hover:scale-[1.03] hover:border-red-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-red-500"
      >
        <div className="relative aspect-[2/3] w-full overflow-hidden bg-zinc-800">
          <ImgPortada
            src={f.portada}
            alt={`Portada de ${f.titulo}`}
            loading="lazy"
            decoding="async"
            className="h-full w-full object-cover transition-opacity group-hover:opacity-90"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-zinc-950/90 via-zinc-950/10 to-transparent" />
          <div className="absolute left-1.5 top-1.5">
            <BadgeIdioma idioma={f.idioma} />
          </div>
          {f.tipo === "pelicula" && (
            <span className="absolute right-1.5 top-1.5 inline-flex h-5 items-center rounded bg-red-600 px-1.5 text-[10px] font-bold tracking-wide text-white shadow-sm">
              PELÍCULA
            </span>
          )}
          <div className="absolute inset-x-0 bottom-0 p-2">
            <p className="line-clamp-2 text-xs font-semibold leading-tight text-zinc-50 drop-shadow-sm">
              {f.titulo}
            </p>
          </div>
        </div>
      </button>
      <button
        type="button"
        onClick={() => {
          quitarFavorito(f.slug);
          toast.success(`"${f.titulo}" quitada de tu lista`);
        }}
        aria-label={`Quitar ${f.titulo} de mi lista`}
        className="absolute right-1.5 top-1.5 flex h-8 w-8 items-center justify-center rounded-full bg-zinc-950/80 text-red-400 opacity-0 backdrop-blur-sm transition-all hover:bg-red-600 hover:text-white focus-visible:opacity-100 group-hover:opacity-100"
      >
        <Heart className="h-4 w-4 fill-current" aria-hidden="true" />
      </button>
    </div>
  );
}

export function VistaMiLista() {
  const usuario = useUsuario();
  const continuar = listaContinuar(usuario);
  const favoritos = Object.values(usuario.favoritos).sort((a, b) => b.agregado - a.agregado);
  const totalVistos = Object.keys(usuario.vistos).length;
  const ultimos = useUltimos();

  const vacio = continuar.length === 0 && favoritos.length === 0;

  return (
    <div className="space-y-10">
      <div className="space-y-2">
        <h1 className="text-2xl font-black tracking-tight text-zinc-100 sm:text-3xl">
          <span className="mr-2 inline-flex h-8 items-center rounded bg-red-600 px-2 align-middle text-sm font-bold text-white">
            <Heart className="mr-1 h-4 w-4 fill-current" aria-hidden="true" />
            MÍA
          </span>
          Mi lista
        </h1>
        <p className="max-w-2xl text-sm text-zinc-400">
          Tus favoritos, lo que estabas viendo y tu historial — guardado en este dispositivo, sin
          cuenta ni contraseñas.
        </p>
        {totalVistos > 0 && (
          <p className="inline-flex items-center gap-1.5 rounded-full border border-zinc-800 bg-zinc-900 px-3 py-1 text-xs font-medium text-zinc-400">
            <History className="h-3.5 w-3.5 text-red-500" aria-hidden="true" />
            {totalVistos} episodio{totalVistos === 1 ? "" : "s"} visto{totalVistos === 1 ? "" : "s"} en total
          </p>
        )}
      </div>

      {vacio && !ultimos.isLoading ? (
        <VacioEstado
          titulo="Tu lista está vacía"
          mensaje='Toca el corazón ♡ en cualquier anime para guardarlo aquí. También aparecerá lo que estés viendo para continuar donde lo dejaste.'
        />
      ) : (
        <>
          {/* CONTINUAR VIENDO */}
          {continuar.length > 0 && (
            <section aria-label="Continuar viendo" className="space-y-3">
              <h2 className="text-lg font-bold tracking-tight text-zinc-100 sm:text-xl">
                Continuar viendo
              </h2>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
                {continuar.slice(0, 10).map((p) => (
                  <TarjetaContinuar key={p.slug} p={p} />
                ))}
              </div>
            </section>
          )}

          {/* FAVORITOS */}
          <section aria-label="Mis favoritos" className="space-y-3">
            <h2 className="text-lg font-bold tracking-tight text-zinc-100 sm:text-xl">
              Favoritos {favoritos.length > 0 && <span className="text-sm font-medium text-zinc-500">({favoritos.length})</span>}
            </h2>
            {favoritos.length === 0 ? (
              <p className="rounded-xl border border-dashed border-zinc-800 bg-zinc-900/40 p-4 text-sm text-zinc-500">
                Aún no tienes favoritos. Busca un anime (p. ej. One Piece) y toca el corazón para
                guardarlo.
              </p>
            ) : (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
                {favoritos.map((f) => (
                  <TarjetaFavorito key={f.slug} f={f} />
                ))}
              </div>
            )}
          </section>

          {/* Sugerencia cuando no hay nada */}
          {continuar.length === 0 && favoritos.length > 0 && (
            <section aria-label="Populares para empezar" className="space-y-3">
              <h2 className="text-lg font-bold tracking-tight text-zinc-100 sm:text-xl">
                Empieza a ver algo bueno
              </h2>
              {ultimos.isLoading ? (
                <SkeletonGrid n={6} />
              ) : (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
                  {(ultimos.data?.populares ?? []).slice(0, 12).map((a) => (
                    <button
                      key={a.slug}
                      type="button"
                      onClick={() => navegar(`/anime/${encodeURIComponent(a.slug)}`)}
                      className="overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900 text-left transition-all hover:scale-[1.03] hover:border-red-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-red-500"
                      aria-label={`Ver ${a.titulo}, ${etiquetaIdioma(a.idioma)}`}
                    >
                      <div className="relative aspect-[2/3] w-full overflow-hidden bg-zinc-800">
                        <ImgPortada
                          src={a.portada}
                          alt={`Portada de ${a.titulo}`}
                          loading="lazy"
                          decoding="async"
                          className="h-full w-full object-cover"
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-zinc-950/90 via-zinc-950/10 to-transparent" />
                        <div className="absolute inset-x-0 bottom-0 p-2">
                          <p className="line-clamp-2 text-xs font-semibold leading-tight text-zinc-50">
                            {a.titulo}
                          </p>
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </section>
          )}
        </>
      )}
    </div>
  );
}
