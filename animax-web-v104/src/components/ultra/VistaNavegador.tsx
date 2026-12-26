"use client";

/* ============================================================
 * ANIMAX v1.0.1 · MODO NAVEGADOR WEB («la web dentro de la app»)
 * ------------------------------------------------------------
 * Pedido literal de Sofia:
 *  «un modo para cambiar a modo navegador web; cuando yo busque
 *   por ejemplo One Piece el navegador me devuelva resultados
 *   como [Doblaje] One Piece y cuando entre a esa se ponga a
 *   reproducir automáticamente one piece en una página creada
 *   por mi navegador web que tenga selector de capítulo y más»
 *
 *  · Cromo de navegador REAL: atrás/adelante/recargar + barra
 *    de URL (animax://) + pestaña de identidad ANIMAX WEB.
 *  · Resultados como buscador: «[DOBLAJE] One Piece», «[SUB] …»
 *    con año, episodios y fuentes encontradas.
 *  · PÁGINA DE REPRODUCCIÓN propia del navegador: autoplay al
 *    entrar + selector de capítulos + conmutador LATINO/SUB +
 *    sinopsis + failover invisible entre rutas del mega.
 *  · Historial interno: atrás/adelante NO salen del navegador.
 * ============================================================ */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  fetchBuscar,
  navegar,
  urlStreamDe,
  useAnime,
  useCarrera,
  useServidores,
  type ServidorVideo,
} from "./api";
import { episodioVisto, guardarProgreso, marcarVisto, useUsuario } from "./usuario";
import { AnimaxReproductor } from "./AnimaxReproductor";
import { BotonAng, EstadoVacio, Sello } from "./nucleo";
import { DEGRADADO_SENAL, FRANJAS_PELIGRO, corte } from "./estilo";
import {
  IconoBuscar,
  IconoChevronDer,
  IconoChevronIzq,
  IconoFlechaAtras,
  IconoIdioma,
  IconoPlay,
  IconoRefrescar,
  IconoVivo,
  IconoX,
  MarcaAnimax,
} from "./iconos";

/* ── Página interna del navegador ──
 * "inicio" = buscador · "ver:{slug}:{ep}" = página de reproducción */
interface Pagina {
  tipo: "inicio" | "ver" | "web";
  slug?: string;
  ep?: number;
  consulta?: string;
  /** URL real de la web visitada (modo navegador de verdad). */
  webUrl?: string;
}

const claveDe = (s: ServidorVideo) => `${s.fuente}|${s.servidor}`;

/* ═══════════════ EL NAVEGADOR ═══════════════════════════ */

