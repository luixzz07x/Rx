"use client";

import { Play, Tag, Trash2 } from "lucide-react";
import {
  esIdiomaLatino,
  esIdiomaSub,
  navegar,
  useFranquicias,
  useGeneros,
  useUltimos,
  type AnimeCard,
  type Franquicia,
} from "./api";
import { Hero } from "./Hero";
import { Carrusel, ItemCarrusel } from "./Carrusel";
import { BadgeIdioma, TarjetaAnime, TarjetaEpisodio } from "./TarjetaAnime";
import {
  ErrorEstado,
  SkeletonCarrusel,
  SkeletonHero,
  VacioEstado,
} from "./Estados";
import {
  aplicarPreferenciaIdioma,
  listaContinuar,
  quitarProgreso,
  useUsuario,
  type ProgresoVideo,
} from "./usuario";
import { ImgPortada } from "./ImgPortada";

/* ============================================================
 * PORTADA — hero + continuar viendo + mi lista + carruseles +
 * universos en español + géneros
 * ============================================================ */

function SeccionCarrusel({
  titulo,
  verMas,
  cargando,
  error,
  reintentar,
  vacio,
  children,
}: {
  titulo: string;
  verMas?: () => void;
  cargando: boolean;
  error: boolean;
  reintentar?: () => void;
  vacio: boolean;
  children: React.ReactNode;
}) {
  if (cargando) {
    return (
      <section aria-label={titulo} className="space-y-3">
        <div className="h-6 w-40 animate-pulse rounded bg-zinc-800" />
        <SkeletonCarrusel />
      </section>
    );
  }
  if (error) {
    return (
      <section aria-label={titulo} className="space-y-3">
        <h2 className="text-lg font-bold text-zinc-100 sm:text-xl">{titulo}</h2>
        <ErrorEstado
          compacto
          mensaje="No se pudo cargar esta sección."
          onReintentar={reintentar}
        />
      </section>
    );
  }
  if (vacio) return null;
  return (
    <Carrusel titulo={titulo} verMas={verMas}>
      {children}
    </Carrusel>
  );
}

/* ── Continuar viendo: tarjeta horizontal con progreso ── */

