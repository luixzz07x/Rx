"use client";

/* ============================================================
 * ANIMAX CLÁSICO · VISTA REPRODUCTOR
 * Orquesta el Reproductor propio con el motor de carrera (el
 * primer frame real gana), failover automático invisible, sonda
 * HLS para embeds, prefetch de ep±1 y doble búfer.
 * ============================================================ */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  navegar,
  precalentarCarrera,
  precalentarServidores,
  reportarServidor,
  urlStreamDe,
  useAnime,
  useCarrera,
  useServidores,
  type ServidorVideo,
} from "./api";
import {
  episodioVisto,
  guardarIdiomaAnime,
  guardarProgreso,
  guardarServidorPreferido,
  leerIdiomaAnime,
  leerProgreso,
  leerServidorPreferido,
  marcarVisto,
  useUsuario,
} from "./usuario";
import { Reproductor } from "./Reproductor";
import { HojaServidores, type IdiomaServidor, type OpcionIdioma } from "./HojaServidores";
import { Boton, BotonCircular, EstadoVacio, HojaInferior, SCROLL_OCULTO, Sello, Seccion } from "./nucleo";
import {
  IconoDescargar,
  IconoEpisodios,
  IconoFlechaAtras,
  IconoGlobo,
  IconoPlay,
  IconoRefrescar,
  IconoCompartir,
} from "./iconos";

const claveDe = (s: ServidorVideo) => `${s.fuente}|${s.servidor}`;

