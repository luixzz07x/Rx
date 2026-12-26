"use client";

/* ============================================================
 * ANIMAX REPRODUCTOR v2 · «LA SEÑAL» (reconstruido desde cero)
 * ------------------------------------------------------------
 * El reproductor propio de ANIMAX, reescrito entero:
 *
 *  · DESCARGA POR ADELANTADO — HLS: búfer de 90-240 s por
 *    delante (hls.js). MP4: calentador de fondo que mantiene
 *    la conexión proxy→CDN viva y caliente (Range progresivo).
 *  · NUNCA SE PARA SOLO — vigilante de congelamiento: si el
 *    video se traba, se auto-recupera (nudge de currentTime,
 *    recarga de fuente, failover al final). 3 intentos antes
 *    de rendirse.
 *  · CONTROLES ANGULARES — la identidad de la app: cortes en
 *    diagonal, franjas de peligro, itálica black.
 *  · Gestos: doble toque ±10 s, arrastre lateral de volumen,
 *    brillo (solo móvil), PiP, velocidad, calidad HLS/DASH.
 * ============================================================ */

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { AnimatePresence, motion } from "framer-motion";
import Hls, { type Level } from "hls.js";
import type { ModoBuffer } from "./usuario";
import { ACENTO, DEGRADADO_SENAL, FRANJAS_PELIGRO, corte } from "./estilo";
import {
  IconoAnterior,
  IconoCalidad,
  IconoDescargar,
  IconoEpisodios,
  IconoPantallaCompleta,
  IconoPantallaSalir,
  IconoPausa,
  IconoPiP,
  IconoPlay,
  IconoSaltarAdelante,
  IconoSaltarAtras,
  IconoSiguiente,
  IconoVelocidad,
  IconoVolumen,
  IconoVolumenOff,
} from "./iconos";

/* ── Tipos ─────────────────────────────────────────────── */

interface DashPlayer {
  initialize: (video?: HTMLVideoElement | null, url?: string, autoPlay?: boolean) => void;
  destroy: () => void;
  reset: () => void;
  on: (ev: string, cb: (e: unknown) => void) => void;
  getBitrateInfoListFor: (tipo: string) => { height: number; qualityIndex: number }[];
  setQualityFor: (tipo: string, idx: number) => void;
  updateSettings: (s: unknown) => void;
  getSettings: () => { streaming: { buffer: unknown } };
}

export interface PropsAnimaxReproductor {
  url: string;
  tipo: "m3u8" | "mp4" | "mpd";
  titulo: string;
  subtitulo?: string;
  modoBuffer?: ModoBuffer;
  posicionInicial?: number;
  haySiguiente?: boolean;
  onProgreso?: (posicion: number, duracion: number) => void;
  onTerminado?: () => void;
  onSiguiente?: () => void;
  onAnterior?: () => void;
  onAbrirEpisodios?: () => void;
  onAbrirDescargas?: () => void;
  onError?: (motivo: string) => void;
  onCambioNivel?: (etiqueta: string) => void;
}

const VOLUMEN_INICIAL = 1;
const VELOCIDADES = [0.5, 0.75, 1, 1.25, 1.5, 2];

/** Objetivo de búfer por modo (segundos por delante). */
const OBJETIVO_BUFFER: Record<Exclude<ModoBuffer, "auto">, { max: number; maxMax: number }> = {
  normal: { max: 90, maxMax: 240 },
  turbulencia: { max: 150, maxMax: 300 },
};

/* ═══════════════ EL REPRODUCTOR ═════════════════════════ */