export function VistaNavegador({ inicioSlug, inicioEp }: { inicioSlug?: string; inicioEp?: number }) {
  const [historial, setHistorial] = useState<Pagina[]>(() =>
    inicioSlug
      ? [{ tipo: "inicio" }, { tipo: "ver", slug: inicioSlug, ep: inicioEp ?? 1 }]
      : [{ tipo: "inicio" }]
  );
  const [idx, setIdx] = useState(inicioSlug ? 1 : 0);
  const pagina = historial[idx] ?? historial[0];

  /* push de página nueva al historial del navegador */
  const abrir = useCallback(
    (nueva: Pagina) => {
      setHistorial((h) => [...h.slice(0, idx + 1), nueva]);
      setIdx((i) => i + 1);
    },
    [idx]
  );

  const atras = useCallback(() => setIdx((i) => Math.max(0, i - 1)), []);
  const adelante = useCallback(
    () => setIdx((i) => Math.min(historial.length - 1, i + 1)),
    [historial.length]
  );
  const recargar = useCallback(() => {
    setHistorial((h) => [...h]);
    setIdx((i) => i);
    window.dispatchEvent(new Event("animax-nav-recargar"));
  }, []);

  const urlVisible =
    pagina.tipo === "web"
      ? pagina.webUrl ?? ""
      : pagina.tipo === "ver"
        ? `animax://ver/${encodeURIComponent(pagina.slug ?? "")}/${pagina.ep ?? 1}`
        : pagina.consulta
          ? `animax://buscar?q=${encodeURIComponent(pagina.consulta)}`
          : "animax://inicio";

  return (
    <div className="flex min-h-[calc(100vh-2rem)] flex-col gap-3">
      {/* ══ CROMO DEL NAVEGADOR ══ */}
      <div
        className="sticky top-0 z-30 border border-white/10 bg-[#0B0B0C]/97 backdrop-blur-xl"
        style={{ clipPath: corte(14) }}
        role="toolbar"
        aria-label="Barra del navegador ANIMAX"
      >
        <div className="h-[3px] w-full" style={{ background: FRANJAS_PELIGRO }} aria-hidden />
        <div className="flex items-center gap-1.5 px-2 py-2 sm:gap-2 sm:px-3">
          <button
            type="button"
            onClick={atras}
            disabled={idx === 0}
            aria-label="Atrás"
            className="flex h-8 w-8 items-center justify-center text-zinc-300 transition-colors hover:text-[#FF3D00] disabled:opacity-25"
          >
            <IconoChevronIzq tamano={16} />
          </button>
          <button
            type="button"
            onClick={adelante}
            disabled={idx >= historial.length - 1}
            aria-label="Adelante"
            className="flex h-8 w-8 items-center justify-center text-zinc-300 transition-colors hover:text-[#FF3D00] disabled:opacity-25"
          >
            <IconoChevronDer tamano={16} />
          </button>
          <button
            type="button"
            onClick={recargar}
            aria-label="Recargar"
            className="flex h-8 w-8 items-center justify-center text-zinc-300 transition-colors hover:text-[#FF3D00]"
          >
            <IconoRefrescar tamano={14} />
          </button>
          {/* pastilla de URL */}
          <div
            className="flex h-9 min-w-0 flex-1 items-center gap-2 border border-white/10 bg-black/70 px-3"
            style={{ clipPath: corte(10) }}
            aria-label="Dirección"
          >
            <span className="flex h-4 w-4 shrink-0 items-center justify-center text-emerald-400">
              <IconoVivo tamano={10} />
            </span>
            <span className="truncate font-mono text-[11px] font-bold text-zinc-300">{urlVisible}</span>
          </div>
          <button
            type="button"
            onClick={() => navegar("/")}
            aria-label="Salir del navegador y volver a la app"
            title="Volver al modo app"
            className="flex h-8 w-8 items-center justify-center text-zinc-400 transition-colors hover:text-[#FF3D00]"
          >
            <IconoX tamano={14} />
          </button>
        </div>
      </div>

      {/* ══ CONTENIDO DE LA PÁGINA ══ */}
      {pagina.tipo === "inicio" ? (
        <PaginaInicio onAbrir={abrir} consultaInicial={pagina.consulta} />
      ) : pagina.tipo === "web" ? (
        <PaginaWeb key={pagina.webUrl} url={pagina.webUrl ?? ""} />
      ) : (
        <PaginaVer
          key={`${pagina.slug}-${pagina.ep}`}
          slug={pagina.slug ?? ""}
          ep={pagina.ep ?? 1}
          onAbrir={abrir}
        />
      )}
    </div>
  );
}

/* ═══════════════ PÁGINA INICIO: EL BUSCADOR ═════════════ */

