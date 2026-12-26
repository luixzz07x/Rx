"use client";

/* ============================================================
 * ANIMAX CLÁSICO · VISTA INICIO
 * Búsqueda + categorías + hero + continuar viendo + feed en
 * vivo + populares + universos. Todo se auto-refresca.
 * ============================================================ */

import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { esLatino, navegar, useCurados, useFranquicias, useUltimos, type TarjetaAnime } from "./api";
import { borrarProgreso, useUsuario } from "./usuario";
import {
  BotonCircularX,
  Chip,
  EstadoError,
  EsqueletoFila,
  Fila,
  Latido,
  Seccion,
} from "./nucleo";
import { Hero, PosterAnime, TarjetaEpisodio, TarjetaFranquicia } from "./tarjetas";
import {
  IconoBuscar,
  IconoFuego,
  IconoGlobo,
  IconoMiLista,
  IconoPelicula,
  IconoReloj,
  IconoTurbulencia,
} from "./iconos";

export function VistaInicio() {
  const ultimos = useUltimos();
  const curados = useCurados();
  const franquicias = useFranquicias();
  const usuario = useUsuario();

  const continuar = useMemo(
    () => Object.values(usuario.progreso).sort((a, b) => b.actualizado - a.actualizado).slice(0, 12),
    [usuario.progreso]
  );

  const hero =
    ultimos.data?.populares.find((t) => t.portada && t.disponible !== false) ??
    ultimos.data?.populares[0];

  return (
    <div className="space-y-8 sm:space-y-10">
      {/* Búsqueda */}
      <section aria-label="Buscar anime">
        <a
          href="#/buscar"
          className="flex h-14 w-full items-center gap-3 rounded-2xl border border-white/10 bg-[#101018] px-5 text-left transition-all hover:border-[#FFD400]/50 hover:bg-[#14141e] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFD400]"
        >
          <span className="text-[#FFD400]">
            <IconoBuscar tamano={21} />
          </span>
          <span className="flex-1 text-sm font-medium text-zinc-500">
            Busca tu anime, película o serie…
          </span>
          <span className="rounded-md bg-[#FFD400] px-2 py-1 text-[10px] font-black uppercase tracking-widest text-[#141005]">
            Ultra
          </span>
        </a>
      </section>

      {/* Categorías */}
      <Seccion titulo="Explorar">
        <Fila>
          <Chip icono={<IconoMiLista tamano={16} />} onClick={() => navegar("/descubrir")}>
            Tendencias
          </Chip>
          <Chip icono={<IconoGlobo tamano={16} />} onClick={() => navegar("/latino")}>
            Latino
          </Chip>
          <Chip icono={<IconoTurbulencia tamano={16} />} onClick={() => navegar("/sub")}>
            Subtitulado
          </Chip>
          <Chip icono={<IconoPelicula tamano={16} />} onClick={() => navegar("/peliculas")}>
            Películas
          </Chip>
        </Fila>
      </Seccion>

      {/* Hero */}
      <section aria-label="Lo más popular">
        {ultimos.isLoading ? (
          <div className="aspect-[16/10] w-full animate-pulse rounded-2xl bg-[#101018] sm:aspect-[16/7]" />
        ) : hero ? (
          <Hero tarjeta={hero} />
        ) : null}
      </section>

      {/* Continuar viendo */}
      {continuar.length > 0 && (
        <Seccion
          titulo="Continuar viendo"
          accion={
            <BotonCircularX
              etiqueta="Borrar historial de progreso"
              onClick={() => {
                continuar.forEach((c) => borrarProgreso(c.slug));
                toast.info("Progreso borrado", {
                  description: "Tu lista de continuar viendo quedó limpia",
                });
              }}
            />
          }
        >
          <Fila>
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
          </Fila>
        </Seccion>
      )}

      {/* Feed en vivo */}
      <Seccion
        titulo="Últimos episodios"
        accion={
          <div className="flex items-center gap-3">
            <IndicadorEnVivo
              actualizado={ultimos.dataUpdatedAt}
              actualizando={ultimos.isFetching}
              error={ultimos.isError}
            />
            <a
              href="#/descubrir"
              className="text-[10px] font-black uppercase tracking-[0.18em] text-zinc-500 transition-colors hover:text-[#FFD400]"
            >
              Ver todo
            </a>
          </div>
        }
      >
        {ultimos.isLoading ? (
          <EsqueletoFila alto="h-[176px] sm:h-[186px]" />
        ) : ultimos.isError ? (
          <EstadoError
            titulo="El feed no cargó"
            texto="Las fuentes están tardando. Reintenta en un momento."
            onReintentar={() => void ultimos.refetch()}
          />
        ) : (
          <Fila>
            {(ultimos.data?.episodios ?? []).slice(0, 18).map((ep, i) => (
              <TarjetaEpisodio key={`${ep.slug}-${ep.numero}-${ep.fuente}-${i}`} ep={ep} />
            ))}
          </Fila>
        )}
      </Seccion>

      {/* Populares */}
      <Seccion titulo="Lo más popular">
        {ultimos.isLoading ? (
          <EsqueletoFila />
        ) : (
          <Fila>
            {(ultimos.data?.populares ?? []).slice(0, 14).map((t) => (
              <PosterAnime key={t.slug} tarjeta={t} />
            ))}
          </Fila>
        )}
      </Seccion>

      {/* Universos */}
      {franquicias.data?.franquicias && franquicias.data.franquicias.length > 0 && (
        <Seccion titulo="Universos para maratonear">
          <Fila>
            {franquicias.data.franquicias.slice(0, 12).map((f) => (
              <TarjetaFranquicia
                key={f.id}
                id={f.id}
                nombre={f.nombre}
                descripcion={f.descripcion}
                total={f.entradas.length}
                portada={f.entradas[0]?.portada}
              />
            ))}
          </Fila>
        </Seccion>
      )}

      {/* Nota del reproductor */}
      <section className="flex items-start gap-4 rounded-2xl border border-[#FFD400]/20 bg-gradient-to-br from-[#FFD400]/[0.07] to-transparent p-5">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#FFD400]/15 text-[#FFD400]">
          <IconoReloj tamano={21} />
        </div>
        <div>
          <p className="text-xs font-black uppercase tracking-[0.18em] text-[#FFD400]">
            Reproductor ANIMAX
          </p>
          <p className="mt-1 text-xs leading-relaxed text-zinc-400">
            Búfer adelantado de <b className="text-zinc-200">45-90 s</b>: el video viaja por delante
            de lo que ves, así el wifi malo ya no corta la escena. Si un servidor cae,{" "}
            <b className="text-zinc-200">cambia solo</b> a otro sin que lo notes.
          </p>
        </div>
      </section>
    </div>
  );
}

/* ── Indicador del feed en vivo ── */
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
      <span className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-widest text-[#FF3D5A]">
        <span className="h-1.5 w-1.5 rounded-full bg-[#FF3D5A]" aria-hidden />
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
      className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-widest text-zinc-500"
      title="El feed se actualiza solo cada 90 segundos y al volver a la app"
    >
      <Latido tono={actualizando ? "acento" : "verde"} />
      {texto}
    </span>
  );
}