export function VistaReproductor({ slug, ep }: { slug: string; ep: number }) {
  const anime = useAnime(slug);
  const servidores = useServidores(slug, ep);
  const [idiomaVer, setIdiomaVer] = useState<IdiomaServidor>(
    () => leerIdiomaAnime(slug) ?? "latino"
  );
  const carrera = useCarrera(slug, ep, idiomaVer);
  const usuario = useUsuario();

  const [seleccion, setSeleccion] = useState<{ clave: string; idx: number } | null>(null);
  const [hojaServidores, setHojaServidores] = useState(false);
  const [hojaEpisodios, setHojaEpisodios] = useState(false);
  const [falloTotal, setFalloTotal] = useState(false);
  const [intento, setIntento] = useState(0);

  const fallidosRef = useRef<Set<string>>(new Set());
  const listaRef = useRef<ServidorVideo[]>([]);
  const listaIdiomaRef = useRef<ServidorVideo[]>([]);
  const epRef = useRef(ep);
  const slugRef = useRef(slug);

  /* TURBO: mientras se ve este episodio, el backend resuelve ep±1. */
  useEffect(() => {
    if (ep > 1) {
      precalentarCarrera(slug, [ep - 1]);
      precalentarServidores(slug, ep - 1);
    }
    precalentarCarrera(slug, [ep + 1]);
    precalentarServidores(slug, ep + 1);
  }, [slug, ep]);

  /* FUSIÓN CARRERA + LISTA CLÁSICA: ganador validado primero. */
  const listaServidores = useMemo(() => {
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

  useEffect(() => {
    listaRef.current = listaServidores;
  }, [listaServidores]);

  const vivosLatino = useMemo(
    () => listaServidores.filter((s) => s.idioma === "latino"),
    [listaServidores]
  );
  const vivosSub = useMemo(
    () => listaServidores.filter((s) => s.idioma !== "latino"),
    [listaServidores]
  );
  const idiomaEfectivo: IdiomaServidor =
    listaServidores.length === 0
      ? idiomaVer
      : idiomaVer === "latino"
        ? vivosLatino.length > 0
          ? "latino"
          : "sub"
        : vivosSub.length > 0
          ? "sub"
          : "latino";

  /* Orden de jugabilidad: directos → embeds → descarga (el failover
   * camina SIEMPRE dentro de la MISMA lista; nunca apunta afuera). */
  const ordenJugable = (s: ServidorVideo): number =>
    s.streamUrl || s.tipo === "mp4" || s.tipo === "m3u8" ? 0 : s.tipo === "embed" ? 1 : 2;
  const listaIdiomaBase = idiomaEfectivo === "latino" ? vivosLatino : vivosSub;
  const listaIdioma = useMemo(
    () => [...listaIdiomaBase].sort((a, b) => ordenJugable(a) - ordenJugable(b)),
    [listaIdiomaBase]
  );

  const idiomaRef = useRef<IdiomaServidor>(idiomaEfectivo);
  useEffect(() => {
    idiomaRef.current = idiomaEfectivo;
  }, [idiomaEfectivo]);
  useEffect(() => {
    listaIdiomaRef.current = listaIdioma;
  }, [listaIdioma]);

  /* Selección automática: último servidor que funcionó o el mejor. */
  useEffect(() => {
    if (listaIdioma.length === 0 || seleccion !== null) return;
    const t = setTimeout(() => {
      const preferida = leerServidorPreferido(slug);
      const idx = preferida
        ? listaIdioma.findIndex(
            (s) => claveDe(s) === preferida && s.tipo !== "external"
          )
        : -1;
      setSeleccion({
        clave: idx >= 0 ? (preferida as string) : claveDe(listaIdioma[0]),
        idx: Math.max(0, idx),
      });
    }, 0);
    return () => clearTimeout(t);
  }, [listaIdioma, slug, seleccion]);

  /* Cambio de idioma: resetea la selección diferido (lint-safe). */
  useEffect(() => {
    const t = setTimeout(() => {
      setSeleccion(null);
      setFalloTotal(false);
      fallidosRef.current = new Set();
      setIntento((i) => i + 1);
    }, 0);
    return () => clearTimeout(t);
  }, [idiomaVer, slug, ep]);

  /* DOBLE BÚFER: precalienta el primer respaldo (DNS+TLS+CDN cálidos). */
  useEffect(() => {
    const c = carrera.data;
    if (!c?.ok || !c.ganador) return;
    const respaldo = c.respaldos[0];
    if (!respaldo) return;
    const url = urlStreamDe(respaldo);
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 8000);
    try {
      void fetch(url, { headers: { Range: "bytes=0-65535" }, signal: ctrl.signal })
        .catch(() => undefined)
        .finally(() => clearTimeout(t));
    } catch {
      /* silencioso */
    }
  }, [carrera.data]);

  /* SONDA HLS para embeds: 512 bytes deciden hls.js vs nativo. */
  const [sonda, setSonda] = useState<{ clave: string; tipo: "m3u8" | "mp4" } | null>(null);
  const claveActual = seleccion ? seleccion.clave : "";
  const tipoDetectado = sonda && sonda.clave === claveActual ? sonda.tipo : null;

  const servidor = seleccion
    ? listaIdioma.find((s, i) => (claveDe(s) === seleccion.clave && seleccion.idx === i) || claveDe(s) === seleccion.clave) ??
      listaServidores.find((s) => claveDe(s) === seleccion.clave) ??
      listaIdioma[seleccion.idx] ??
      listaIdioma[0]
    : undefined;

  useEffect(() => {
    if (!servidor) return;
    if (servidor.tipo === "m3u8" || servidor.tipo === "mp4" || servidor.tipo === "external") return;
    const urlSonda = urlStreamDe(servidor);
    const claveSonda = claveDe(servidor);
    let cancelado = false;
    (async () => {
      try {
        const r = await fetch(urlSonda, { headers: { Range: "bytes=0-511" } });
        if (cancelado) return;
        const ct = r.headers.get("content-type") || "";
        if (/mpegurl/i.test(ct)) {
          setSonda({ clave: claveSonda, tipo: "m3u8" });
          return;
        }
        const texto = await r.text();
        if (cancelado) return;
        setSonda({
          clave: claveSonda,
          tipo: texto.trimStart().startsWith("#EXTM3U") ? "m3u8" : "mp4",
        });
      } catch {
        if (!cancelado) setSonda({ clave: claveSonda, tipo: "mp4" });
      }
    })();
    return () => {
      cancelado = true;
    };
  }, [claveActual]);

  const sinStream =
    !!servidor &&
    !servidor.streamUrl &&
    (servidor.tipo === "external" || !/^https?:\/\//.test(servidor.url || ""));
  const esperandoSonda =
    !!servidor &&
    servidor.tipo !== "m3u8" &&
    servidor.tipo !== "mp4" &&
    servidor.tipo !== "external" &&
    tipoDetectado === null;

  const urlVideo = servidor ? urlStreamDe(servidor) : "";
  const tipoVideo: "m3u8" | "mp4" =
    servidor?.tipo === "m3u8" || tipoDetectado === "m3u8" || urlVideo.includes(".m3u8")
      ? "m3u8"
      : "mp4";

  const detalle = anime.data;
  const eps = detalle?.episodios ?? [];
  const numeros = useMemo(() => eps.map((e) => e.numero).sort((a, b) => a - b), [eps]);
  const haySiguiente = numeros.includes(ep + 1);
  const hayAnterior = ep > 1 && numeros.includes(ep - 1);
  const posicionInicial =
    leerProgreso(slug)?.ep === ep ? (leerProgreso(slug)?.posicion ?? undefined) : undefined;

  const enProgreso = useCallback(
    (posicion: number, duracion: number) => {
      if (!detalle?.titulo) return;
      guardarProgreso({
        slug: slugRef.current,
        ep: epRef.current,
        posicion,
        duracion,
        titulo: detalle.titulo,
        portada: detalle.portadaHD || detalle.portada,
        idioma: detalle.idioma,
      });
    },
    [detalle]
  );

  const enTerminado = useCallback(() => {
    marcarVisto(slugRef.current, epRef.current);
    reportarServidor(claveDe(servidorActual(listaRef.current, claveActual)), true);
  }, [claveActual]);

  /* FAILOVER invisible: cascada idioma → otro idioma → fallo total. */
  const enError = useCallback(
    (motivo: string) => {
      if (servidor) {
        reportarServidor(claveDe(servidor), false);
        fallidosRef.current.add(claveDe(servidor));
      }
      const esLatino = idiomaRef.current === "latino";
      const vivos = listaIdiomaRef.current.filter(
        (s) =>
          !fallidosRef.current.has(claveDe(s)) &&
          (esLatino ? s.idioma === "latino" : s.idioma !== "latino")
      );
      const vivosCualquiera =
        vivos.length > 0
          ? vivos
          : listaRef.current.filter(
              (s) =>
                !fallidosRef.current.has(claveDe(s)) &&
                (esLatino ? s.idioma !== "latino" : s.idioma === "latino")
            );
      if (vivosCualquiera.length > 0) {
        toast.info("Cambiando de servidor", {
          description: `${motivo}. El respaldo de UltraSearch ${
            esLatino ? "Latino" : "Sub"
          } ya está conectándose.`,
        });
        if (vivosCualquiera[0].tipo !== "external") {
          guardarServidorPreferido(slugRef.current, claveDe(vivosCualquiera[0]));
        }
        setSeleccion({
          clave: claveDe(vivosCualquiera[0]),
          idx: Math.max(0, listaIdiomaRef.current.indexOf(vivosCualquiera[0])),
        });
        setIntento((i) => i + 1);
      } else {
        setFalloTotal(true);
      }
    },
    [servidor]
  );

  if (anime.isLoading) {
    return (
      <div className="space-y-4">
        <div className="aspect-video w-full animate-pulse rounded-2xl bg-[#101018]" />
        <div className="h-6 w-2/3 animate-pulse rounded-full bg-[#101018]" />
      </div>
    );
  }
  if (anime.isError || !detalle) {
    return (
      <div className="space-y-4">
        <div className="flex items-center gap-3">
          <BotonCircular etiqueta="Volver" onClick={() => navegar(`/anime/${encodeURIComponent(slug)}`)}>
            <IconoFlechaAtras tamano={19} />
          </BotonCircular>
          <Boton variante="borde" tam="sm" onClick={() => void anime.refetch()}>
            <IconoRefrescar tamano={15} /> Reintentar
          </Boton>
        </div>
        <EstadoVacio
          icono={<IconoRefrescar tamano={26} />}
          titulo="No se pudo abrir el episodio"
          texto="La ficha del anime no cargó. Reintenta o vuelve a la ficha."
        />
      </div>
    );
  }

  const resolviendo = (servidores.isLoading && listaServidores.length === 0) || esperandoSonda;

  const mejoresMs = (lista: ServidorVideo[]): number | undefined =>
    lista.reduce<number | undefined>(
      (acc, s) => (s.ms && s.ms > 0 ? Math.min(acc ?? s.ms, s.ms) : acc),
      undefined
    );
  const opcionesIdioma: OpcionIdioma[] = [
    { idioma: "latino", vivos: vivosLatino.length, ms: mejoresMs(vivosLatino) },
    { idioma: "sub", vivos: vivosSub.length, ms: mejoresMs(vivosSub) },
  ];

  return (
    <div className="space-y-5">
      {/* Barra superior inmersiva */}
      <div className="flex items-center gap-3">
        <BotonCircular etiqueta="Volver a la ficha" onClick={() => navegar(`/anime/${encodeURIComponent(slug)}`)}>
          <IconoFlechaAtras tamano={19} />
        </BotonCircular>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-black uppercase tracking-wide text-white">
            {detalle.titulo}
          </p>
          <p className="text-[11px] font-medium text-zinc-500">
            Episodio {ep}
            {detalle.totalEpisodios ? ` de ${detalle.totalEpisodios}` : ""} · UltraSearch{" "}
            {idiomaEfectivo === "latino" ? "Latino" : "Sub"}
          </p>
        </div>
        <Sello tono={idiomaEfectivo === "latino" ? "latino" : "sub"}>
          {idiomaEfectivo === "latino" ? "LATINO" : "SUB"}
        </Sello>
      </div>

      {/* ── REPRODUCTOR ── */}
      <div className="relative">
        {resolviendo && (
          <div className="flex aspect-video w-full items-center justify-center rounded-2xl border border-white/[0.07] bg-black">
            <div className="flex flex-col items-center gap-5">
              <div className="relative flex h-20 w-20 items-center justify-center">
                <span className="absolute inset-0 animate-ping rounded-full bg-[#FFD400]/25" />
                <span className="absolute inset-0 animate-pulse rounded-full border-2 border-[#FFD400]/50" />
                <span className="flex h-[3.6rem] w-[3.6rem] items-center justify-center rounded-full bg-[#FFD400] text-xl font-black tracking-tighter text-[#141005] shadow-[0_0_40px_-6px_rgba(255,212,0,0.7)]">
                  AX
                </span>
              </div>
              <div className="flex flex-col items-center gap-1.5">
                <p className="text-[13px] font-black uppercase tracking-[0.28em] text-[#FFD400]">
                  Cargando reproductor de Animax
                </p>
                <p className="max-w-xs text-center text-[11px] font-medium leading-relaxed text-zinc-500">
                  UltraSearch {idiomaVer === "latino" ? "Latino" : "Sub"} ·{" "}
                  {carrera.isFetching ? "conectando con el servidor" : "buscando el mejor respaldo"}
                </p>
              </div>
            </div>
          </div>
        )}

        {!resolviendo && servidor && !sinStream && (
          <Reproductor
            key={`${slug}-${ep}-${claveActual}-${intento}`}
            url={urlVideo}
            tipo={tipoVideo}
            titulo={detalle.titulo}
            subtitulo={`Episodio ${ep} · UltraSearch ${idiomaEfectivo === "latino" ? "Latino" : "Sub"}`}
            modoBuffer={usuario.modoBuffer}
            posicionInicial={posicionInicial}
            haySiguiente={haySiguiente}
            onProgreso={enProgreso}
            onTerminado={enTerminado}
            onSiguiente={haySiguiente ? () => navegar(`/ver/${encodeURIComponent(slug)}/${ep + 1}`) : undefined}
            onAnterior={hayAnterior ? () => navegar(`/ver/${encodeURIComponent(slug)}/${ep - 1}`) : undefined}
            onAbrirEpisodios={() => setHojaEpisodios(true)}
            onError={enError}
          />
        )}

        {!resolviendo && servidor && sinStream && (
          <div className="flex aspect-video w-full flex-col items-center justify-center gap-4 rounded-2xl border border-white/[0.07] bg-[#0c0c12] px-6 text-center">
            <span className="flex h-16 w-16 items-center justify-center rounded-full bg-[#FFD400]/10 text-[#FFD400]">
              <IconoDescargar tamano={26} />
            </span>
            <div>
              <p className="text-sm font-black uppercase tracking-wide text-zinc-100">
                Servidor de descarga directa
              </p>
              <p className="mt-1 max-w-sm text-xs leading-relaxed text-zinc-500">
                Este servidor sirve el archivo por mega/1fichier. Ábrelo en otra pestaña o cambia
                de idioma de UltraSearch.
              </p>
            </div>
            <div className="flex items-center gap-3">
              <Boton onClick={() => window.open(servidor.url, "_blank", "noopener")}>
                Abrir enlace
              </Boton>
              <Boton variante="borde" onClick={() => setHojaServidores(true)}>
                Cambiar idioma
              </Boton>
            </div>
          </div>
        )}

        {!resolviendo && !servidor && !falloTotal && (
          <div className="flex aspect-video w-full items-center justify-center rounded-2xl border border-white/[0.07] bg-[#0c0c12]">
            <div className="h-12 w-12 animate-spin rounded-full border-[3px] border-white/10 border-t-[#FFD400]" />
          </div>
        )}

        {falloTotal && (
          <div className="flex aspect-video w-full flex-col items-center justify-center gap-4 rounded-2xl border border-[#FF3D5A]/25 bg-[#140b0d] px-6 text-center">
            <span className="flex h-16 w-16 items-center justify-center rounded-full bg-[#FF3D5A]/10 text-2xl font-black text-[#FF3D5A]">
              !
            </span>
            <div>
              <p className="text-sm font-black uppercase tracking-wide text-zinc-100">
                Ningún servidor respondió
              </p>
              <p className="mt-1 max-w-sm text-xs leading-relaxed text-zinc-500">
                Se probaron todos los del pool UltraSearch. Reintenta: las fuentes se re-sondean
                en vivo y puede que alguna reviva.
              </p>
            </div>
            <div className="flex items-center gap-3">
              <Boton
                onClick={() => {
                  fallidosRef.current = new Set();
                  setFalloTotal(false);
                  setSeleccion(null);
                  setIntento((i) => i + 1);
                  void servidores.refetch();
                  void carrera.refetch();
                }}
              >
                <IconoRefrescar tamano={15} /> Reintentar todo
              </Boton>
              <Boton variante="borde" onClick={() => setHojaServidores(true)}>
                Cambiar idioma
              </Boton>
            </div>
          </div>
        )}
      </div>

      {/* Acciones */}
      <div className="flex flex-wrap items-center gap-2">
        <Boton
          variante={idiomaEfectivo === "latino" ? "solido" : "borde"}
          tam="sm"
          onClick={() => setHojaServidores(true)}
        >
          <IconoGlobo tamano={15} />
          UltraSearch {idiomaEfectivo === "latino" ? "Latino" : "Sub"}
        </Boton>
        <Boton variante="borde" tam="sm" onClick={() => setHojaEpisodios(true)}>
          <IconoEpisodios tamano={15} /> Episodios
        </Boton>
        {haySiguiente && (
          <Boton variante="borde" tam="sm" onClick={() => navegar(`/ver/${encodeURIComponent(slug)}/${ep + 1}`)}>
            <IconoPlay tamano={15} /> Siguiente
          </Boton>
        )}
        {urlVideo && !sinStream && (
          <Boton
            variante="borde"
            tam="sm"
            onClick={() => {
              const a = document.createElement("a");
              a.href = urlVideo;
              a.download = `${detalle.titulo} - E${ep}.mp4`;
              a.rel = "noopener";
              a.target = "_blank";
              a.click();
              toast.info("Descarga iniciada", {
                description: "El proxy ANIMAX sirve el archivo con soporte de reanudación.",
              });
            }}
          >
            <IconoDescargar tamano={15} /> Descargar
          </Boton>
        )}
        <Boton
          variante="borde"
          tam="sm"
          onClick={async () => {
            try {
              if (navigator.share) {
                await navigator.share({ title: detalle.titulo, url: location.href });
              } else {
                await navigator.clipboard.writeText(location.href);
                toast.success("Enlace copiado");
              }
            } catch {
              /* cancelado */
            }
          }}
        >
          <IconoCompartir tamano={15} /> Compartir
        </Boton>
      </div>

      {/* Sinopsis compacta */}
      {detalle.sinopsisEs && (
        <Seccion titulo="De qué va">
          <div className="rounded-2xl border border-white/[0.07] bg-[#101018] p-5">
            <p className="text-sm leading-relaxed text-zinc-400">{detalle.sinopsisEs}</p>
          </div>
        </Seccion>
      )}

      {/* Hoja de idioma */}
      <HojaServidores
        abierta={hojaServidores}
        onCerrar={() => setHojaServidores(false)}
        opciones={opcionesIdioma}
        idiomaActivo={idiomaEfectivo}
        episodio={ep}
        tituloAnime={detalle.titulo}
        onElegir={(idioma) => {
          guardarIdiomaAnime(slug, idioma);
          setIdiomaVer(idioma);
          setHojaServidores(false);
        }}
      />

      {/* Hoja de episodios */}
      <HojaInferior
        abierta={hojaEpisodios}
        onCerrar={() => setHojaEpisodios(false)}
        titulo="Episodios"
        subtitulo={`${detalle.titulo} · ${eps.length} episodios · estás en el ${ep}`}
        icono={<IconoEpisodios tamano={22} />}
      >
        <div className={`grid grid-cols-6 gap-2 pb-2 sm:grid-cols-8 ${SCROLL_OCULTO}`}>
          {numeros.map((n) => {
            const visto = episodioVisto(usuario, slug, n) && n !== ep;
            return (
              <button
                key={n}
                type="button"
                onClick={() => {
                  setHojaEpisodios(false);
                  if (n !== ep) navegar(`/ver/${encodeURIComponent(slug)}/${n}`);
                }}
                aria-label={`Ir al episodio ${n}`}
                className={`flex h-11 items-center justify-center rounded-lg border text-sm font-black transition-all hover:scale-105 ${
                  n === ep
                    ? "border-[#FFD400] bg-[#FFD400] text-[#141005]"
                    : visto
                      ? "border-emerald-500/40 bg-emerald-400/10 text-emerald-300/80"
                      : "border-white/10 bg-[#14141c] text-zinc-300"
                }`}
              >
                {n}
              </button>
            );
          })}
        </div>
      </HojaInferior>
    </div>
  );
}

function servidorActual(lista: ServidorVideo[], clave: string): ServidorVideo {
  return lista.find((s) => `${s.fuente}|${s.servidor}` === clave) ?? lista[0];
}
