"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import ArtPlayer from "artplayer";
import type { Option as OpcionArtPlayer } from "artplayer";
import Hls from "hls.js";
import { toast } from "sonner";
import { ChevronLeft, ChevronRight, Download, ListVideo, RefreshCw, Share2 } from "lucide-react";
import {
  navegar,
  precalentarCarrera,
  precalentarServidores,
  reportarServidor,
  useAnime,
  useCarrera,
  useServidores,
  type AnimeDetalle,
  type ServidorVideo,
} from "./api";
import { BadgeIdioma } from "./TarjetaAnime";
import {
  CLASE_SCROLL,
  ErrorEstado,
  OverlayConectando,
  RescateEpisodio,
  ResolviendoServidores,
  SkeletonGrid,
} from "./Estados";
import { Input } from "@/components/ui/input";
import {
  guardarIdiomaAnime,
  guardarProgreso,
  guardarServidorPreferido,
  leerIdiomaAnime,
  leerProgreso,
  leerServidorPreferido,
  marcarVisto,
} from "./usuario";

/* ============================================================
 * VISTA REPRODUCTOR — ArtPlayer + hls.js
 * PRO: reanudar, progreso/vistos, autoplay, conexión 100% automática
 *      (el motor interno es invisible: el usuario nunca ve servidores)
 *      siguiente, descargar/compartir y fallback por bloqueo
 * ============================================================ */

const VELOCIDADES = [0.5, 0.75, 1, 1.25, 1.5, 2];

/** Clave estable de un servidor (fuente + nombre) para la selección manual. */
const claveDe = (s: ServidorVideo) => `${s.fuente}|${s.servidor}`;