function PaginaInicio({
  onAbrir,
  consultaInicial,
}: {
  onAbrir: (p: Pagina) => void;
  consultaInicial?: string;
}) {
  const [texto, setTexto] = useState(consultaInicial ?? "");
  const [consulta, setConsulta] = useState(consultaInicial ?? "");

  const resultados = useQuery({
    queryKey: ["animax", "nav-buscar", consulta],
    queryFn: () => fetchBuscar(consulta, 1),
    enabled: consulta.trim().length >= 2,
    staleTime: 300_000,
  });

  const lista = resultados.data?.resultados ?? [];

  return (
    <div className="flex flex-1 flex-col gap-6">
      {/* logo del buscador */}
      <div className="flex flex-col items-center gap-3 pt-4 sm:pt-8">
        <div className="flex items-center gap-3">
          <span className="text-[#FF3D00]">
            <MarcaAnimax tamano={40} />
          </span>
          <div className="flex flex-col leading-none">
            <span
              className="text-4xl font-black italic tracking-tighter text-white sm:text-5xl"
              style={{ textShadow: "3px 3px 0 rgba(255,61,0,0.55)" }}
            >
              ANIMAX
            </span>
            <span className="text-[10px] font-black uppercase italic tracking-[0.55em] text-[#FF8A4D]">
              navegador web
            </span>
          </div>
        </div>
        <p className="text-center text-[11px] font-bold uppercase italic tracking-widest text-zinc-500">
          busca · encuentra · reproduce al instante
        </p>
      </div>

      {/* caja de búsqueda */}
      <form
        className="mx-auto flex w-full max-w-2xl items-center gap-2"
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          const l = texto.trim();
          if (l.length < 2) return;
          // NAVEGACIÓN REAL: si es una URL, se abre la página web
          const esUrl =
            /^https?:\/\//i.test(l) ||
            (/^[a-z0-9-]+(\.[a-z0-9-]+)+(\/|:|$)/i.test(l) && !l.includes(" "));
          if (esUrl) {
            const destino = /^https?:\/\//i.test(l) ? l : `https://${l}`;
            onAbrir({ tipo: "web", webUrl: destino });
            return;
          }
          setConsulta(l);
        }}
      >
        <div
          className="flex h-12 flex-1 items-center gap-3 border border-white/10 bg-[#101012] pl-4 pr-2 transition-all focus-within:border-[#FF3D00]/70"
          style={{ clipPath: corte(14) }}
        >
          <span className="text-[#FF3D00]">
            <IconoBuscar tamano={18} />
          </span>
          <input
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            placeholder="Busca anime (One Piece…) o escribe una web (latanime.org)"
            aria-label="Buscar en el navegador ANIMAX o abrir una web"
            enterKeyHint="search"
            className="min-w-0 flex-1 bg-transparent text-sm font-bold italic text-zinc-100 placeholder:text-zinc-600 focus:outline-none"
          />
        </div>
        <BotonAng variante="senal" type="submit">
          Buscar
        </BotonAng>
      </form>

      {/* resultados estilo buscador web */}
      {resultados.isFetching && (
        <div className="mx-auto w-full max-w-2xl space-y-2.5">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="h-[74px] animate-pulse bg-[#101012]" style={{ clipPath: corte(10) }} />
          ))}
        </div>
      )}
      {!resultados.isFetching && consulta && lista.length === 0 && (
        <EstadoVacio
          icono={<IconoBuscar tamano={24} />}
          titulo="El navegador no encontró nada"
          texto="Prueba con otro nombre: los animes también se llaman por su nombre en japonés."
        />
      )}
      {lista.length > 0 && (
        <div className="mx-auto w-full max-w-2xl space-y-2.5" role="list" aria-label="Resultados de búsqueda">
          <p className="text-[10px] font-black uppercase italic tracking-widest text-zinc-600">
            {lista.length} resultados en la red ANIMAX · haz clic para reproducir automáticamente
          </p>
          {lista.map((r) => {
            const doblado = r.idioma === "latino" || r.idioma === "dual";
            return (
              <button
                key={r.slug}
                type="button"
                role="listitem"
                onClick={() => onAbrir({ tipo: "ver", slug: r.slug, ep: 1 })}
                className="group flex w-full items-center gap-3 border border-white/8 bg-[#101012] p-3 text-left transition-all hover:border-[#FF3D00]/60 hover:bg-[#141418]"
                style={{ clipPath: corte(12) }}
              >
                {/* miniatura */}
                <span
                  className="relative hidden h-[58px] w-[42px] shrink-0 overflow-hidden bg-[#1A1A1E] sm:block"
                  style={{ clipPath: corte(8) }}
                >
                  {r.portada ? (
                    <img
                      src={r.portada}
                      alt=""
                      loading="lazy"
                      className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-110"
                    />
                  ) : null}
                </span>
                <span className="min-w-0 flex-1">
                  {/* ══ EL TÍTULO COMO BUSCADOR: [DOBLAJE] One Piece ══ */}
                  <span className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`px-1.5 py-0.5 text-[9px] font-black uppercase italic tracking-wider ${
                        doblado ? "bg-[#FF3D00] text-[#1A0500]" : "bg-white/10 text-zinc-300"
                      }`}
                      style={{ clipPath: corte(5) }}
                    >
                      {doblado ? "DOBLAJE" : "SUB"}
                    </span>
                    <span className="truncate text-sm font-black uppercase italic tracking-tight text-white group-hover:text-[#FF8A4D]">
                      {r.titulo}
                    </span>
                  </span>
                  <span className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[10px] font-bold uppercase tracking-wider text-zinc-500">
                    <span className="text-emerald-400/90">animax://ver/{r.slug.replace(/^ded:/, "")}</span>
                    <span>{r.tipo === "pelicula" ? "película" : "serie"}</span>
                    {r.totalEpisodios ? <span>{r.totalEpisodios} eps</span> : null}
                    <span>{r.fuentes?.length ?? 0} rutas</span>
                  </span>
                </span>
                <span className="flex h-9 w-9 shrink-0 items-center justify-center bg-[#FF3D00]/15 text-[#FF3D00] transition-all group-hover:bg-[#FF3D00] group-hover:text-[#1A0500]">
                  <IconoPlay tamano={14} className="ml-0.5" />
                </span>
              </button>
            );
          })}
        </div>
      )}
      {!consulta && (
        <div className="mx-auto grid w-full max-w-2xl grid-cols-2 gap-2 pb-6 sm:grid-cols-4">
          {["One Piece", "Naruto", "Rent a Girlfriend", "Dragon Ball"].map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => {
                setTexto(s);
                setConsulta(s);
              }}
              className="border border-white/8 bg-[#101012] px-3 py-2.5 text-[11px] font-black uppercase italic tracking-wide text-zinc-400 transition-all hover:border-[#FF3D00]/60 hover:text-white"
              style={{ clipPath: corte(10) }}
            >
              {s}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/* ═══════════════ PÁGINA DE REPRODUCCIÓN (autoplay) ═══════ */

type IdiomaMega = "latino" | "sub";

function PaginaVer({
  slug,
  ep,
  onAbrir,
}: {
  slug: string;
  ep: number;
  onAbrir: (p: Pagina) => void;
}) {
  const anime = useAnime(slug);
  const servidores = useServidores(slug, ep);
  const usuario = useUsuario();
  const [idiomaMega, setIdiomaMega] = useState<IdiomaMega>("latino");
  const carrera = useCarrera(slug, ep, idiomaMega);
  const [seleccion, setSeleccion] = useState<string | null>(null);
  const [intento, setIntento] = useState(0);
  const fallidosRef = useRef<Set<string>>(new Set());
  const detalle = anime.data;

  /* fusión ganador + lista clásica (igual que el mega de la app) */
  const lista = useMemo(() => {
    const base = servidores.data?.servidores ?? [];
    const c = carrera.data;
    if (!c?.ok || (!c.ganador && c.respaldos.length === 0)) return base;
    const porStream = new Map<string, ServidorVideo>();
    for (const s of base) {
      const k = s.streamUrl || s.url;
      if (k) porStream.set(k, s);
    }
    const fusion: ServidorVideo[] = [];
    const usados = new Set<string>();
    const colocar = (s: ServidorVideo | null | undefined) => {
      if (!s) return;
      const k = s.streamUrl || s.url;
      if (!k || usados.has(k)) return;
      usados.add(k);
      fusion.push(porStream.get(k) ?? s);
    };
    colocar(c.ganador);
    for (const s of c.respaldos) colocar(s);
    for (const s of base) colocar(s);
    return fusion;
  }, [servidores.data, carrera.data]);

  const delMega = useMemo(() => lista.filter((s) => s.idioma === "latino"), [lista]);
  const delOtro = useMemo(() => lista.filter((s) => s.idioma !== "latino"), [lista]);
  const pool = idiomaMega === "latino" ? delMega : delOtro;
  const enPrestamo = pool.length === 0 && lista.length > 0;
  const listaMega = enPrestamo ? (idiomaMega === "latino" ? delOtro : delMega) : pool;

  /* AUTOPLAY: primer servidor jugable apenas haya lista (diferido
   * un tick: nada de setState síncrono dentro del efecto) */
  useEffect(() => {
    if (listaMega.length === 0 || seleccion !== null) return;
    const t = setTimeout(() => {
      const jugables = listaMega.filter(
        (s) =>
          s.tipo !== "external" &&
          /^https?:\/\//i.test(s.url || "") &&
          !fallidosRef.current.has(claveDe(s))
      );
      const primero =
        jugables[0] ?? listaMega.find((s) => !fallidosRef.current.has(claveDe(s))) ?? listaMega[0];
      if (primero) setSeleccion(claveDe(primero));
    }, 0);
    return () => clearTimeout(t);
  }, [listaMega, seleccion]);

  const servidor = useMemo(
    () => (seleccion ? listaMega.find((s) => claveDe(s) === seleccion) : undefined),
    [seleccion, listaMega]
  );

  /* failover invisible entre rutas del mega */
  const enError = useCallback(
    (motivo: string) => {
      if (servidor) fallidosRef.current.add(claveDe(servidor));
      const vivos = listaMega.filter(
        (s) => !fallidosRef.current.has(claveDe(s)) && s.tipo !== "external" && /^https?:\/\//i.test(s.url || "")
      );
      if (vivos[0]) {
        setSeleccion(claveDe(vivos[0]));
        setIntento((i) => i + 1);
      } else {
        toast("El navegador está buscando otra ruta…", { description: motivo });
        setSeleccion(null);
        void servidores.refetch();
        void carrera.refetch();
      }
    },
    [servidor, listaMega, servidores, carrera]
  );

  const eps = detalle?.episodios ?? [];
  const numeros = useMemo(() => eps.map((e) => e.numero).sort((a, b) => a - b), [eps]);
  const haySiguiente = numeros.includes(ep + 1);
  const hayAnterior = ep > 1 && numeros.includes(ep - 1);

  const urlVideo = servidor ? urlStreamDe(servidor) : "";
  const tipoVideo: "m3u8" | "mp4" | "mpd" =
    urlVideo.includes(".m3u8") || servidor?.tipo === "m3u8"
      ? "m3u8"
      : urlVideo.includes(".mpd") || servidor?.tipo === "mpd"
        ? "mpd"
        : "mp4";

  const cargando = servidores.isLoading && lista.length === 0;

  return (
    <div className="space-y-4 pb-8">
      {/* encabezado de la «página web» */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-[10px] font-black uppercase italic tracking-widest text-zinc-500">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
            página de reproducción · ANIMAX WEB
          </p>
          <h1 className="mt-0.5 truncate text-lg font-black uppercase italic tracking-tight text-white">
            {detalle?.titulo ?? "Cargando…"}
          </h1>
          <p className="text-[11px] font-bold uppercase tracking-wider text-[#FF8A4D]">
            Episodio {ep}
            {detalle?.totalEpisodios ? ` de ${detalle.totalEpisodios}` : ""} ·{" "}
            {enPrestamo ? `buscando ${idiomaMega === "latino" ? "doblaje" : "sub"}…` : idiomaMega === "latino" ? "LATINO" : "SUB"}
          </p>
        </div>
        <Sello tono="senal">AUTOPLAY</Sello>
      </div>

      {/* EL REPRODUCTOR (autoplay al montar) */}
      <div className="relative">
        {cargando || !servidor ? (
          <div
            className="flex aspect-video w-full flex-col items-center justify-center gap-4 border border-white/10 bg-black"
            style={{ clipPath: corte(18) }}
          >
            <div className="h-9 w-9 animate-spin rounded-full border-[3px] border-white/10 border-t-[#FF3D00]" />
            <p className="text-[11px] font-black uppercase italic tracking-[0.3em] text-[#FF3D00]">
              SINTONIZANDO
            </p>
            <p className="max-w-xs text-center text-[10px] leading-relaxed text-zinc-500">
              El navegador busca la mejor ruta del mega para reproducir automáticamente…
            </p>
          </div>
        ) : (
          <AnimaxReproductor
            key={`${slug}-${ep}-${seleccion}-${intento}`}
            url={urlVideo}
            tipo={tipoVideo}
            titulo={detalle?.titulo ?? "Anime"}
            subtitulo={`Episodio ${ep} · ANIMAX-MEGA [${idiomaMega === "latino" ? "LATINO" : "SUB"}]`}
            modoBuffer={usuario.modoBuffer}
            haySiguiente={haySiguiente}
            onProgreso={(pos, dur) => {
              if (!detalle?.titulo) return;
              guardarProgreso({
                slug,
                ep,
                posicion: pos,
                duracion: dur,
                titulo: detalle.titulo,
                portada: detalle.portadaHD || detalle.portada,
                idioma: detalle.idioma,
              });
            }}
            onTerminado={() => marcarVisto(slug, ep)}
            onSiguiente={haySiguiente ? () => onAbrir({ tipo: "ver", slug, ep: ep + 1 }) : undefined}
            onAnterior={hayAnterior ? () => onAbrir({ tipo: "ver", slug, ep: ep - 1 }) : undefined}
            onError={enError}
          />
        )}
      </div>

      {/* conmutador de idioma del mega */}
      <div className="flex gap-2" role="group" aria-label="Idioma">
        {(["latino", "sub"] as IdiomaMega[]).map((idioma) => {
          const activo = idiomaMega === idioma;
          return (
            <button
              key={idioma}
              type="button"
              onClick={() => {
                if (activo) return;
                setIdiomaMega(idioma);
                setSeleccion(null);
                fallidosRef.current = new Set();
              }}
              aria-pressed={activo}
              className={`flex h-10 flex-1 items-center justify-center gap-2 text-[11px] font-black uppercase italic tracking-widest transition-all ${
                activo
                  ? "text-[#1A0500] shadow-[0_10px_30px_-10px_rgba(255,61,0,0.7)]"
                  : "border border-white/10 bg-[#101012] text-zinc-400 hover:border-[#FF3D00]/50 hover:text-white"
              }`}
              style={activo ? { background: DEGRADADO_SENAL, clipPath: corte(12) } : { clipPath: corte(12) }}
            >
              <IconoIdioma tamano={14} />
              ANIMAX-MEGA [{idioma === "latino" ? "LATINO" : "SUB"}]
            </button>
          );
        })}
      </div>

      {/* SELECTOR DE CAPÍTULOS */}
      {numeros.length > 0 && (
        <section className="space-y-2">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-black uppercase italic tracking-widest text-zinc-400">
              Selector de capítulos
            </h2>
            <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-600">
              {numeros.length} episodios
            </span>
          </div>
          <div className="max-h-72 overflow-y-auto border border-white/8 bg-[#101012] p-2.5" style={{ clipPath: corte(14) }}>
            <div className="grid grid-cols-6 gap-1.5 sm:grid-cols-10">
              {numeros.map((n) => {
                const visto = episodioVisto(usuario, slug, n) && n !== ep;
                return (
                  <button
                    key={n}
                    type="button"
                    onClick={() => n !== ep && onAbrir({ tipo: "ver", slug, ep: n })}
                    aria-label={`Ir al episodio ${n}`}
                    aria-current={n === ep ? "true" : undefined}
                    className={`flex h-10 items-center justify-center border text-sm font-black italic transition-all hover:-translate-y-0.5 ${
                      n === ep
                        ? "border-[#FF3D00] bg-[#FF3D00] text-[#1A0500]"
                        : visto
                          ? "border-emerald-600/50 bg-emerald-950/30 text-emerald-300/80"
                          : "border-white/10 bg-[#141418] text-zinc-300 hover:border-[#FF3D00]/60"
                    }`}
                    style={{ clipPath: corte(8) }}
                  >
                    {n}
                  </button>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* sinopsis + más */}
      {detalle?.sinopsisEs && (
        <section className="space-y-2">
          <h2 className="text-xs font-black uppercase italic tracking-widest text-zinc-400">De qué va</h2>
          <div className="border border-white/8 bg-[#101012] p-4" style={{ clipPath: corte(14) }}>
            <p className="text-sm leading-relaxed text-zinc-400">{detalle.sinopsisEs}</p>
          </div>
        </section>
      )}

      <div className="flex items-center justify-between border-t border-white/8 pt-3">
        <button
          type="button"
          onClick={() => onAbrir({ tipo: "inicio" })}
          className="flex items-center gap-2 text-[11px] font-black uppercase italic tracking-widest text-zinc-500 transition-colors hover:text-[#FF3D00]"
        >
          <IconoFlechaAtras tamano={14} /> nueva búsqueda
        </button>
        <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-zinc-700">
          ANIMAX WEB ENGINE v1.0.1
        </span>
      </div>
    </div>
  );
}

/* ═══════════════ PÁGINA WEB REAL (iframe + motor servidor) ═══════════════ */

function PaginaWeb({ url }: { url: string }) {
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [clave, setClave] = useState(0);
  const srcDoc = `/api/v1/navegar?url=${encodeURIComponent(url)}`;

  useEffect(() => {
    setCargando(true);
    setError(null);
    // sondeo del motor: si responde 502/JSON, la página bloquea proxy
    let cancelado = false;
    (async () => {
      try {
        const r = await fetch(srcDoc, { cache: "no-store" });
        const ct = r.headers.get("content-type") || "";
        if (!cancelado && r.ok && ct.includes("text/html")) {
          setError(null);
        } else if (!cancelado) {
          const j = (await r.json().catch(() => ({ error: "La página no se pudo cargar" }))) as {
            error?: string;
          };
          setError(j.error ?? "La página no se pudo cargar");
        }
      } catch {
        if (!cancelado) setError("Fallo de red al cargar la página");
      } finally {
        if (!cancelado) setCargando(false);
      }
    })();
    return () => {
      cancelado = true;
    };
  }, [srcDoc, clave]);

  return (
    <div className="flex flex-1 flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <p className="truncate font-mono text-[11px] font-bold text-zinc-400">{url}</p>
        <div className="flex shrink-0 gap-2">
          <BotonAng variante="superficie" tam="sm" onClick={() => setClave((k) => k + 1)}>
            <IconoRefrescar tamano={12} /> Recargar
          </BotonAng>
          <BotonAng variante="superficie" tam="sm" onClick={() => window.open(url, "_blank")}>
            Abrir aparte
          </BotonAng>
        </div>
      </div>
      <div
        className="relative min-h-[60vh] flex-1 border border-white/10 bg-white"
        style={{ clipPath: corte(16) }}
      >
        {cargando && (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-[#0B0B0C]">
            <div className="h-9 w-9 animate-spin rounded-full border-[3px] border-white/10 border-t-[#FF3D00]" />
            <p className="text-[11px] font-black uppercase italic tracking-widest text-[#FF8A4D]">
              Cargando la web…
            </p>
          </div>
        )}
        {error ? (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-[#0B0B0C] px-6 text-center">
            <p className="text-sm font-black uppercase italic text-zinc-200">La página se negó a cargar</p>
            <p className="max-w-md text-xs leading-relaxed text-zinc-500">{error}</p>
            <div className="flex gap-2">
              <BotonAng variante="senal" tam="sm" onClick={() => setClave((k) => k + 1)}>
                Reintentar
              </BotonAng>
              <BotonAng variante="superficie" tam="sm" onClick={() => window.open(url, "_blank")}>
                Abrir en pestaña nueva
              </BotonAng>
            </div>
          </div>
        ) : (
          <iframe
            key={clave}
            src={srcDoc}
            title={`Navegador ANIMAX · ${url}`}
            className="h-full min-h-[60vh] w-full border-0 bg-white"
            referrerPolicy="no-referrer"
            sandbox="allow-scripts allow-forms allow-same-origin allow-popups"
            onLoad={() => setCargando(false)}
          />
        )}
      </div>
      <p className="text-[10px] leading-relaxed text-zinc-600">
        Motor de navegación ANIMAX: la página se lee del lado del servidor y se muestra aquí con
        sus enlaces reescritos. Algunos sitios con anti-bot pueden negarse.
      </p>
    </div>
  );
}