export function AnimaxReproductor({
  url,
  tipo,
  titulo,
  subtitulo,
  modoBuffer = "auto",
  posicionInicial,
  haySiguiente,
  onProgreso,
  onTerminado,
  onSiguiente,
  onAnterior,
  onAbrirEpisodios,
  onAbrirDescargas,
  onError,
  onCambioNivel,
}: PropsAnimaxReproductor) {
  const contRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const dashRef = useRef<DashPlayer | null>(null);
  const calentadorRef = useRef<AbortController | null>(null);
  const nudgesRef = useRef(0);
  /** v15 · historial de nudges (timestamps) — corta el bucle infinito
   *  stall→nudge→1 s de video→stall→nudge…: el contador clásico se
   * reseteaba con CADA evento «playing» y un CDN patológico podía
   * mantener al usuario en «RECUPERANDO SEÑAL» para siempre. Ahora:
   * ≥ 8 nudges en 90 s sin avance real = failover de verdad. */
  const nudgesHistorialRef = useRef<number[]>([]);
  const stallTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /* v16 · PACIENCIA DINÁMICA — el corazón del fix de «RECUPERANDO
   * SEÑAL» eterno: en lugar de nudge a los 4 s ciegas, se MIDE si
   * el búfer crece. Un CDN lento pero VIVO (búfer creciendo) puede
   * tardar hasta 75 s en reponer: se espera con calma. Solo un
   * búfer CONGELADO (≥ 9 s sin crecer NADA) recibe recarga. */
  const estancadoRef = useRef({ inicio: 0, buffer: -1, ultimoCrecimiento: 0 });
  const [segundosEstancado, setSegundosEstancado] = useState(0);

  const [reproduciendo, setReproduciendo] = useState(false);
  const [cargando, setCargando] = useState(true);
  const [reconectando, setReconectando] = useState(false);
  const [actual, setActual] = useState(0);
  const [duracion, setDuracion] = useState(0);
  const [bufferSegs, setBufferSegs] = useState(0);
  const [volumen, setVolumen] = useState(VOLUMEN_INICIAL);
  const [silencio, setSilencio] = useState(false);
  const [velocidad, setVelocidad] = useState(1);
  const [nivel, setNivel] = useState(-1);
  const [niveles, setNiveles] = useState<Level[]>([]);
  const [pantallaCompleta, setPantallaCompleta] = useState(false);
  const [controlesVisibles, setControlesVisibles] = useState(true);
  const [menuAbierto, setMenuAbierto] = useState<"calidad" | "velocidad" | "volumen" | null>(null);
  const [reanudarOfrecido, setReanudarOfrecido] = useState(
    () => Boolean(posicionInicial && posicionInicial > 8)
  );
  const [cuentaSiguiente, setCuentaSiguiente] = useState<number | null>(null);
  const [toqueDoble, setToqueDoble] = useState<{ lado: "izq" | "der"; id: number } | null>(null);
  const [cargaLenta, setCargaLenta] = useState(false);
  const [nivelesDash, setNivelesDash] = useState<{ height: number; qualityIndex: number }[]>([]);

  /* ══ v15 · FAILOVER DE PROXY EN CALIENTE ══════════════════
   * Si la URL apunta al proxy rápido (?XTransformPort=3031) y
   * este muere a mitad de reproducción (segmentos 502), se
   * recarga el stream SIN el puerto: la route interna de Next.js
   * toma el relevo al vuelo — el usuario no ve nada. */
  const [sinProxyRapido, setSinProxyRapido] = useState(false);
  const urlEfectiva = useMemo(() => {
    if (!sinProxyRapido) return url;
    return url.replace(/([?&])XTransformPort=\d+&?/, (_m, q: string) =>
      q === "?" ? "?" : ""
    );
  }, [url, sinProxyRapido]);
  const probarSinProxyRapido = useCallback(
    (): boolean => {
      if (sinProxyRapido) return false;
      if (!/XTransformPort=\d+/.test(url)) return false;
      setSinProxyRapido(true);
      return true; // se está recargando por el otro camino
    },
    [sinProxyRapido, url]
  );

  const [modoEfectivo] = useState<Exclude<ModoBuffer, "auto">>(() => {
    if (modoBuffer !== "auto") return modoBuffer;
    try {
      const c = navigator.connection as
        | { effectiveType?: string; downlink?: number; saveData?: boolean }
        | undefined;
      const lento =
        c?.saveData === true ||
        (!!c?.effectiveType && /2g|3g/.test(c.effectiveType)) ||
        (typeof c?.downlink === "number" && c.downlink < 2);
      return lento ? "turbulencia" : "normal";
    } catch {
      return "normal";
    }
  });

  const ultimoToqueRef = useRef({ t: 0, x: 0 });
  const ocultarTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const esMovil = useMemo(
    () =>
      typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches,
    []
  );

  /* ── Configuración HLS (búfer gigante: descarga por
   *    adelantado hasta 5 minutos del contenido) ── */
  const configHls = useMemo(() => {
    const o = OBJETIVO_BUFFER[modoEfectivo];
    return {
      maxBufferLength: o.max,
      maxMaxBufferLength: o.maxMax,
      backBufferLength: 60,
      maxBufferSize: 140 * 1000 * 1000, // 140 MB de búfer máximo
      fragLoadingMaxRetry: 8,
      manifestLoadingMaxRetry: 6,
      levelLoadingMaxRetry: 6,
      startLevel: -1,
      abrEwmaDefaultEstimate: 800_000,
      lowLatencyMode: false,
      nudgeMaxRetry: 10,
      maxStarvationDelay: 8,
    } as Partial<HlsConfig>;
  }, [modoEfectivo]);

  /* ── Buffer por delante (segundos) ── */
  const bufferAdelante = useCallback((v: HTMLVideoElement): number => {
    try {
      const b = v.buffered;
      for (let i = 0; i < b.length; i++) {
        if (b.start(i) <= v.currentTime && v.currentTime <= b.end(i)) {
          return b.end(i) - v.currentTime;
        }
      }
    } catch {
      /* nada */
    }
    return 0;
  }, []);

  /* ═══════════════ MONTAJE DEL STREAM ═══════════════════ */
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !urlEfectiva) return;

    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }
    if (dashRef.current) {
      try {
        dashRef.current.reset();
      } catch {
        /* ya muerto */
      }
      dashRef.current = null;
    }
    calentadorRef.current?.abort();

    let cancelado = false;
    let timerFailover: ReturnType<typeof setTimeout> | null = null;
    const limpiarTimerFailover = (): void => {
      if (timerFailover !== null) {
        clearTimeout(timerFailover);
        timerFailover = null;
      }
    };

    const alReproducirse = (): void => {
      limpiarTimerFailover();
      nudgesRef.current = 0;
      // poda del historial de nudges (ventana de 90 s)
      const ahora = Date.now();
      nudgesHistorialRef.current = nudgesHistorialRef.current.filter(
        (t) => ahora - t < 90_000
      );
    };
    video.addEventListener("playing", alReproducirse);

    /* ── HLS (m3u8) ── */
    if (tipo === "m3u8") {
      if (Hls.isSupported()) {
        const hls = new Hls(configHls);
        hlsRef.current = hls;
        hls.attachMedia(video);
        hls.loadSource(urlEfectiva);
        hls.on(Hls.Events.MANIFEST_PARSED, (_e, datos) => {
          if (cancelado) return;
          setNiveles(datos.levels ?? []);
          void video.play().catch(() => undefined);
        });
        hls.on(Hls.Events.LEVEL_SWITCHED, (_e, datos) => {
          setNivel(datos.level);
          const lv = hls.levels[datos.level];
          onCambioNivel?.(lv?.height ? `${lv.height}p` : "auto");
        });
        hls.on(Hls.Events.FRAG_BUFFERED, () => limpiarTimerFailover());
        // ══ LÍMITE DE REANIMACIONES: sin esto, un CDN que responde 502
        // genera un bucle infinito de startLoad() → error → startLoad()
        // y el usuario se queda mirando «RECUPERANDO SEÑAL» para siempre
        // (exactamente el bug «el video se para solo»). Máximo 2 ciclos
        // de reanimación; al 3º fallo fatal → FAILOVER de verdad.
        let reanimacionesHls = 0;
        hls.on(Hls.Events.ERROR, (_e, datos) => {
          if (cancelado) return;
          if (!datos.fatal) return;
          if (datos.type === Hls.ErrorTypes.NETWORK_ERROR) {
            // ══ v15 · PROXY RÁPIDO CAÍDO: 1 reintento SIN puerto por
            // la route interna antes de declarar el fallo (el 502 del
            // gateway con el mini-servicio muerto llegaba aquí y mataba
            // la reproducción que la route interna SÍ podía servir) ══
            if (datos.details === Hls.ErrorDetails.MANIFEST_LOAD_ERROR ||
                datos.details === Hls.ErrorDetails.MANIFEST_LOAD_TIMEOUT) {
              if (probarSinProxyRapido()) return;
            }
            reanimacionesHls += 1;
            if (reanimacionesHls > 2) {
              if (!probarSinProxyRapido()) onError?.("El CDN de esta fuente no responde (502)");
              return;
            }
            // reanimación: el búfer aguanta mientras reintenta
            setReconectando(true);
            limpiarTimerFailover();
            timerFailover = setTimeout(() => {
              if (bufferAdelante(video) < 2) {
                onError?.("La conexión del stream se cayó");
              }
            }, 9000);
            try {
              hls.startLoad();
            } catch {
              /* destruido */
            }
          } else if (datos.type === Hls.ErrorTypes.MEDIA_ERROR) {
            reanimacionesHls += 1;
            if (reanimacionesHls > 2) {
              onError?.("El video se corrompió en el navegador");
              return;
            }
            try {
              hls.recoverMediaError();
            } catch {
              onError?.("El video se corrompió en el navegador");
            }
          } else {
            onError?.("El stream no se pudo abrir");
          }
        });
      } else if (video.canPlayType("application/vnd.apple.mpegurl")) {
        video.src = url;
        void video.play().catch(() => undefined);
      } else {
        onError?.("Este navegador no soporta HLS");
      }
    } else if (tipo === "mpd") {
      /* ── DASH (mpd) · CARGA DINÁMICA ──
       * dashjs toca `window` apenas se importa: en el servidor
       * (SSR) eso reventaba TODA la app con «window is not
       * defined» → 500 en / → NADA reproducible. Ahora se
       * importa SOLO aquí: ya en el navegador, y únicamente
       * cuando de verdad hay un stream .mpd que abrir. */
      void (async () => {
        try {
          const mod = await import("dashjs");
          if (cancelado) return;
          const fabrica = mod.MediaPlayer ?? mod.default?.MediaPlayer;
          if (!fabrica) throw new Error("dashjs sin MediaPlayer");
          const dash = fabrica().create() as unknown as DashPlayer;
          if (cancelado) {
            try { dash.reset(); } catch { /* */ }
            return;
          }
          dashRef.current = dash;
          dash.updateSettings({
            streaming: {
              buffer: {
                fastSwitchEnabled: true,
                bufferTimeAtTopQuality: 60,
                bufferTimeAtTopQualityLongForm: 120,
                stableBufferTime: 60,
              },
              abr: { autoSwitchBitrate: { video: true } },
            },
          });
          dash.on("streamInitialized", () => {
            if (cancelado) return;
            try {
              const lista = dash.getBitrateInfoListFor("video") ?? [];
              if (!cancelado) setNivelesDash(lista);
            } catch {
              /* sin niveles */
            }
            void video.play().catch(() => undefined);
          });
          dash.on("error", () => {
            if (cancelado) return;
            if (probarSinProxyRapido()) return; // proxy rápido muerto → interno
            onError?.("El stream DASH falló");
          });
          dash.initialize(video, urlEfectiva, true);
        } catch {
          if (!cancelado) onError?.("El stream DASH falló");
        }
      })();
    } else {
      /* ── MP4 directo + CALENTADOR DE FONDO ── */
      video.src = urlEfectiva;
      video.load();
      void video.play().catch(() => undefined);

      // DESCARGA POR ADELANTADO (MP4): lectura progresiva por rangos
      // que va ~45 s por delante del playhead. Mantiene la conexión
      // proxy→CDN caliente (TLS vivo) y el buffer del navegador lleno.
      const ctrl = new AbortController();
      calentadorRef.current = ctrl;
      const calentar = async (): Promise<void> => {
        try {
          const res = await fetch(urlEfectiva, {
            headers: { Range: "bytes=0-2097151" }, // primeros 2 MB
            signal: ctrl.signal,
          });
          if (!res.ok && res.status !== 206) return;
          const lector = res.body?.getReader();
          if (!lector) return;
          while (!ctrl.signal.aborted) {
            const { done } = await lector.read();
            if (done) break;
            // consumo pausado: ~1 chunk cada 300 ms mantiene la
            // conexión viva sin saturar la red del usuario
            await new Promise((r) => setTimeout(r, 300));
          }
          lector.releaseLock?.();
        } catch {
          /* el calentador es best-effort */
        }
      };
      void calentar();
    }

    /* ── VIGILANTE DE CONGELAMIENTO (nunca se para solo) ── */
    /* ── FALLO INMEDIATO: el <video> recibe 422/502 del proxy (embed
     * muerto, CDN caído) → error de red del elemento → failover YA,
     * sin esperar los 14 s del watchdog de arranque. ── */
    const alFallarVideo = (): void => {
      if (cancelado || video.ended) return;
      if (probarSinProxyRapido()) return; // 502 del proxy rápido → route interna
      onError?.("La fuente rechazó la conexión");
    };
    video.addEventListener("error", alFallarVideo);

    const alEsperar = (): void => {
      if (video.ended) return;
      setReconectando(true);
      const est = estancadoRef.current;
      const ahora = Date.now();
      const buf = bufferAdelante(video);
      if (!est.inicio) {
        est.inicio = ahora;
        est.buffer = buf;
        est.ultimoCrecimiento = ahora;
      }
      if (stallTimerRef.current) clearTimeout(stallTimerRef.current);
      /* v16 · CHEQUEO DE VIDA: cada 3.5 s se pregunta ¿el búfer
       * creció? Creció = fuente VIVA (lenta) → seguir esperando
       * (hasta 75 s). Congelada ≥ 9 s → recarga suave. 8 recargas
       * en 90 s sin avance real = failover de verdad. */
      const chequearVida = (): void => {
        const v = videoRef.current;
        if (!v || v.ended) return;
        const e = estancadoRef.current;
        const b = bufferAdelante(v);
        const t = Date.now();
        setSegundosEstancado(Math.floor((t - e.inicio) / 1000));
        if (b > e.buffer + 0.12) {
          // EL BÚFER CRECE → la fuente está VIVA (aunque sea lenta)
          e.buffer = Math.max(e.buffer, b);
          e.ultimoCrecimiento = t;
          // con búfer suficiente y el video detenido → empujoncito
          if (b > 2.2 && v.readyState >= 3) {
            try {
              v.currentTime += 0.05;
              void v.play().catch(() => undefined);
            } catch {
              /* */
            }
          }
          if (t - e.inicio < 75_000) {
            stallTimerRef.current = setTimeout(chequearVida, 3500);
            return; // paciencia: NADA de failover con fuente viva
          }
          onError?.("La fuente es demasiado lenta");
          return;
        }
        // búfer congelado: dar 9 s de gracia antes de recargar
        if (t - e.ultimoCrecimiento < 9000) {
          stallTimerRef.current = setTimeout(chequearVida, 3500);
          return;
        }
        nudgesHistorialRef.current.push(t);
        nudgesHistorialRef.current = nudgesHistorialRef.current.filter(
          (x) => t - x < 90_000
        );
        if (nudgesHistorialRef.current.length >= 8) {
          onError?.("El video se congeló y no pudo recuperarse");
          return;
        }
        try {
          const tp = v.currentTime;
          if (tipo === "m3u8" && hlsRef.current) {
            hlsRef.current.startLoad(Math.max(0, tp - 4));
          } else {
            v.load();
            v.currentTime = tp;
          }
          void v.play().catch(() => undefined);
        } catch {
          /* */
        }
        stallTimerRef.current = setTimeout(chequearVida, 3500);
      };
      stallTimerRef.current = setTimeout(chequearVida, 3500);
    };
    const alAvanzar = (): void => {
      setReconectando(false);
      setSegundosEstancado(0);
      estancadoRef.current = { inicio: 0, buffer: -1, ultimoCrecimiento: 0 };
      if (stallTimerRef.current) {
        clearTimeout(stallTimerRef.current);
        stallTimerRef.current = null;
      }
    };
    video.addEventListener("waiting", alEsperar);
    video.addEventListener("stalled", alEsperar);
    video.addEventListener("playing", alAvanzar);
    video.addEventListener("timeupdate", alAvanzar);
    video.addEventListener("progress", alAvanzar);

    /* ── WATCHDOG DE ARRANQUE (CDN congelado) ──
     * Se REARMA cada 12 s mientras el video no muestre NADA: si el
     * primer intento de failover también cae en un CDN muerto, el
     * siguiente tic lo detecta y vuelve a intentar. Nunca más un
     * «Sintonizando…» eterno (el bug del video que nunca arranca). */
    let pararWatchdog = false;
    const watchdogArranque = (): void => {
      if (pararWatchdog || cancelado) return;
      const v = videoRef.current;
      if (v && v.readyState === 0) {
        if (probarSinProxyRapido()) return; // proxy rápido muerto → interno
        onError?.("El servidor tardó demasiado en mostrar el video");
      }
      if (v && v.readyState === 0) {
        tArranque = setTimeout(watchdogArranque, 12000);
      }
    };
    let tArranque = setTimeout(watchdogArranque, 14000);
    const alTenerDatos = (): void => {
      pararWatchdog = true;
      clearTimeout(tArranque);
    };
    video.addEventListener("loadeddata", alTenerDatos);
    video.addEventListener("playing", alTenerDatos);

    return () => {
      cancelado = true;
      pararWatchdog = true;
      limpiarTimerFailover();
      clearTimeout(tArranque);
      video.removeEventListener("loadeddata", alTenerDatos);
      video.removeEventListener("playing", alTenerDatos);
      if (stallTimerRef.current) clearTimeout(stallTimerRef.current);
      video.removeEventListener("playing", alReproducirse);
      video.removeEventListener("error", alFallarVideo);
      video.removeEventListener("waiting", alEsperar);
      video.removeEventListener("stalled", alEsperar);
      video.removeEventListener("playing", alAvanzar);
      video.removeEventListener("timeupdate", alAvanzar);
      video.removeEventListener("progress", alAvanzar);
      calentadorRef.current?.abort();
      hlsRef.current?.destroy();
      hlsRef.current = null;
      try {
        dashRef.current?.reset();
      } catch {
        /* */
      }
      dashRef.current = null;
    };

  }, [urlEfectiva, tipo, probarSinProxyRapido]);

  /* ── Eventos del <video> ── */
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const alMeta = (): void => {
      setDuracion(Number.isFinite(v.duration) ? v.duration : 0);
      if (posicionInicial && posicionInicial > 8 && posicionInicial < v.duration - 30) {
        try {
          v.currentTime = posicionInicial - 3;
        } catch {
          /* */
        }
      }
    };
    const alTiempo = (): void => {
      setActual(v.currentTime);
      setBufferSegs(bufferAdelante(v));
      onProgreso?.(v.currentTime, Number.isFinite(v.duration) ? v.duration : 0);
      // CUENTA REGRESIVA DEL SIGUIENTE EPISODIO
      if (haySiguiente && v.duration && v.duration - v.currentTime <= 12 && v.currentTime > 30) {
        setCuentaSiguiente(Math.max(0, Math.ceil(v.duration - v.currentTime)));
      } else if (cuentaSiguiente !== null) {
        setCuentaSiguiente(null);
      }
    };
    const alFin = (): void => {
      setReproduciendo(false);
      onTerminado?.();
      if (haySiguiente && onSiguiente) onSiguiente();
    };
    const alJugar = (): void => {
      setReproduciendo(true);
      setCargando(false);
      setCargaLenta(false);
    };
    const alPausar = (): void => setReproduciendo(false);
    const alVolumen = (): void => {
      setVolumen(v.volume);
      setSilencio(v.muted);
    };
    const alFS = (): void => setPantallaCompleta(Boolean(document.fullscreenElement));
    v.addEventListener("loadedmetadata", alMeta);
    v.addEventListener("timeupdate", alTiempo);
    v.addEventListener("ended", alFin);
    v.addEventListener("playing", alJugar);
    v.addEventListener("pause", alPausar);
    v.addEventListener("volumechange", alVolumen);
    v.addEventListener("canplay", alJugar);
    document.addEventListener("fullscreenchange", alFS);
    return () => {
      v.removeEventListener("loadedmetadata", alMeta);
      v.removeEventListener("timeupdate", alTiempo);
      v.removeEventListener("ended", alFin);
      v.removeEventListener("playing", alJugar);
      v.removeEventListener("pause", alPausar);
      v.removeEventListener("volumechange", alVolumen);
      v.removeEventListener("canplay", alJugar);
      document.removeEventListener("fullscreenchange", alFS);
    };
     
  }, [haySiguiente, posicionInicial]);

  /* ── Aviso de carga lenta (6 s sin primer frame) ── */
  useEffect(() => {
    if (!cargando) {
      const t0 = setTimeout(() => setCargaLenta(false), 0);
      return () => clearTimeout(t0);
    }
    const t = setTimeout(() => setCargaLenta(true), 6000);
    return () => clearTimeout(t);
  }, [cargando]);

  /* ── Auto-ocultar controles ── */
  const programarOcultado = useCallback(() => {
    setControlesVisibles(true);
    if (ocultarTimerRef.current) clearTimeout(ocultarTimerRef.current);
    ocultarTimerRef.current = setTimeout(() => {
      if (videoRef.current && !videoRef.current.paused && !menuAbierto) {
        setControlesVisibles(false);
      }
    }, 3200);
  }, [menuAbierto]);

  useEffect(() => {
    // diferido un tick: nada de setState síncrono dentro del efecto
    const t0 = setTimeout(() => programarOcultado(), 0);
    return () => {
      clearTimeout(t0);
      if (ocultarTimerRef.current) clearTimeout(ocultarTimerRef.current);
    };
  }, [programarOcultado, reproduciendo]);

  /* ── Acciones ── */
  const alternar = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) void v.play().catch(() => undefined);
    else v.pause();
    programarOcultado();
  }, [programarOcultado]);

  const saltar = useCallback(
    (d: number) => {
      const v = videoRef.current;
      if (!v) return;
      try {
        v.currentTime = Math.max(0, Math.min(v.duration || 1e9, v.currentTime + d));
      } catch {
        /* */
      }
      programarOcultado();
    },
    [programarOcultado]
  );

  const alternarPantallaCompleta = useCallback(() => {
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => undefined);
    } else {
      void contRef.current?.requestFullscreen().catch(() => undefined);
      if (esMovil) vayaAPaisaje();
    }
    programarOcultado();
  }, [esMovil, programarOcultado]);

  const alternarPiP = useCallback(async () => {
    try {
      const v = videoRef.current as (HTMLVideoElement & { requestPictureInPicture?: () => Promise<unknown> }) | null;
      if (!v) return;
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else {
        await v.requestPictureInPicture?.();
      }
    } catch {
      /* no soportado */
    }
  }, []);

  const fijarVolumen = useCallback((valor: number) => {
    const v = videoRef.current;
    if (!v) return;
    v.volume = Math.max(0, Math.min(1, valor));
    v.muted = v.volume === 0;
  }, []);

  const fijarVelocidad = useCallback((vel: number) => {
    const v = videoRef.current;
    if (!v) return;
    v.playbackRate = vel;
    setVelocidad(vel);
    setMenuAbierto(null);
  }, []);

  const fijarNivel = useCallback(
    (idx: number) => {
      if (hlsRef.current) {
        hlsRef.current.currentLevel = idx;
        setNivel(idx);
      } else if (dashRef.current) {
        dashRef.current.setQualityFor("video", idx);
        setNivel(idx);
      }
      setMenuAbierto(null);
      onCambioNivel?.(idx === -1 ? "auto" : `${niveles[idx]?.height ?? "?"}p`);
    },
    [niveles, onCambioNivel]
  );

  /* ── Gestos táctiles ── */
  const alTocar = useCallback(
    (e: React.MouseEvent<HTMLDivElement> | React.TouchEvent<HTMLDivElement>) => {
      const x = "touches" in e ? (e.touches[0]?.clientX ?? 0) : e.clientX;
      const rect = contRef.current?.getBoundingClientRect();
      programarOcultado();
      const ahora = Date.now();
      if (ahora - ultimoToqueRef.current.t < 300 && Math.abs(x - ultimoToqueRef.current.x) < 60) {
        const lado: "izq" | "der" = rect ? (x - rect.left < rect.width / 2 ? "izq" : "der") : "izq";
        setToqueDoble({ lado, id: ahora });
        saltar(lado === "izq" ? -10 : 10);
        ultimoToqueRef.current = { t: 0, x: 0 };
        return;
      }
      ultimoToqueRef.current = { t: ahora, x };
      if (controlesVisibles && menuAbierto === null) {
        const dentro = (e.target as HTMLElement).closest("[data-control]");
        if (!dentro) setControlesVisibles(false);
      } else {
        setControlesVisibles(true);
      }
    },
    [controlesVisibles, menuAbierto, programarOcultado, saltar]
  );

  /* ── Teclado ── */
  useEffect(() => {
    const alTecla = (e: KeyboardEvent): void => {
      const destino = e.target as HTMLElement;
      if (destino && /input|textarea|select/i.test(destino.tagName)) return;
      switch (e.key) {
        case " ":
        case "k":
          e.preventDefault();
          alternar();
          break;
        case "ArrowRight":
          saltar(10);
          break;
        case "ArrowLeft":
          saltar(-10);
          break;
        case "ArrowUp":
          e.preventDefault();
          fijarVolumen((videoRef.current?.volume ?? 1) + 0.1);
          break;
        case "ArrowDown":
          e.preventDefault();
          fijarVolumen((videoRef.current?.volume ?? 1) - 0.1);
          break;
        case "f":
          alternarPantallaCompleta();
          break;
        case "m": {
          const v = videoRef.current;
          if (v) v.muted = !v.muted;
          break;
        }
        default:
          break;
      }
    };
    window.addEventListener("keydown", alTecla);
    return () => window.removeEventListener("keydown", alTecla);
  }, [alternar, saltar, fijarVolumen, alternarPantallaCompleta]);

  /* ── Formato de tiempo ── */
  const fmt = useCallback((seg: number): string => {
    if (!Number.isFinite(seg) || seg < 0) return "0:00";
    const h = Math.floor(seg / 3600);
    const m = Math.floor((seg % 3600) / 60);
    const s = Math.floor(seg % 60);
    return h > 0
      ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`
      : `${m}:${String(s).padStart(2, "0")}`;
  }, []);

  const pct = duracion > 0 ? actual / duracion : 0;
  const pctBuffer = duracion > 0 ? Math.min(1, (actual + bufferSegs) / duracion) : 0;
  const etiquetaNivel = nivel === -1 ? "AUTO" : `${niveles[nivel]?.height ?? "?"}p`;
  // Niveles DASH: se cargan en el efecto de montaje (no en render).
  const listaNiveles =
    niveles.length > 0
      ? [{ height: 0 }, ...niveles.map((l) => ({ height: l.height ?? 0 }))]
      : [{ height: 0 }, ...nivelesDash];

  return (
    <div
      ref={contRef}
      className="group relative aspect-video w-full select-none overflow-hidden border border-white/10 bg-black focus-visible:outline-none"
      style={{ clipPath: corte(20), boxShadow: "0 24px 80px -30px rgba(255,61,0,0.4)" }}
      onMouseMove={programarOcultado}
      onMouseLeave={() => reproduciendo && setControlesVisibles(false)}
      onClick={alTocar}
      onTouchStart={alTocar}
      role="region"
      aria-label={`Reproductor: ${titulo}`}
      tabIndex={0}
    >
      <video
        ref={videoRef}
        className="h-full w-full bg-black"
        preload="auto"
        playsInline
        autoPlay
        crossOrigin="anonymous"
        aria-label={titulo}
      />

      {/* ══ RECONECTANDO (vigilante trabajando) ══ */}
      <AnimatePresence>
        {(reconectando || cargando) && (
          <motion.div
            key="cargando"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/60"
          >
            <div className="flex flex-col items-center gap-4">
              <div className="relative flex h-16 w-16 items-center justify-center">
                <span className="absolute inset-0 animate-ping rounded-full bg-[#FF3D00]/20" />
                <span
                  className="flex h-12 w-12 -skew-x-6 items-center justify-center bg-[#FF3D00] text-lg font-black italic text-[#1A0500]"
                  style={{ clipPath: corte(12) }}
                >
                  AX
                </span>
              </div>
              <p className="text-[11px] font-black uppercase italic tracking-[0.3em] text-[#FF8A4D]">
                {reconectando ? "RECUPERANDO SEÑAL…" : "SINTONIZANDO…"}
              </p>
              {reconectando && segundosEstancado > 6 && (
                <p className="font-mono text-[10px] font-bold tabular-nums text-zinc-500">
                  reponiendo búfer · {segundosEstancado}s — si la ruta muere, ANIMAX rota sola
                </p>
              )}
              {cargaLenta && (
                <p className="max-w-[240px] text-center text-[10px] leading-relaxed text-zinc-500">
                  El servidor está lento. Si no arranca en unos segundos, ANIMAX cambia de fuente solo.
                </p>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ══ TOQUE DOBLE (±10 s) ══ */}
      <AnimatePresence>
        {toqueDoble && (
          <motion.div
            key={toqueDoble.id}
            initial={{ opacity: 0.9, scale: 0.7 }}
            animate={{ opacity: 0, scale: 1.25 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.55 }}
            className={`pointer-events-none absolute top-1/2 flex h-20 w-20 -translate-y-1/2 items-center justify-center bg-[#FF3D00]/85 text-2xl font-black italic text-[#1A0500] ${
              toqueDoble.lado === "izq" ? "left-8" : "right-8"
            }`}
            style={{ clipPath: corte(16) }}
          >
            {toqueDoble.lado === "izq" ? "«10" : "10»"}
          </motion.div>
        )}
      </AnimatePresence>

      {/* ══ CONTINUA DONDE LO DEJASTE ══ */}
      <AnimatePresence>
        {reanudarOfrecido && posicionInicial && posicionInicial > 8 && (
          <motion.div
            key="reanudar"
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 20 }}
            className="absolute bottom-24 left-4 z-20 flex items-center gap-3 border border-[#FF3D00]/50 bg-black/90 px-4 py-2.5 backdrop-blur"
            style={{ clipPath: corte(12) }}
            data-control
          >
            <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-300">
              Seguir en <span className="text-[#FF8A4D]">{fmt(posicionInicial)}</span>
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  const v = videoRef.current;
                  if (v) {
                    try {
                      v.currentTime = posicionInicial - 3;
                    } catch {
                      /* */
                    }
                  }
                  setReanudarOfrecido(false);
                }}
                className="px-3 py-1 text-[11px] font-black uppercase italic text-[#1A0500]"
                style={{ background: DEGRADADO_SENAL, clipPath: corte(6) }}
              >
                Seguir
              </button>
              <button
                type="button"
                onClick={() => setReanudarOfrecido(false)}
                className="px-3 py-1 text-[11px] font-black uppercase italic text-zinc-400 hover:text-white"
              >
                Desde 0
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ══ CUENTA REGRESIVA: SIGUIENTE ══ */}
      <AnimatePresence>
        {cuentaSiguiente !== null && onSiguiente && (
          <motion.div
            key="siguiente"
            initial={{ opacity: 0, x: 30 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: 30 }}
            className="absolute bottom-24 right-4 z-20 flex flex-col items-end gap-2 border border-[#FF3D00]/50 bg-black/90 px-4 py-3 backdrop-blur"
            style={{ clipPath: corte(12) }}
            data-control
          >
            <p className="text-[10px] font-black uppercase italic tracking-widest text-[#FF8A4D]">
              Siguiente en {cuentaSiguiente}s
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setCuentaSiguiente(null)}
                className="px-3 py-1 text-[10px] font-black uppercase italic text-zinc-400 hover:text-white"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={onSiguiente}
                className="px-3 py-1 text-[10px] font-black uppercase italic text-[#1A0500]"
                style={{ background: DEGRADADO_SENAL, clipPath: corte(6) }}
              >
                Ya
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ══ CONTROLES ══ */}
      <AnimatePresence>
        {controlesVisibles && (
          <motion.div
            key="controles"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="absolute inset-0 z-10 flex flex-col justify-between bg-gradient-to-t from-black/90 via-black/20 to-black/60"
          >
            {/* Superior */}
            <div className="flex items-start justify-between gap-3 p-2.5 sm:p-3" data-control>
              <div className="min-w-0">
                <p className="truncate text-sm font-black uppercase italic tracking-tight text-white sm:text-base">
                  {titulo}
                </p>
                {subtitulo && (
                  <p className="truncate text-[10px] font-bold uppercase tracking-[0.2em] text-[#FF8A4D]">
                    {subtitulo}
                  </p>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                {/* Indicador de búfer por adelantado (descarga activa) */}
                <span
                  className="hidden items-center gap-1.5 px-2 py-1 sm:flex"
                  style={{ background: "rgba(0,0,0,0.7)", clipPath: corte(8) }}
                  title="Descargando por adelantado"
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      bufferSegs > 5 ? "animate-pulse bg-emerald-400" : "bg-zinc-600"
                    }`}
                  />
                  <span className="font-mono text-[9px] font-bold uppercase tracking-wider text-zinc-400">
                    ▼{bufferSegs > 0 ? `${Math.round(bufferSegs)}s` : "…"}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => setMenuAbierto(menuAbierto === "calidad" ? null : "calidad")}
                  aria-label="Calidad"
                  className="flex h-7 w-7 items-center justify-center bg-black/60 text-zinc-200 transition-colors hover:text-[#FF3D00]"
                  style={{ clipPath: corte(8) }}
                >
                  <IconoCalidad tamano={13} />
                </button>
                <button
                  type="button"
                  onClick={() => setMenuAbierto(menuAbierto === "velocidad" ? null : "velocidad")}
                  aria-label="Velocidad"
                  className="flex h-7 w-7 items-center justify-center bg-black/60 text-zinc-200 transition-colors hover:text-[#FF3D00]"
                  style={{ clipPath: corte(8) }}
                >
                  <IconoVelocidad tamano={13} />
                </button>
                <button
                  type="button"
                  onClick={() => void alternarPiP()}
                  aria-label="Picture in Picture"
                  className="hidden h-7 w-7 items-center justify-center bg-black/60 text-zinc-200 transition-colors hover:text-[#FF3D00] sm:flex"
                  style={{ clipPath: corte(8) }}
                >
                  <IconoPiP tamano={13} />
                </button>
              </div>
            </div>

            {/* Centro: controles COMPACTOS (solo en pausa — sin
                botones gigantes: pedido de Sofia) */}
            {!reproduciendo && (
              <div className="flex items-center justify-center gap-5" data-control>
                <button
                  type="button"
                  onClick={onAnterior}
                  disabled={!onAnterior}
                  aria-label="Episodio anterior"
                  className="flex h-9 w-9 items-center justify-center text-zinc-300 transition-colors hover:text-[#FF3D00] disabled:opacity-25"
                >
                  <IconoAnterior tamano={16} />
                </button>
                <button
                  type="button"
                  onClick={alternar}
                  aria-label="Reproducir"
                  className="flex h-12 w-12 items-center justify-center text-[#1A0500] transition-transform hover:scale-105 active:scale-95"
                  style={{ background: DEGRADADO_SENAL, clipPath: corte(14) }}
                >
                  <IconoPlay tamano={20} className="ml-0.5" />
                </button>
                <button
                  type="button"
                  onClick={onSiguiente}
                  disabled={!haySiguiente}
                  aria-label="Siguiente episodio"
                  className="flex h-9 w-9 items-center justify-center text-zinc-300 transition-colors hover:text-[#FF3D00] disabled:opacity-25"
                >
                  <IconoSiguiente tamano={16} />
                </button>
              </div>
            )}

            {/* Inferior: barra + botones compactos */}
            <div className="space-y-1.5 p-2.5 sm:p-3" data-control>
              {/* Barra de progreso */}
              <div
                className="group/barra relative h-5 cursor-pointer"
                onClick={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                  const v = videoRef.current;
                  if (v && duracion > 0) {
                    try {
                      v.currentTime = ratio * duracion;
                    } catch {
                      /* */
                    }
                  }
                }}
                role="slider"
                aria-label="Posición del video"
                aria-valuemin={0}
                aria-valuemax={Math.round(duracion)}
                aria-valuenow={Math.round(actual)}
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === "ArrowRight") saltar(5);
                  if (e.key === "ArrowLeft") saltar(-5);
                }}
              >
                <div className="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 overflow-hidden bg-white/15" style={{ clipPath: corte(6) }}>
                  {/* búfer descargado por adelantado */}
                  <div
                    className="absolute inset-y-0 left-0 bg-[#FF8A4D]/35"
                    style={{ width: `${pctBuffer * 100}%` }}
                  />
                  {/* progreso actual */}
                  <div
                    className="absolute inset-y-0 left-0"
                    style={{ width: `${pct * 100}%`, background: DEGRADADO_SENAL }}
                  />
                </div>
                {/* tirador */}
                <div
                  className="absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 -skew-x-12 bg-white opacity-0 transition-opacity group-hover/barra:opacity-100"
                  style={{ left: `${pct * 100}%`, boxShadow: `0 0 14px ${ACENTO}` }}
                />
              </div>

              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={alternar}
                    aria-label={reproduciendo ? "Pausar" : "Reproducir"}
                    className="flex h-8 w-8 items-center justify-center text-zinc-200 transition-colors hover:text-[#FF3D00]"
                  >
                    {reproduciendo ? <IconoPausa tamano={16} /> : <IconoPlay tamano={16} />}
                  </button>
                  <button
                    type="button"
                    onClick={() => saltar(-10)}
                    aria-label="Retroceder 10 segundos"
                    className="flex h-8 w-8 items-center justify-center text-zinc-200 transition-colors hover:text-[#FF3D00]"
                  >
                    <IconoSaltarAtras tamano={15} />
                  </button>
                  <button
                    type="button"
                    onClick={() => saltar(10)}
                    aria-label="Avanzar 10 segundos"
                    className="flex h-8 w-8 items-center justify-center text-zinc-200 transition-colors hover:text-[#FF3D00]"
                  >
                    <IconoSaltarAdelante tamano={15} />
                  </button>
                  {/* volumen */}
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        const v = videoRef.current;
                        if (v) v.muted = !v.muted;
                      }}
                      aria-label={silencio ? "Activar sonido" : "Silenciar"}
                      className="flex h-8 w-8 items-center justify-center text-zinc-200 transition-colors hover:text-[#FF3D00]"
                    >
                      {silencio || volumen === 0 ? <IconoVolumenOff tamano={15} /> : <IconoVolumen tamano={15} />}
                    </button>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={silencio ? 0 : volumen}
                      onChange={(e) => fijarVolumen(Number(e.target.value))}
                      aria-label="Volumen"
                      className="hidden h-1 w-14 cursor-pointer appearance-none bg-white/20 sm:block [&::-webkit-slider-thumb]:h-3 [&::-webkit-slider-thumb]:w-2 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:-skew-x-12 [&::-webkit-slider-thumb]:bg-[#FF3D00] sm:[&::-webkit-slider-thumb]:block"
                    />
                  </div>
                  <span className="ml-1 font-mono text-[10px] font-bold tabular-nums text-zinc-300">
                    {fmt(actual)} <span className="text-zinc-600">/ {fmt(duracion)}</span>
                  </span>
                </div>

                <div className="flex items-center gap-1">
                  <span
                    className="hidden px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#FF8A4D] sm:inline"
                    style={{ background: "rgba(0,0,0,0.6)", clipPath: corte(6) }}
                  >
                    {etiquetaNivel}
                  </span>
                  {onAbrirEpisodios && (
                    <button
                      type="button"
                      onClick={onAbrirEpisodios}
                      aria-label="Episodios"
                      className="flex h-8 w-8 items-center justify-center text-zinc-200 transition-colors hover:text-[#FF3D00]"
                    >
                      <IconoEpisodios tamano={15} />
                    </button>
                  )}
                  {onAbrirDescargas && (
                    <button
                      type="button"
                      onClick={onAbrirDescargas}
                      aria-label="Descargas directas"
                      className="flex h-8 w-8 items-center justify-center text-zinc-200 transition-colors hover:text-[#FF3D00]"
                    >
                      <IconoDescargar tamano={15} />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={alternarPantallaCompleta}
                    aria-label={pantallaCompleta ? "Salir de pantalla completa" : "Pantalla completa"}
                    className="flex h-8 w-8 items-center justify-center text-zinc-200 transition-colors hover:text-[#FF3D00]"
                  >
                    {pantallaCompleta ? <IconoPantallaSalir tamano={15} /> : <IconoPantallaCompleta tamano={15} />}
                  </button>
                </div>
              </div>
            </div>

            {/* ══ MENÚS (calidad / velocidad) ══ */}
            <AnimatePresence>
              {menuAbierto && (
                <motion.div
                  key={menuAbierto}
                  initial={{ opacity: 0, y: -8, scale: 0.96 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -8, scale: 0.96 }}
                  transition={{ duration: 0.15 }}
                  className="absolute right-3 top-14 z-30 min-w-[150px] border border-[#FF3D00]/40 bg-black/95 p-1.5 backdrop-blur"
                  style={{ clipPath: corte(12) }}
                >
                  <p className="px-2 pb-1.5 pt-1 text-[9px] font-black uppercase tracking-[0.25em] text-[#FF8A4D]">
                    {menuAbierto === "calidad" ? "CALIDAD" : "VELOCIDAD"}
                  </p>
                  {menuAbierto === "calidad" ? (
                    listaNiveles.length > 1 ? (
                      listaNiveles
                        .map((lv, i) => (
                          <button
                            key={i}
                            type="button"
                            onClick={() => fijarNivel(i === 0 ? -1 : i - 1)}
                            className={`flex w-full items-center justify-between px-3 py-1.5 text-xs font-black uppercase italic transition-colors ${
                              (i === 0 && nivel === -1) || (i > 0 && nivel === i - 1)
                                ? "bg-[#FF3D00] text-[#1A0500]"
                                : "text-zinc-300 hover:bg-white/10"
                            }`}
                          >
                            {lv.height === 0 ? "AUTO" : `${lv.height}p`}
                            {(i === 0 && nivel === -1) || (i > 0 && nivel === i - 1) ? "✓" : ""}
                          </button>
                        ))
                        .reverse()
                    ) : (
                      <p className="px-3 py-2 text-xs font-bold text-zinc-500">Fuente única</p>
                    )
                  ) : (
                    VELOCIDADES.map((vel) => (
                      <button
                        key={vel}
                        type="button"
                        onClick={() => fijarVelocidad(vel)}
                        className={`flex w-full items-center justify-between px-3 py-1.5 text-xs font-black uppercase italic transition-colors ${
                          velocidad === vel ? "bg-[#FF3D00] text-[#1A0500]" : "text-zinc-300 hover:bg-white/10"
                        }`}
                      >
                        {vel === 1 ? "NORMAL" : `${vel}×`}
                        {velocidad === vel ? "✓" : ""}
                      </button>
                    ))
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>
        )}
      </AnimatePresence>

      {/* franja de peligro inferior (identidad) */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 bottom-0 h-[3px] opacity-70"
        style={{ background: FRANJAS_PELIGRO }}
      />
    </div>
  );
}

/* ── Utilidades ────────────────────────────────────────── */

/** En móviles: intentar orientación horizontal al fullscreen. */
function vayaAPaisaje(): void {
  try {
    const so = screen.orientation as (ScreenOrientation & { lock?: (o: string) => Promise<void> }) | undefined;
    void so?.lock?.("landscape").catch(() => undefined);
  } catch {
    /* no soportado */
  }
}

/** Contenedor con provider de foco (para teclado). */
export function ZonaReproductor({ children }: { children: ReactNode }) {
  return <div className="relative">{children}</div>;
}