/** Segundos → "m:ss" para el overlay de reanudación. */
const formatoTiempo = (segundos: number) => {
  const s = Math.max(0, Math.floor(segundos));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

const ICONO_SIGUIENTE =
  '<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="5 4 15 12 5 20 5 4"/><line x1="19" x2="19" y1="5" y2="19"/></svg>';

const ICONO_VELOCIDAD =
  '<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 19 22 12 13 5 13 19"/><polygon points="2 19 11 12 2 5 2 19"/></svg>';

export function VistaReproductor({ slug, ep }: { slug: string; ep: number }) {
  const anime = useAnime(slug);
  const servidores = useServidores(slug, ep);
  // ── IDIOMA DE REPRODUCCIÓN (v9 · GARANTÍA DOBLAJE): por defecto
  //    SIEMPRE latino; la elección por anime se recuerda. El motor de
  //    carrera garantiza que un servidor del idioma elegido gane la
  //    carrera aunque uno del otro idioma valide primero.
  const [idiomaVer, setIdiomaVer] = useState<"latino" | "sub">(
    () => leerIdiomaAnime(slug) ?? "latino"
  );
  const idiomaRef = useRef<"latino" | "sub">(idiomaVer);
  useEffect(() => {
    idiomaRef.current = idiomaVer;
  }, [idiomaVer]);
  // PUERTA ÚNICA (motor de carrera): todos los servidores compiten y
  // el PRIMERO que muestra un frame real gana y se reproduce primero.
  const carrera = useCarrera(slug, ep, idiomaVer);
  // TURBO + CARRERA: mientras se reproduce este episodio, el backend
  // resuelve en background el ANTERIOR y el SIGUIENTE — el cambio de
  // episodio sale del caché RAM y arranca en milisegundos (autoplay).
  useEffect(() => {
    if (ep > 1) {
      precalentarCarrera(slug, [ep - 1], idiomaRef.current);
      precalentarServidores(slug, ep - 1);
    }
    precalentarCarrera(slug, [ep + 1], idiomaRef.current);
    precalentarServidores(slug, ep + 1);
  }, [slug, ep]);
  // Servidor elegido (manual o auto-cambio): clave estable "fuente|servidor"
  // (compatible con el preferido guardado por el usuario) + índice exacto
  // para distinguir espejos duplicados — el backend puede listar varios
  // servidores con el mismo nombre (sub/latino) de la misma fuente. Si no
  // existe en la lista actual se cae al índice 0 (el mejor, según backend).
  const [seleccion, setSeleccion] = useState<{ clave: string; idx: number } | null>(null);

  const contenedorRef = useRef<HTMLDivElement>(null);
  const artRef = useRef<ArtPlayer | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const epRef = useRef(ep);
  const slugRef = useRef(slug);
  // Servidores que ya fallaron en este episodio (evita bucles de reintento)
  const fallidosRef = useRef<Set<string>>(new Set());
  // v2: lista de servidores SIEMPRE fresca para los closures de ArtPlayer
  // (bug v1: el auto-cambio leía la lista del render de montaje; al
  // cambiar de episodio apuntaba a la lista anterior y "se quedaba colgado")
  const listaRef = useRef<ServidorVideo[]>([]);

  // ── REPRODUCTOR PRO ──────────────────────────────────────────────
  // Reanudar reproducción: posición guardada de este episodio. El estado
  // lleva el episodio: al cambiar de ep se ignora automáticamente (sin
  // efectos de reset que disparen renders en cascada).
  const [reanudarEstado, setReanudarEstado] = useState<{
    ep: number;
    posicion: number;
  } | null>(null);
  // Autoplay del siguiente episodio: cuenta atrás cancelable (ídem)
  const [siguienteEstado, setSiguienteEstado] = useState<{
    ep: number;
    activo: boolean;
    segundos: number;
  }>({ ep: -1, activo: false, segundos: 10 });
  // Valores efectivos del episodio actual
  const reanudar = reanudarEstado?.ep === ep ? reanudarEstado : null;
  const siguiente =
    siguienteEstado.ep === ep ? siguienteEstado : { ep, activo: false, segundos: 10 };
  // Salto rápido de episodio (aside)
  const [episodioSalto, setEpisodioSalto] = useState("");
  // ── SIEMPRE REPRODUCE (estilo Seekee) ──
  // Estado del intento de conexión ACTUAL, anotado con su clave
  // (slug + episodio + servidor activo). Al cambiar la clave, los valores
  // derivados se reinician solos — sin setState síncrono en efectos ni en
  // render (mismo patrón que reanudarEstado / siguienteEstado):
  //   · reproduciendo → oculta el overlay "Conectando…" (primer playing)
  //   · lenta         → añade el aviso de los 6 s al overlay
  //   · falloTotal    → muestra el bloque de rescate bajo el player
  const [conexionEstado, setConexionEstado] = useState<{
    clave: string;
    reproduciendo: boolean;
    lenta: boolean;
    falloTotal: boolean;
  }>({ clave: "", reproduciendo: false, lenta: false, falloTotal: false });
  // Reinicio manual del player (clic en servidor o reintento): fuerza la
  // recreación aunque el servidor activo no cambie — React Query comparte
  // referencias tras un refetch idéntico y sin esto el reintento no haría
  // nada (y el overlay de conexión quedaría desincronizado).
  const [reinicioJugador, setReinicioJugador] = useState(0);
  // El overlay de reanudar se ofrece una sola vez por episodio (aunque el
  // servidor cambie automáticamente a mitad)
  const reanudarOfrecidoRef = useRef(false);
  // Seek pendiente cuando "Continuar" se pulsa antes de tener metadata
  const pendienteReanudarRef = useRef<number | null>(null);
  // marcarVisto se ejecuta una sola vez por episodio
  const marcadoVistoRef = useRef(false);
  // Detalle e índice de episodios SIEMPRE frescos para los closures del
  // player (llegan después de que el video ya está montado)
  const detalleRef = useRef<AnimeDetalle | null>(null);
  const numerosEpisodiosRef = useRef<number[]>([]);

  // Referencias vivas para los closures de ArtPlayer
  useEffect(() => {
    epRef.current = ep;
    slugRef.current = slug;
    fallidosRef.current = new Set();
    reanudarOfrecidoRef.current = false;
    pendienteReanudarRef.current = null;
    marcadoVistoRef.current = false;
  }, [ep, slug]);

  // ── FUSIÓN CARRERA + LISTA CLÁSICA ────────────────────────────
  // El GANADOR de la carrera va primero (nivel 1, frame validado),
  // después sus respaldos validados y al final la lista clásica
  // (niveles 2-3 para selección manual). Se REUTILIZA la identidad de
  // los objetos de la lista clásica cuando el stream coincide: si el
  // ganador es el mismo que ya sonaba, el player NO se remonta.
  const listaServidores = useMemo(() => {
    // Modelo "todo en 1 página": solo opciones REPRODUCIBLES dentro de
    // ANIMAX (stream directo o embed extraíble por el proxy). Las externas
    // (Mega y similares) no se listan — si no queda otra, la ficha ofrece
    // el enlace original. El usuario nunca elige "servidores".
    const base = (servidores.data?.servidores ?? []).filter(
      (s) => !!s.streamUrl || (s.tipo !== "external" && /^https?:\/\//.test(s.url || ""))
    );
    const c = carrera.data;
    if (!c?.ok || (!c.ganador && c.respaldos.length === 0)) return base;
    const claveStream = (s: ServidorVideo) => s.streamUrl || s.url;
    const porStream = new Map<string, ServidorVideo>();
    for (const s of base) {
      const k = claveStream(s);
      if (k) porStream.set(k, s);
    }
    const fusion: ServidorVideo[] = [];
    const usados = new Set<string>();
    const colocar = (s: ServidorVideo | null | undefined) => {
      if (!s) return;
      const k = claveStream(s);
      if (!k || usados.has(k)) return;
      usados.add(k);
      // reutiliza el objeto de la lista clásica si es el mismo stream
      fusion.push(porStream.get(k) ?? s);
    };
    colocar(c.ganador);
    for (const s of c.respaldos) colocar(s);
    for (const s of base) colocar(s);
    return fusion;
  }, [servidores.data, carrera.data]);
  // (se sincroniza por efecto, no durante el render)
  useEffect(() => {
    listaRef.current = listaServidores;
  }, [listaServidores]);

  // ── DOBLE BUFFER ──────────────────────────────────────────────
  // Al tener ganador, se precalienta el PRIMER RESPALDO por el proxy
  // (primeros 64 KB: DNS + TLS + CDN cálidos). Si el ganador falla a
  // mitad de episodio, el cambio al respaldo es casi instantáneo.
  useEffect(() => {
    const c = carrera.data;
    if (!c?.ok || !c.ganador) return;
    const respaldo = c.respaldos.find((s) => s.streamUrl);
    if (!respaldo?.streamUrl) return;
    const url = respaldo.streamUrl;
    const t = setTimeout(() => {
      fetch(url, { headers: { Range: "bytes=0-65535" } }).catch(
        () => undefined
      );
    }, 1500);
    return () => clearTimeout(t);
  }, [carrera.data]);
  const idxElegido =
    seleccion !== null
      ? seleccion.idx >= 0 &&
          seleccion.idx < listaServidores.length &&
          claveDe(listaServidores[seleccion.idx]) === seleccion.clave
        ? seleccion.idx
        : listaServidores.findIndex((s) => claveDe(s) === seleccion.clave)
      : -1;
  const servidorIdx = idxElegido >= 0 ? idxElegido : 0;

  // v2: los servidores de nivel 3 (embed sin extraer) también se pueden
  // reproducir: la URL se manda al proxy /api/v1/stream, que extrae el
  // link directo al vuelo (con Referer correcto) y lo sirve al player.
  const servidor: ServidorVideo | undefined =
    listaServidores.length > 0
      ? listaServidores[Math.min(servidorIdx, listaServidores.length - 1)]
      : undefined;

  // Embed/external sin stream resolvido: no se puede embeber (sin iframes de sitios externos)
  const sinStream =
    !!servidor &&
    !servidor.streamUrl &&
    (servidor.tipo === "external" || !/^https?:\/\//.test(servidor.url || ""));

  // ── DETECCIÓN DE HLS para embeds "auto" (nivel 3): el proxy puede
  // servir un m3u8 (Byse/filemoon, uqload…) y el <video> NATIVO de
  // Chromium no reproduce HLS — sin esta sonda el reproductor muere
  // con "DEMUXER_ERROR_COULD_NOT_OPEN". Se piden 512 bytes al proxy y
  // se decide hls.js vs nativo por el content-type / los primeros bytes.
  // El resultado se anota con la clave del servidor sondeado: al cambiar
  // de servidor el tipo derivado vuelve a null (sin setState en el efecto).
  const [sondaEstado, setSondaEstado] = useState<{
    clave: string;
    tipo: "m3u8" | "mp4";
  } | null>(null);
  const claveServidorActual = servidor ? claveDe(servidor) : "";
  const tipoDetectado =
    sondaEstado && sondaEstado.clave === claveServidorActual ? sondaEstado.tipo : null;
  useEffect(() => {
    if (!servidor || sinStream) return;
    // ya se sabe el tipo (mp4/m3u8 resueltos por la API): nada que sondear
    if (servidor.tipo === "m3u8" || servidor.tipo === "mp4" || servidor.tipo === "external") return;
    const urlSonda =
      servidor.streamUrl ||
      `/api/v1/stream?url=${encodeURIComponent(servidor.url)}${servidor.url ? `&ref=${encodeURIComponent(servidor.url)}` : ""}`;
    const claveSonda = claveServidorActual;
    let cancelado = false;
    (async () => {
      try {
        const r = await fetch(urlSonda, { headers: { Range: "bytes=0-511" } });
        if (cancelado) return;
        const ct = r.headers.get("content-type") || "";
        if (/mpegurl/i.test(ct)) {
          setSondaEstado({ clave: claveSonda, tipo: "m3u8" });
          return;
        }
        const texto = await r.text();
        if (cancelado) return;
        setSondaEstado({
          clave: claveSonda,
          tipo: texto.trimStart().startsWith("#EXTM3U") ? "m3u8" : "mp4",
        });
      } catch {
        if (!cancelado) setSondaEstado({ clave: claveSonda, tipo: "mp4" });
      }
    })();
    return () => {
      cancelado = true;
    };
  }, [claveServidorActual, sinStream]);

  // ── ESTADO DERIVADO DEL INTENTO ACTUAL: clave = slug|ep|servidor. Cualquier
  // cambio (otro episodio, otro servidor o reintento manual) reinicia el
  // overlay de conexión y el rescate sin efectos intermediarios.
  const claveConexion = `${slug}|${ep}|${claveServidorActual}`;
  const intento =
    conexionEstado.clave === claveConexion
      ? conexionEstado
      : { clave: claveConexion, reproduciendo: false, lenta: false, falloTotal: false };
  const reproduciendo = intento.reproduciendo;
  const conexionLenta = intento.lenta;
  const falloTotal = intento.falloTotal;

  // ── AVISO DE CONEXIÓN LENTA: si tras 6 s el servidor activo aún no ha
  // reproducido nada, el overlay añade un mensaje de tranquilidad (el
  // cambio automático sigue en manos del timer de bloqueo de 12 s).
  useEffect(() => {
    if (reproduciendo || !servidor || sinStream) return;
    const clave = claveConexion;
    const t = setTimeout(() => {
      setConexionEstado((c) => (c.clave === clave ? { ...c, lenta: true } : c));
    }, 6_000);
    return () => clearTimeout(t);
  }, [reproduciendo, servidor, sinStream, claveConexion]);

  // ── SERVIDOR PREFERIDO: en cuanto llega la lista (y el usuario no ha
  // elegido una), se preselecciona el último servidor que funcionó.
  // Diferido: evita el setState síncrono dentro del efecto.
  useEffect(() => {
    if (listaServidores.length === 0 || seleccion !== null) return;
    const t = setTimeout(() => {
      const preferida = leerServidorPreferido(slug);
      if (preferida && listaServidores.some((s) => claveDe(s) === preferida)) {
        setSeleccion({
          clave: preferida,
          idx: listaServidores.findIndex((s) => claveDe(s) === preferida),
        });
      }
    }, 0);
    return () => clearTimeout(t);
  }, [listaServidores, slug, seleccion]);

  /* ---------- Instancia de ArtPlayer ---------- */
  useEffect(() => {
    const cont = contenedorRef.current;
    if (!cont || !servidor) return;

    // v2: si el servidor no trae streamUrl (embed nivel 3), se manda tal
    // cual al proxy: /api/v1/stream?url={embed}&ref={embed} lo extrae al
    // vuelo. El proxy ya valida y sirve el mp4/m3u8 al reproductor.
    const url =
      servidor.streamUrl ||
      `/api/v1/stream?url=${encodeURIComponent(servidor.url)}${servidor.url ? `&ref=${encodeURIComponent(servidor.url)}` : ""}`;
    const esHls =
      servidor.tipo === "m3u8" ||
      url.includes(".m3u8") ||
      // sonda de embeds auto: el proxy destapó un playlist HLS
      tipoDetectado === "m3u8";
    // embed sin sondear todavía: esperar (se monta al llegar el tipo)
    const esperandoSonda =
      servidor.tipo !== "m3u8" &&
      servidor.tipo !== "mp4" &&
      servidor.tipo !== "external" &&
      tipoDetectado === null;
    if (esperandoSonda) return;

    // Los enlaces external (Mega/1Fichier) no tienen stream propio
    const noReproducible = !url || servidor.tipo === "external";
    if (noReproducible) {
      cont.innerHTML = "";
      return;
    }

    cont.innerHTML = "";

    const opciones: OpcionArtPlayer = {
      container: cont,
      url,
      type: esHls ? "m3u8" : "mp4",
      customType: {
        m3u8: (video, urlHls, art) => {
          if (Hls.isSupported()) {
            if (hlsRef.current) hlsRef.current.destroy();
            const hls = new Hls();
            hlsRef.current = hls;
            hls.loadSource(urlHls);
            hls.attachMedia(video);
          } else if (video.canPlayType("application/vnd.apple.mpegURL")) {
            // Safari y derivados: HLS nativo
            video.src = urlHls;
          } else {
            art.notice.show = "Este navegador no soporta HLS";
          }
        },
      },
      theme: "#dc2626",
      // FAST STREAM: autoplay apenas montado el player. Sin audio muted no
      // lo permite el navegador, así que se inicia muted y ArtPlayer muestra
      // el botón de volumen para activarlo (clic estándar de usuario).
      volume: 0.9,
      muted: true,
      isLive: false,
      autoplay: true,
      autoSize: false,
      // v2: autoMini desactivado: el popup .art-mini-popup que crea en
      // document.body NUNCA se elimina al desmontar el componente
      // (bug de ArtPlayer confirmado en su bundle) y se quedaba pegado
      // en pantalla al salir del anime. En su lugar, la vista propia
      // "mini" se controla abajo con intersection/salida de página.
      autoMini: false,
      loop: false,
      flip: true,
      playbackRate: false,
      aspectRatio: true,
      screenshot: true,
      setting: true,
      hotkey: true,
      pip: true,
      mutex: true,
      fullscreen: true,
      fullscreenWeb: true,
      miniProgressBar: true,
      playsInline: true,
      moreVideoAttr: { crossOrigin: "anonymous", preload: "metadata" as const },
      settings: [
        {
          html: "Velocidad",
          icon: ICONO_VELOCIDAD,
          tooltip: "1x",
          width: 200,
          selector: VELOCIDADES.map((v) => ({
            html: `${v}x`,
            value: v,
            default: v === 1,
          })),
          onSelect(item) {
            const valor = Number(item.value) || 1;
            const art = artRef.current;
            if (art) art.playbackRate = valor;
            return `${valor}x`;
          },
        },
      ],
      controls: [
        {
          name: "siguiente-episodio",
          position: "right",
          index: 10,
          html: ICONO_SIGUIENTE,
          tooltip: "Siguiente episodio",
          style: { color: "#fafafa" },
          click() {
            navegar(`/ver/${encodeURIComponent(slugRef.current)}/${epRef.current + 1}`);
          },
        },
      ],
    };

    const art = new ArtPlayer(opciones);
    artRef.current = art;

    // Guarda el progreso actual del episodio (título/portada llegan con el
    // detalle: se leen de detalleRef, siempre fresco).
    const guardarProgresoAhora = (posicion: number, duracion: number) => {
      guardarProgreso({
        slug: slugRef.current,
        ep: epRef.current,
        posicion,
        duracion,
        titulo: detalleRef.current?.titulo ?? "Anime",
        portada: detalleRef.current?.portada ?? "",
        idioma: detalleRef.current?.idioma ?? "sub",
      });
    };

    // ── REANUDAR: si hay progreso guardado de este episodio (y no está al
    // final), se ofrece continuar con un overlay no bloqueante.
    if (!reanudarOfrecidoRef.current) {
      const prog = leerProgreso(slugRef.current);
      if (
        prog &&
        prog.ep === epRef.current &&
        prog.posicion > 30 &&
        prog.duracion > 0 &&
        prog.posicion < prog.duracion * 0.95
      ) {
        reanudarOfrecidoRef.current = true;
        setReanudarEstado({ ep: epRef.current, posicion: prog.posicion });
      }
    }

    // Seek diferido: si se pulsa "Continuar" antes de que el video tenga
    // metadata, se aplica en cuanto el player esté listo. Si el seek aún
    // no es posible, la intención se conserva para reintentarla en el
    // primer "video:playing" (recuperación del minuto tras un fallo).
    art.on("ready", () => {
      const pos = pendienteReanudarRef.current;
      if (pos === null) return;
      pendienteReanudarRef.current = null;
      try {
        art.currentTime = pos;
        art.play().catch(() => undefined);
      } catch {
        /* el video aún no acepta seeks */
        pendienteReanudarRef.current = pos;
      }
    });

    // ── AUTO-CAMBIO DE SERVIDOR: si el stream falla a mitad de la
    // reproducción, se pasa AUTOMÁTICAMENTE al siguiente servidor
    // disponible (reproductor universal, nunca se queda "colgado").
    const claveActual = claveDe(servidor);
    // Clave del intento actual (slug|ep|servidor) para anotar el estado de
    // conexión sin cierres obsoletos: si el usuario cambia de episodio o
    // servidor, la clave ya no coincide y la actualización se ignora.
    const claveIntento = `${slugRef.current}|${epRef.current}|${claveActual}`;
    const alFallar = () => {
      if (fallidosRef.current.has(claveActual)) return;
      fallidosRef.current.add(claveActual);
      // Reporte de fiabilidad (estilo Seekee): este servidor falló
      reportarServidor(`${servidor.fuente}:${servidor.servidor}`, false);
      // Recuperación del minuto: posición ACTUAL antes de cambiar, para
      // que el siguiente servidor reanude exactamente aquí (seek diferido).
      let minuto = 0;
      try {
        if (!art.isDestroy) minuto = art.currentTime || 0;
      } catch {
        /* el reproductor ya pudo haberse destruido */
      }
      // v2: lee la lista fresca de listaRef (no la del render de montaje)
      // y salta los servidores que ya fallaron antes en este episodio.
      const lista = listaRef.current;
      const idx = lista.findIndex((s) => claveDe(s) === claveActual);
      const siguiente = lista.find(
        (s, i) => i > idx && !fallidosRef.current.has(claveDe(s))
      );
      if (siguiente) {
        // El nuevo servidor reanudará en este minuto (respetando una
        // intención de reanudación previa si era más avanzada). Solo se
        // busca si ya se llevaba >20 s vistos: antes de eso no compensa.
        if (minuto > 20) {
          pendienteReanudarRef.current = Math.max(
            pendienteReanudarRef.current ?? 0,
            minuto
          );
        }
        toast.info(
          minuto > 20
            ? `Reconectando en el minuto ${formatoTiempo(minuto)}…`
            : "Reconectando con otra conexión…"
        );
        setSeleccion({ clave: claveDe(siguiente), idx: lista.indexOf(siguiente) });
      } else {
        toast.error("No se pudo conectar este episodio.");
        setConexionEstado({
          clave: claveIntento,
          reproduciendo: false,
          lenta: false,
          falloTotal: true,
        });
      }
    };
    // Error del elemento <video> (mp4)
    try {
      art.video.addEventListener("error", alFallar);
    } catch {
      /* el video aún no está montado */
    }

    // ── SERVIDOR PREFERIDO + REPORTES + FALLBACK POR BLOQUEO: al primer
    // "playing" se memoriza el servidor que funciona y se reporta el
    // éxito de fiabilidad. Si en 12 s nunca llegó a reproducirse y el
    // video no tiene datos (readyState < 2), se cambia de servidor con
    // el mismo mecanismo del auto-cambio por error.
    let servidorPreferidoGuardado = false;
    let exitoReportado = false;
    let primerPlaying = true;
    let timerBloqueo: ReturnType<typeof setTimeout> | null = null;
    art.on("video:playing", () => {
      // La reproducción arrancó: oculta el overlay de conexión
      setConexionEstado({
        clave: claveIntento,
        reproduciendo: true,
        lenta: false,
        falloTotal: false,
      });
      // Seek diferido: si el video arrancó antes del punto de reanudación
      // (típico tras un cambio de servidor), se busca de nuevo una única
      // vez; si ya lo pasó, la intención queda cubierta.
      if (primerPlaying) {
        const pendiente = pendienteReanudarRef.current;
        if (pendiente !== null) {
          if (pendiente > 5 && art.currentTime < pendiente - 3) {
            try {
              art.currentTime = pendiente;
            } catch {
              /* el video aún no acepta seeks */
            }
          } else {
            pendienteReanudarRef.current = null;
          }
        }
        primerPlaying = false;
      } else {
        pendienteReanudarRef.current = null;
      }
      if (timerBloqueo !== null) {
        clearTimeout(timerBloqueo);
        timerBloqueo = null;
      }
      // Reporte de fiabilidad (estilo Seekee): primer "playing" = éxito
      if (!exitoReportado) {
        exitoReportado = true;
        reportarServidor(`${servidor.fuente}:${servidor.servidor}`, true);
      }
      if (!servidorPreferidoGuardado) {
        servidorPreferidoGuardado = true;
        guardarServidorPreferido(slugRef.current, claveActual);
      }
    });
    // v3 · bloqueo por INACTIVIDAD (no por tiempo fijo): los CDN lentos
    // (mp4upload ~15-100 KB/s) tardan >12 s en tener el primer frame y
    // un timer fijo los descartaba MIENTRAS los bytes llegaban. Ahora
    // solo se rinde si pasan 6 s SIN datos nuevos (video colgado de
    // verdad), con un máximo absoluto de 45 s por intento.
    let ultimaActividad = Date.now();
    const inicioIntento = Date.now();
    const alProgresar = () => {
      ultimaActividad = Date.now();
    };
    try {
      art.video.addEventListener("progress", alProgresar);
    } catch {
      /* el video aún no está montado */
    }
    const chequearBloqueo = () => {
      if (art.isDestroy) return;
      try {
        if (art.video.readyState >= 2) return; // ya tiene datos: "playing" manda
      } catch {
        return;
      }
      const ahora = Date.now();
      if (ahora - ultimaActividad > 6_000 || ahora - inicioIntento > 45_000) {
        alFallar();
        return;
      }
      timerBloqueo = setTimeout(chequearBloqueo, 2_000);
    };
    timerBloqueo = setTimeout(chequearBloqueo, 12_000);

    // ── PROGRESO + VISTO: cada 5 s mientras reproduce se guarda la
    // posición; al pasar del 92 % del episodio se marca como visto.
    const intervaloProgreso = setInterval(() => {
      if (art.isDestroy || art.video.paused) return;
      const duracion = art.duration || 0;
      const posicion = art.currentTime;
      // La reanudación ya está cubierta si la reproducción pasó del punto
      // buscado (evita un seek hacia atrás si el servidor cambia después)
      const pendiente = pendienteReanudarRef.current;
      if (pendiente !== null && posicion >= pendiente - 1) {
        pendienteReanudarRef.current = null;
      }
      guardarProgresoAhora(posicion, duracion);
      if (!marcadoVistoRef.current && duracion > 0 && posicion / duracion > 0.92) {
        marcadoVistoRef.current = true;
        marcarVisto(slugRef.current, epRef.current);
      }
    }, 5_000);

    // ── AUTOPLAY SIGUIENTE: al terminar el episodio, cuenta atrás de 10 s
    // (cancelable) si existe el episodio siguiente.
    art.on("video:ended", () => {
      if (!marcadoVistoRef.current) {
        marcadoVistoRef.current = true;
        marcarVisto(slugRef.current, epRef.current);
      }
      // Progreso final: evita ofrecer reanudar un episodio completado
      guardarProgresoAhora(art.currentTime, art.duration || 0);
      if (numerosEpisodiosRef.current.includes(epRef.current + 1)) {
        setSiguienteEstado({ ep: epRef.current, activo: true, segundos: 10 });
      }
    });
    // Errores fatales de HLS se registran al crear la instancia
    const alHls = (instancia: Hls) => {
      instancia.on(Hls.Events.ERROR, (_e, datos) => {
        if (datos.fatal) alFallar();
      });
    };
    const watcher = setInterval(() => {
      if (hlsRef.current) {
        alHls(hlsRef.current);
        clearInterval(watcher);
      }
    }, 200);

    return () => {
      clearInterval(intervaloProgreso);
      if (timerBloqueo !== null) clearTimeout(timerBloqueo);
      // Último guardado de progreso antes de destruir el player
      try {
        if (!art.isDestroy && art.currentTime > 0) {
          guardarProgresoAhora(art.currentTime, art.duration || 0);
        }
      } catch {
        /* el reproductor ya pudo haberse destruido */
      }
      clearInterval(watcher);
      try {
        art.video.removeEventListener("error", alFallar);
      } catch {
        /* el reproductor ya pudo haberse destruido */
      }
      try {
        art.destroy(false);
      } catch {
        /* el reproductor ya pudo haberse destruido */
      }
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      cont.innerHTML = "";
      // v2: barre cualquier mini-popup residual de ArtPlayer en el body
      // (el autoMini nativo los crea en document.body y su destroy no
      // los borra — bug confirmado — de ahí el reproductor "pegado").
      document
        .querySelectorAll(".art-mini-popup, .art-mini")
        .forEach((el) => el.remove());
    };
    // reinicioJugador: los clics en el selector y el "Reintentar" del
    // rescate fuerzan una nueva instancia aunque el servidor no cambie.
  }, [servidor, tipoDetectado, reinicioJugador]);

  // Autocierre del overlay de reanudar (12 s)
  useEffect(() => {
    if (!reanudar) return;
    const t = setTimeout(() => setReanudarEstado(null), 12_000);
    return () => clearTimeout(t);
  }, [reanudar]);

  // Cuenta atrás del autoplay: decrementa cada segundo…
  useEffect(() => {
    if (!siguiente.activo || siguiente.segundos <= 0) return;
    const id = setInterval(() => {
      setSiguienteEstado((s) =>
        s.activo && s.segundos > 0 ? { ...s, segundos: s.segundos - 1 } : s
      );
    }, 1_000);
    return () => clearInterval(id);
  }, [siguiente]);

  // …y al llegar a 0 navega al siguiente episodio (diferido).
  useEffect(() => {
    if (!siguiente.activo || siguiente.segundos > 0) return;
    const t = setTimeout(() => {
      setSiguienteEstado((s) => (s.activo ? { ...s, activo: false } : s));
      navegar(`/ver/${encodeURIComponent(slugRef.current)}/${epRef.current + 1}`);
    }, 0);
    return () => clearTimeout(t);
  }, [siguiente]);

  const detalle = anime.data;
  const episodios = detalle ? [...detalle.episodios].sort((a, b) => a.numero - b.numero) : [];
  const titulo = detalle?.titulo ?? "Episodio";
  // Episodio alternativo para el bloque de rescate (ep+1 y si no ep-1)
  const epAlternativo = episodios.some((e) => e.numero === ep + 1)
    ? ep + 1
    : episodios.some((e) => e.numero === ep - 1)
      ? ep - 1
      : null;
  // Reintento total: limpia el histórico de fallos de este episodio y
  // vuelve a pedir los servidores (las fuentes se recuperan solas).
  const reintentarServidores = () => {
    fallidosRef.current = new Set();
    setConexionEstado({
      clave: claveConexion,
      reproduciendo: false,
      lenta: false,
      falloTotal: false,
    });
    // Fuerza la recreación del player (el refetch puede devolver los
    // mismos objetos por structural sharing de React Query).
    setReinicioJugador((n) => n + 1);
    void servidores.refetch();
  };
  // Cambio manual de conexión (botón discreto "¿No funciona?"): cicla a
  // la siguiente opción preservando el minuto actual. Sin nombres ni
  // jerga — el motor sigue siendo invisible (modelo todo en 1 página).
  const probarOtraConexion = () => {
    if (!servidor) return;
    const lista = listaRef.current;
    if (lista.length === 0) return;
    const idxActual = lista.findIndex((s) => claveDe(s) === claveDe(servidor));
    let pos = 0;
    try {
      const art = artRef.current;
      if (art && !art.isDestroy) pos = art.currentTime || 0;
    } catch {
      /* el player ya pudo destruirse */
    }
    if (pos > 5) {
      pendienteReanudarRef.current = Math.max(pendienteReanudarRef.current ?? 0, pos);
    }
    // Siguiente opción no fallada (da la vuelta limpiando el histórico)
    let siguiente: ServidorVideo | undefined;
    for (let i = 1; i <= lista.length; i++) {
      const cand = lista[(idxActual + i + lista.length) % lista.length];
      if (cand && claveDe(cand) !== claveDe(servidor) && !fallidosRef.current.has(claveDe(cand))) {
        siguiente = cand;
        break;
      }
    }
    if (!siguiente) {
      fallidosRef.current = new Set();
      siguiente = lista.find((s) => claveDe(s) !== claveDe(servidor)) ?? lista[0];
    }
    fallidosRef.current.delete(claveDe(siguiente));
    setConexionEstado({
      clave: `${slug}|${ep}|${claveDe(siguiente)}`,
      reproduciendo: false,
      lenta: false,
      falloTotal: false,
    });
    setSeleccion({ clave: claveDe(siguiente), idx: lista.indexOf(siguiente) });
    setReinicioJugador((n) => n + 1);
    toast.info("Cambiando de conexión…");
  };

  // Referencias vivas para los closures del player (vienen tras el montaje)
  useEffect(() => {
    detalleRef.current = detalle ?? null;
    numerosEpisodiosRef.current = episodios.map((e) => e.numero);
  }, [detalle, episodios]);

  // ── Descarga: el proxy del backend sirve el MP4 (HLS incluido) como
  // adjunto. Los servidores externos (Mega/1Fichier) no son descargables.
  // Si streamUrl es la ruta RELATIVA del proxy (/api/v1/stream?url=…),
  // se extrae la URL real (y su ref) para la descarga directa.
  let urlDescarga = "";
  let refDescarga = "";
  if (servidor) {
    const base = servidor.streamUrl || servidor.url;
    if (base.startsWith("/")) {
      try {
        const params = new URL(base, window.location.origin).searchParams;
        urlDescarga = params.get("url") ?? base;
        refDescarga = params.get("ref") ?? "";
      } catch {
        urlDescarga = base;
      }
    } else {
      urlDescarga = base;
      refDescarga = servidor.tipo === "embed" ? servidor.url : "";
    }
  }
  const descargaBloqueada = !servidor || sinStream || servidor.tipo === "external";
  const tituloDescarga = !servidor
    ? "Preparando…"
    : servidor.tipo === "external"
      ? "No disponible para descarga"
      : "Este episodio no ofrece descarga directa";
  const hrefDescarga = `/api/v1/descargar?url=${encodeURIComponent(
    urlDescarga
  )}&ref=${encodeURIComponent(refDescarga)}&nombre=${encodeURIComponent(
    `ANIMAX - ${titulo} - EP ${ep}`
  )}`;

  // v2 · paginación por bloques para series largas: One Piece (1180) sin
  // paginar es una grilla interminable e inmanejable. Se navega por
  // bloques de 100 y el bloque actual se centra en el episodio visto.
  const TAMANO_BLOQUE = 100;
  const [bloqueEstado, setBloqueEstado] = useState(() => ({
    ep,
    bloque: Math.max(0, Math.floor((ep - 1) / TAMANO_BLOQUE)),
  }));
  // El bloque sigue al episodio actual (auto-reset al cambiar de ep)
  const bloque =
    bloqueEstado.ep === ep
      ? bloqueEstado.bloque
      : Math.max(0, Math.floor((ep - 1) / TAMANO_BLOQUE));
  const elegirBloque = (i: number) => setBloqueEstado({ ep, bloque: i });
  const totalBloques = Math.max(1, Math.ceil(episodios.length / TAMANO_BLOQUE));
  const epsBloque = episodios.filter(
    (e) => e.numero > bloque * TAMANO_BLOQUE && e.numero <= (bloque + 1) * TAMANO_BLOQUE
  );

  const irAEpisodio = (numero: number) =>
    navegar(`/ver/${encodeURIComponent(slug)}/${numero}`);

  /* ---------- Acciones del reproductor PRO ---------- */
  const continuarDesde = (posicion: number) => {
    const art = artRef.current;
    if (art && !art.isDestroy) {
      // Seek directo si el video ya tiene metadata; si no, queda pendiente
      // hasta el evento "ready" del player.
      pendienteReanudarRef.current = posicion;
      try {
        if (art.video.readyState >= 1) art.currentTime = posicion;
      } catch {
        /* sin metadata: se aplicará en "ready" */
      }
      art.play().catch(() => undefined);
    }
    setReanudarEstado(null);
  };

  const desdeElPrincipio = () => {
    pendienteReanudarRef.current = null;
    setReanudarEstado(null);
  };

  const verSiguienteAhora = () => {
    setSiguienteEstado((s) => (s.activo ? { ...s, activo: false } : s));
    navegar(`/ver/${encodeURIComponent(slugRef.current)}/${epRef.current + 1}`);
  };

  const cancelarSiguiente = () => {
    setSiguienteEstado((s) => (s.activo ? { ...s, activo: false } : s));
  };

  const compartir = async () => {
    const url = window.location.href;
    try {
      if (typeof navigator.share === "function") {
        await navigator.share({ title: `${titulo} — EP ${ep} · ANIMAX`, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      toast.success("Enlace copiado");
    } catch (error) {
      // El usuario cerró el diálogo nativo de compartir: no es un error
      if (error instanceof DOMException && error.name === "AbortError") return;
      toast.error("No se pudo compartir el enlace");
    }
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
      {/* Columna principal */}
      <div className="min-w-0 space-y-5">
        {/* Reproductor */}
        {servidores.isLoading ? (
          <ResolviendoServidores />
        ) : servidores.isError ? (
          <ErrorEstado
            mensaje={
              servidores.error instanceof Error
                ? servidores.error.message
                : "No se pudo preparar este episodio."
            }
            onReintentar={() => void servidores.refetch()}
          />
        ) : !servidor ? (
          (servidores.data?.servidores?.length ?? 0) > 0 ? (
            // Solo quedan opciones externas (Mega y similares): se ofrece
            // el enlace original de forma amable — sin jerga técnica.
            <div className="mx-auto flex aspect-video w-full max-w-6xl flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-zinc-800 bg-zinc-900/40 px-6 py-12 text-center">
              <p className="text-sm font-semibold text-zinc-200">
                Este episodio aún no se puede reproducir aquí
              </p>
              <p className="max-w-md text-xs leading-relaxed text-zinc-500">
                Ahora mismo solo está disponible en su web original. Suele volver pronto — reintenta
                en unos minutos.
              </p>
              {detalle?.fuentes?.[0]?.url && (
                <a
                  href={detalle.fuentes[0].url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-1 inline-flex h-10 items-center gap-2 rounded-lg border border-zinc-700 bg-zinc-900 px-4 text-xs font-medium text-zinc-300 transition-colors hover:border-red-700 hover:text-red-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-red-500"
                >
                  Ver en {detalle.fuentes[0].nombre ?? "la web original"}
                </a>
              )}
            </div>
          ) : (
            <ErrorEstado mensaje="Este episodio aún no está disponible. Prueba con otro episodio o reintenta en unos minutos." />
          )
        ) : (
          <div
            className="relative mx-auto w-full max-w-6xl overflow-hidden rounded-xl border border-zinc-800 bg-black shadow-2xl shadow-black/60"
            role="region"
            aria-label={`Reproductor de video: ${titulo}, episodio ${ep}`}
          >
            <div ref={contenedorRef} className="aspect-video w-full" />

            {/* Conectando: overlay elegante hasta el primer "playing" del
                servidor activo (montaje, cambio automático o manual) */}
            <OverlayConectando
              visible={!reproduciendo && !falloTotal}
              lento={conexionLenta}
            />

            {/* Reanudar: overlay no bloqueante (solo los botones capturan) */}
            {reanudar && (
              <div className="pointer-events-none absolute inset-0 z-10 flex items-end justify-center p-4">
                <div className="pointer-events-auto flex flex-wrap items-center justify-center gap-2 rounded-lg border border-zinc-700 bg-zinc-950/95 px-3 py-2.5 shadow-2xl shadow-black/70">
                  <p className="text-sm text-zinc-200">
                    ¿Continuar desde{" "}
                    <span className="font-mono font-semibold text-red-400">
                      {formatoTiempo(reanudar.posicion)}
                    </span>
                    ?
                  </p>
                  <button
                    type="button"
                    onClick={() => continuarDesde(reanudar.posicion)}
                    aria-label="Continuar desde la posición guardada"
                    className="inline-flex h-9 items-center rounded-md bg-red-600 px-3 text-xs font-semibold text-white transition-colors hover:bg-red-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-red-500"
                  >
                    Continuar
                  </button>
                  <button
                    type="button"
                    onClick={desdeElPrincipio}
                    aria-label="Reproducir desde el principio"
                    className="inline-flex h-9 items-center rounded-md border border-zinc-700 bg-zinc-900/80 px-3 text-xs font-medium text-zinc-300 transition-colors hover:border-zinc-500 hover:text-zinc-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-red-500"
                  >
                    Desde el principio
                  </button>
                </div>
              </div>
            )}

            {/* Autoplay del siguiente episodio: cuenta atrás cancelable */}
            {siguiente.activo && (
              <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-4 bg-zinc-950/85 p-6 text-center">
                <div className="space-y-1">
                  <p className="text-lg font-bold text-zinc-50">
                    Siguiente episodio en{" "}
                    <span className="text-red-400">{siguiente.segundos}s</span>
                  </p>
                  <p className="text-xs text-zinc-500">
                    {titulo} · EP {ep + 1}
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={verSiguienteAhora}
                    aria-label="Ver el siguiente episodio ahora"
                    className="inline-flex h-11 items-center rounded-lg bg-red-600 px-6 text-sm font-semibold text-white transition-all hover:bg-red-500 active:scale-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-red-500"
                  >
                    Ver ahora
                  </button>
                  <button
                    type="button"
                    onClick={cancelarSiguiente}
                    aria-label="Cancelar el autoplay del siguiente episodio"
                    className="inline-flex h-11 items-center rounded-lg border border-zinc-700 bg-zinc-900/80 px-6 text-sm font-medium text-zinc-300 transition-colors hover:border-zinc-500 hover:text-zinc-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-red-500"
                  >
                    Cancelar
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Rescate: todos los servidores fallaron — no te vayas */}
        {falloTotal && (
          <RescateEpisodio
            onReintentar={reintentarServidores}
            onOtroEpisodio={
              epAlternativo !== null ? () => irAEpisodio(epAlternativo) : undefined
            }
            numeroOtroEpisodio={epAlternativo ?? undefined}
            enlaceExterno={detalle?.fuentes[0]?.url}
            nombreExterno={detalle?.fuentes[0]?.nombre}
          />
        )}

        {/* Título + navegación de episodios */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-black tracking-tight text-zinc-50 sm:text-2xl">{titulo}</h1>
            <span className="inline-flex h-6 items-center rounded bg-red-600 px-2 text-xs font-bold text-white">
              EP {ep}
            </span>
            {/* Badge de idioma destacado: LATINO gana si el servidor activo
                O el anime completo lo es; si no, el idioma más preciso
                disponible (servidor → detalle → sub). */}
            {(detalle || servidor) && (
              <BadgeIdioma
                idioma={
                  servidor?.idioma === "latino" || detalle?.idioma === "latino"
                    ? "latino"
                    : (servidor?.idioma ?? detalle?.idioma ?? "sub")
                }
                className="h-7 px-2.5 text-xs"
              />
            )}
            {/* v9 · TOGGLE DE IDIOMA con conteo honesto: el motor de
                carrera GARANTIZA que el idioma elegido gane siempre que
                haya servidores vivos de ese idioma (ventana de gracia). */}
            <div
              className="inline-flex overflow-hidden rounded border border-zinc-700"
              role="group"
              aria-label="Idioma de reproducción"
            >
              {(["latino", "sub"] as const).map((opcion) => {
                const activo = idiomaVer === opcion;
                const conteo =
                  opcion === "latino"
                    ? carrera.data?.idiomas?.latino
                    : carrera.data?.idiomas?.sub;
                return (
                  <button
                    key={opcion}
                    type="button"
                    onClick={() => {
                      guardarIdiomaAnime(slug, opcion);
                      setIdiomaVer(opcion);
                    }}
                    aria-pressed={activo}
                    title={
                      conteo === undefined
                        ? `Reproducir en ${opcion === "latino" ? "español latino" : "japonés subtitulado"}`
                        : conteo === 0
                          ? `${opcion === "latino" ? "Sin doblaje vivo ahora" : "Sin servidores sub ahora"}`
                          : `${conteo} servidor${conteo === 1 ? "" : "es"} ${opcion} en la carrera`
                    }
                    className={`h-7 px-2.5 text-xs font-bold uppercase tracking-wide transition-colors ${
                      activo
                        ? "bg-red-600 text-white"
                        : conteo === 0
                          ? "bg-zinc-900 text-zinc-600"
                          : "bg-zinc-900 text-zinc-300 hover:bg-zinc-800 hover:text-red-400"
                    }`}
                  >
                    {opcion === "latino" ? "Latino" : "Sub"}
                    {typeof conteo === "number" && conteo > 0 && (
                      <span className="ml-1 opacity-70">{conteo}</span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => irAEpisodio(ep - 1)}
              disabled={ep <= 1}
              aria-label="Episodio anterior"
              className="inline-flex h-11 items-center gap-2 rounded-lg border border-zinc-700 bg-zinc-900 px-4 text-sm font-medium text-zinc-200 transition-colors hover:border-red-700 hover:text-red-400 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-zinc-700 disabled:hover:text-zinc-200"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              Anterior
            </button>
            <button
              type="button"
              onClick={() => irAEpisodio(ep + 1)}
              aria-label="Siguiente episodio"
              className="inline-flex h-11 items-center gap-2 rounded-lg bg-red-600 px-4 text-sm font-semibold text-white transition-all hover:bg-red-500 active:scale-95"
            >
              Siguiente
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>

            {/* Descargar + Compartir */}
            <div className="ml-auto flex flex-wrap items-center gap-3">
              <a
                href={hrefDescarga}
                download
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Descargar este episodio"
                aria-disabled={descargaBloqueada || undefined}
                title={descargaBloqueada ? tituloDescarga : `Descargar EP ${ep} en MP4`}
                className={`inline-flex h-11 items-center gap-2 rounded-lg border border-zinc-700 bg-zinc-900 px-4 text-sm font-medium text-zinc-200 transition-colors hover:border-red-700 hover:text-red-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-red-500 ${
                  descargaBloqueada ? "pointer-events-none opacity-40" : ""
                }`}
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                Descargar
              </a>
              <button
                type="button"
                onClick={() => void compartir()}
                aria-label="Compartir este episodio"
                className="inline-flex h-11 items-center gap-2 rounded-lg border border-zinc-700 bg-zinc-900 px-4 text-sm font-medium text-zinc-200 transition-colors hover:border-red-700 hover:text-red-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-red-500"
              >
                <Share2 className="h-4 w-4" aria-hidden="true" />
                Compartir
              </button>
            </div>
          </div>
        </div>

        {/* Conexión automática — modelo "todo en 1 página": el motor elige
            la mejor opción solo y el usuario NUNCA ve servidores. Solo
            queda este estado simple + un botón discreto de rescate. */}
        {servidor && (
          <section
            aria-label="Estado de la conexión"
            className="flex flex-wrap items-center gap-3"
          >
            <p className="flex items-center gap-2 text-xs font-medium text-zinc-500">
              <span
                className={`h-2 w-2 rounded-full ${
                  falloTotal
                    ? "bg-red-500"
                    : reproduciendo
                      ? "bg-emerald-500"
                      : "animate-pulse bg-amber-400"
                }`}
                aria-hidden="true"
              />
              {falloTotal ? "Sin conexión" : reproduciendo ? "Conectado" : "Conectando"}
            </p>
            {servidor.idioma && <BadgeIdioma idioma={servidor.idioma} />}
            <button
              type="button"
              onClick={probarOtraConexion}
              aria-label="Probar otra conexión"
              className="ml-auto inline-flex h-9 items-center gap-2 rounded-full border border-zinc-800 bg-zinc-900 px-4 text-xs font-medium text-zinc-400 transition-colors hover:border-zinc-600 hover:text-zinc-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-red-500"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              ¿No funciona? Probar otra conexión
            </button>
          </section>
        )}
      </div>

      {/* Lista lateral de episodios */}
      <aside
        aria-label="Lista de episodios"
        className="min-w-0 space-y-3 lg:max-h-[60vh] lg:overflow-y-auto lg:pr-1"
      >
        <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-500">
          <ListVideo className="h-3.5 w-3.5" aria-hidden="true" />
          Episodios
        </p>
        {/* Salto rápido de episodio */}
        {episodios.length > 0 && (
          <form
            className="flex gap-2"
            onSubmit={(evento) => {
              evento.preventDefault();
              const n = Number.parseInt(episodioSalto, 10);
              if (Number.isFinite(n) && episodios.some((e) => e.numero === n)) {
                setEpisodioSalto("");
                navegar(`/ver/${encodeURIComponent(slug)}/${n}`);
              } else {
                toast.error(`Ese episodio no existe (1–${episodios.length})`);
              }
            }}
          >
            <Input
              type="number"
              min={1}
              inputMode="numeric"
              value={episodioSalto}
              onChange={(evento) => setEpisodioSalto(evento.target.value)}
              placeholder="Ir al episodio…"
              aria-label="Número de episodio al que saltar"
              className="h-10 border-zinc-700 bg-zinc-900 text-sm text-zinc-200 placeholder:text-zinc-600 focus-visible:border-red-600 focus-visible:ring-red-600/30"
            />
            <button
              type="submit"
              aria-label="Ir al episodio indicado"
              className="h-10 shrink-0 rounded-md bg-red-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-red-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-red-500"
            >
              Ir
            </button>
          </form>
        )}
        {anime.isLoading ? (
          <SkeletonGrid n={6} />
        ) : episodios.length === 0 ? (
          <p className="rounded-xl border border-dashed border-zinc-800 bg-zinc-900/40 p-4 text-sm text-zinc-500">
            No hay listado de episodios para este título. Usa los botones Anterior / Siguiente para
            moverte entre episodios.
          </p>
        ) : (
          <ol className={`grid grid-cols-5 gap-2 lg:grid-cols-6 ${CLASE_SCROLL}`}>
            {epsBloque.map((e) => (
              <li key={e.numero}>
                <button
                  type="button"
                  onClick={() => irAEpisodio(e.numero)}
                  aria-current={e.numero === ep ? "true" : undefined}
                  aria-label={`Ir al episodio ${e.numero}`}
                  className={`h-11 w-full rounded-md border text-sm font-semibold transition-all ${
                    e.numero === ep
                      ? "border-red-600 bg-red-600 text-white shadow-md shadow-red-950/60"
                      : "border-zinc-800 bg-zinc-900 text-zinc-400 hover:scale-105 hover:border-red-700 hover:text-red-300"
                  }`}
                >
                  {e.numero}
                </button>
              </li>
            ))}
          </ol>
        )}
        {/* Navegación de bloques: 1-100 · 101-200 · … (series largas) */}
        {episodios.length > TAMANO_BLOQUE && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            {Array.from({ length: totalBloques }, (_, i) => {
              const desde = i * TAMANO_BLOQUE + 1;
              const hasta = Math.min((i + 1) * TAMANO_BLOQUE, episodios.length);
              const activo = i === bloque;
              return (
                <button
                  key={i}
                  type="button"
                  onClick={() => elegirBloque(i)}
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
      </aside>
    </div>
  );
}