function TarjetaContinuar({ p }: { p: ProgresoVideo }) {
  const pct =
    p.duracion > 0 ? Math.min(100, Math.round((p.posicion / p.duracion) * 100)) : 0;
  const minutos = Math.floor(p.posicion / 60);
  const segundos = Math.floor(p.posicion % 60);
  const tiempo = `${minutos}:${String(segundos).padStart(2, "0")}`;
  return (
    <div className="group relative w-full overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900 transition-all duration-200 hover:border-red-800">
      <button
        type="button"
        onClick={() => navegar(`/ver/${encodeURIComponent(p.slug)}/${p.ep}`)}
        aria-label={`Continuar ${p.titulo}, episodio ${p.ep}, te quedaste en ${tiempo}`}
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
          <div className="absolute right-1.5 top-1.5 flex items-center gap-1">
            <BadgeIdioma idioma={p.idioma} />
            <span className="inline-flex h-6 items-center rounded-md bg-red-600 px-2 text-xs font-bold text-white shadow-md">
              EP {p.ep}
            </span>
          </div>
          <div className="absolute inset-0 flex items-center justify-center opacity-0 transition-opacity duration-200 group-hover:opacity-100">
            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-red-600/90 text-white shadow-lg">
              <Play className="h-5 w-5 fill-current" aria-hidden="true" />
            </span>
          </div>
          <div className="absolute inset-x-0 bottom-0 z-10 p-2 pb-3">
            <p className="line-clamp-1 text-xs font-semibold leading-tight text-zinc-50 drop-shadow-sm">
              {p.titulo}
            </p>
            <p className="mt-0.5 text-[10px] text-zinc-400">
              Te quedaste en {tiempo} · {pct}%
            </p>
          </div>
          {/* Barra de progreso */}
          <div
            className="absolute inset-x-0 bottom-0 z-20 h-1 bg-zinc-800/80"
            role="progressbar"
            aria-label={`Visto al ${pct}%`}
            aria-valuenow={pct}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div className="h-full bg-red-600" style={{ width: `${pct}%` }} />
          </div>
        </div>
      </button>
      <button
        type="button"
        onClick={() => quitarProgreso(p.slug)}
        aria-label={`Quitar ${p.titulo} de continuar viendo`}
        className="absolute left-1.5 top-1.5 z-20 flex h-8 w-8 items-center justify-center rounded-full bg-zinc-950/80 text-zinc-400 backdrop-blur-sm opacity-100 transition-all hover:bg-red-600 hover:text-white focus-visible:opacity-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-red-500 sm:opacity-0 sm:group-hover:opacity-100"
      >
        <Trash2 className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}

/* ── Universos en español: tarjeta grande de franquicia ── */

function TarjetaUniverso({ f }: { f: Franquicia }) {
  const primera = f.entradas.find((e) => e.disponible) ?? f.entradas[0];
  const series = f.entradas.filter((e) => e.tipo === "serie").length;
  const peliculas = f.entradas.filter((e) => e.tipo === "pelicula").length;
  const subtitulo = [
    `${series} ${series === 1 ? "serie" : "series"}`,
    `${peliculas} ${peliculas === 1 ? "película" : "películas"}`,
    "en español",
  ].join(" · ");
  return (
    <button
      type="button"
      onClick={() => navegar(`/universo/${encodeURIComponent(f.id)}`)}
      aria-label={`Ver universo ${f.nombre}: ${subtitulo}`}
      className="group relative w-full overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900 text-left transition-all duration-200 hover:scale-[1.02] hover:border-red-800 hover:shadow-lg hover:shadow-red-950/40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-red-500"
    >
      <div className="relative aspect-video w-full overflow-hidden bg-zinc-800">
        <ImgPortada
          src={primera?.portada}
          alt={`Universo ${f.nombre}`}
          loading="lazy"
          decoding="async"
          className="h-full w-full object-cover transition-opacity duration-300 group-hover:opacity-90"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-zinc-950 via-zinc-950/50 to-zinc-950/10" />
        <div className="absolute inset-x-0 bottom-0 p-3">
          <p className="text-lg font-black leading-tight tracking-tight text-zinc-50 drop-shadow-md">
            {f.nombre}
          </p>
          <p className="mt-0.5 text-xs font-medium text-zinc-400">{subtitulo}</p>
        </div>
      </div>
    </button>
  );
}

export function Portada() {
  const ultimos = useUltimos();
  const generos = useGeneros();
  const franquicias = useFranquicias();
  const usuario = useUsuario();

  const episodios = ultimos.data?.episodios ?? [];
  const populares = ultimos.data?.populares ?? [];

  // ANTI-REPETIDOS EN PORTADA: el feed trae cada episodio publicado;
  // un anime con 3-4 caps nuevos llenaba la fila y parecía duplicado.
  // En la portada se muestran MÁX 2 episodios POR ANIME (los más
  // recientes); el feed completo sigue en /ultimos.
  const episodiosUnicos: typeof episodios = (() => {
    const porAnime = new Map<string, number>();
    const claveDe = (t: string) =>
      t
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/\(.*?\)|\[.*?\]/g, "")
        .replace(/\b(temporada|season|s)\s*(\d+)\b/g, " ")
        .replace(/[^a-z0-9\s]/g, "")
        .replace(/\s+/g, " ")
        .trim();
    return episodios.filter((e) => {
      const clave = claveDe(e.titulo);
      const n = porAnime.get(clave) ?? 0;
      if (n >= 2) return false;
      porAnime.set(clave, n + 1);
      return true;
    });
  })();

  // Continuar viendo: máximo 12, más recientes primero.
  const continuar = listaContinuar(usuario).slice(0, 12);

  // Mi lista: favoritos más recientes primero, convertidos a tarjetas.
  const tarjetasMiLista: AnimeCard[] = Object.values(usuario.favoritos)
    .sort((a, b) => b.agregado - a.agregado)
    .map((f) => ({
      titulo: f.titulo,
      slug: f.slug,
      portada: f.portada,
      generos: [],
      fuentes: [],
      idioma: f.idioma as AnimeCard["idioma"],
      totalEpisodios: f.totalEpisodios,
      tipo: f.tipo,
    }));

  // Universos en español.
  const universos = franquicias.data?.franquicias ?? [];
  const universosConstruyendo =
    franquicias.isLoading || (franquicias.data?.construyendo && universos.length === 0);

  const destacado: AnimeCard | null =
    populares.length > 0
      ? populares[0]
      : episodios.length > 0
        ? {
            titulo: episodios[0].titulo,
            slug: episodios[0].slug,
            portada: episodios[0].portada,
            generos: [],
            fuentes: [],
            idioma: (episodios[0].idioma.toLowerCase().includes("lat")
              ? "latino"
              : episodios[0].idioma.toLowerCase().includes("dual")
                ? "dual"
                : "sub") as AnimeCard["idioma"],
            episodioReciente: episodios[0].numero,
          }
        : null;

  const latinos = populares.filter((a) => esIdiomaLatino(a.idioma));
  const subs = populares.filter((a) => esIdiomaSub(a.idioma));

  // PREFERENCIA GLOBAL DE IDIOMA (idea 33): "solo_latino" oculta la fila
  // de subtitulado; "priorizar_latino" reordena tendencias con el doblaje
  // primero. El resto de filas ya son nativamente de un solo idioma.
  const ocultarSub = usuario.idiomaPreferido === "solo_latino";
  const priorizarLatino = usuario.idiomaPreferido === "priorizar_latino";

  // TENDENCIAS con orden PROPIO: mezcla INTERCALADA de latino + subtitulado
  // (1 latino, 1 sub, 1 latino…). Antes este carrusel repetía el MISMO
  // listado —mismo orden— de la fila Latino apilada justo debajo: parecía
  // contenido duplicado. Con el intercalado es un mix distinto y estable.
  // Con "priorizar_latino" el mix se reordena: primero todo el doblado.
  const tendencias: AnimeCard[] = (() => {
    const vistos = new Set<string>();
    const mezcla: AnimeCard[] = [];
    const max = Math.max(latinos.length, subs.length);
    for (let i = 0; i < max && mezcla.length < 12; i++) {
      for (const grupo of [latinos, subs]) {
        const item = grupo[i];
        if (item && !vistos.has(item.slug) && mezcla.length < 12) {
          vistos.add(item.slug);
          mezcla.push(item);
        }
      }
    }
    return priorizarLatino
      ? [...mezcla].sort((a, b) =>
          (a.idioma === "latino" || a.idioma === "dual" ? 0 : 1) -
          (b.idioma === "latino" || b.idioma === "dual" ? 0 : 1)
        )
      : mezcla;
  })();

  const chipsGeneros = (generos.data?.generos ?? [])
    .filter((g) => g.total > 0)
    .slice(0, 12);

  return (
    <div className="space-y-10">
      {/* HERO */}
      {ultimos.isLoading ? (
        <SkeletonHero />
      ) : ultimos.isError ? (
        <ErrorEstado
          mensaje={ultimos.error instanceof Error ? ultimos.error.message : "Error desconocido"}
          onReintentar={() => void ultimos.refetch()}
        />
      ) : destacado ? (
        <Hero anime={destacado} />
      ) : null}

      {/* CONTINUAR VIENDO (progreso local, sin login) */}
      <SeccionCarrusel
        titulo="Continuar viendo"
        cargando={false}
        error={false}
        vacio={continuar.length === 0}
      >
        {continuar.map((p) => (
          <ItemCarrusel key={p.slug}>
            <TarjetaContinuar p={p} />
          </ItemCarrusel>
        ))}
      </SeccionCarrusel>

      {/* MI LISTA (favoritos locales) */}
      <SeccionCarrusel
        titulo="Mi lista"
        verMas={() => navegar("/milista")}
        cargando={false}
        error={false}
        vacio={tarjetasMiLista.length === 0}
      >
        {tarjetasMiLista.map((card) => (
          <ItemCarrusel key={card.slug}>
            <TarjetaAnime card={card} />
          </ItemCarrusel>
        ))}
      </SeccionCarrusel>

      {/* ÚLTIMOS EPISODIOS (máx 2 por anime — sin repetidos visuales;
          con "solo latino" solo se muestran episodios doblados) */}
      <SeccionCarrusel
        titulo="Últimos episodios"
        verMas={() => navegar("/ultimos")}
        cargando={ultimos.isLoading}
        error={ultimos.isError}
        reintentar={() => void ultimos.refetch()}
        vacio={aplicarPreferenciaIdioma(episodiosUnicos, usuario.idiomaPreferido).length === 0}
      >
        {aplicarPreferenciaIdioma(episodiosUnicos, usuario.idiomaPreferido).map((ep) => (
          <ItemCarrusel key={`${ep.slug}-${ep.numero}-${ep.fuente}`}>
            <TarjetaEpisodio ep={ep} />
          </ItemCarrusel>
        ))}
      </SeccionCarrusel>

      {/* UNIVERSOS EN ESPAÑOL (franquicias completas) */}
      {universosConstruyendo ? (
        <section aria-label="Universos en español" className="space-y-3">
          <div className="h-6 w-48 animate-pulse rounded bg-zinc-800" />
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
            {Array.from({ length: 4 }, (_, i) => (
              <div
                key={i}
                className="aspect-video w-full animate-pulse rounded-xl bg-zinc-800"
              />
            ))}
          </div>
        </section>
      ) : universos.length > 0 ? (
        <section aria-label="Universos en español" className="space-y-3">
          <h2 className="text-lg font-bold tracking-tight text-zinc-100 sm:text-xl">
            Universos en español
          </h2>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
            {universos.map((f) => (
              <TarjetaUniverso key={f.id} f={f} />
            ))}
          </div>
        </section>
      ) : null}

      {/* TENDENCIAS (ranking propio por puntuación, máx 12, con Nº) */}
      <SeccionCarrusel
        titulo="Tendencias"
        cargando={ultimos.isLoading}
        error={ultimos.isError}
        reintentar={() => void ultimos.refetch()}
        vacio={tendencias.length === 0}
      >
        {tendencias.map((a, i) => (
          <ItemCarrusel key={a.slug}>
            <TarjetaAnime card={a} rango={i + 1} />
          </ItemCarrusel>
        ))}
      </SeccionCarrusel>

      {/* LATINO */}
      <SeccionCarrusel
        titulo="Latino"
        verMas={() => navegar("/latino")}
        cargando={ultimos.isLoading}
        error={ultimos.isError}
        reintentar={() => void ultimos.refetch()}
        vacio={latinos.length === 0}
      >
        {latinos.map((a) => (
          <ItemCarrusel key={a.slug}>
            <TarjetaAnime card={a} />
          </ItemCarrusel>
        ))}
      </SeccionCarrusel>

      {/* SUBTITULADO (oculto con la preferencia "solo latino") */}
      {!ocultarSub && (
        <SeccionCarrusel
          titulo="Subtitulado"
          verMas={() => navegar("/sub")}
          cargando={ultimos.isLoading}
          error={ultimos.isError}
          reintentar={() => void ultimos.refetch()}
          vacio={subs.length === 0}
        >
          {subs.map((a) => (
            <ItemCarrusel key={a.slug}>
              <TarjetaAnime card={a} />
            </ItemCarrusel>
          ))}
        </SeccionCarrusel>
      )}

      {/* EXPLORAR POR GÉNERO */}
      <section aria-label="Explorar por género" className="space-y-3">
        <h2 className="text-lg font-bold tracking-tight text-zinc-100 sm:text-xl">
          Explorar por género
        </h2>
        {generos.isLoading ? (
          <div className="flex flex-wrap gap-2">
            {Array.from({ length: 10 }, (_, i) => (
              <div key={i} className="h-9 w-24 animate-pulse rounded-full bg-zinc-800" />
            ))}
          </div>
        ) : chipsGeneros.length === 0 ? (
          <VacioEstado
            titulo="Sin géneros disponibles"
            mensaje="Todavía no hay catálogo suficiente para mostrar géneros."
          />
        ) : (
          <div className="flex flex-wrap gap-2">
            {chipsGeneros.map((g) => (
              <button
                key={g.nombre}
                type="button"
                onClick={() => navegar(`/genero/${encodeURIComponent(g.nombre)}`)}
                aria-label={`Ver animes del género ${g.nombre}, ${g.total} títulos`}
                className="inline-flex h-11 items-center gap-2 rounded-full border border-zinc-800 bg-zinc-900 px-4 text-sm font-medium text-zinc-300 transition-all hover:scale-[1.03] hover:border-red-700 hover:bg-red-950/40 hover:text-red-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-red-500"
              >
                <Tag className="h-3.5 w-3.5" aria-hidden="true" />
                {g.nombre}
                <span className="text-xs text-zinc-500">{g.total}</span>
              </button>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
