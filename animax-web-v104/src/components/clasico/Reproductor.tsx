"use client";

/* ============================================================
 * ANIMAX REPRODUCTOR · reproductor de video 100% PROPIO
 * ------------------------------------------------------------
 * Nada de librerías de player: controles, gestos, menús y
 * máscaras diseñados desde cero para ANIMAX ULTRA.
 *
 *  · BÚFER ADELANTADO 45-90 s (la "técnica del buffing"):
 *    con hls.js se configura maxBufferLength según el modo:
 *      - auto        → detecta la conexión (2g/3g = turbulencia)
 *      - turbulencia → 90-120 s por delante del playhead
 *      - normal      → 30-45 s
 *    y el HUD muestra SIEMPRE cuántos segundos hay cargados
 *    por delante ("Precarga: 67 s").
 *  · Barra de progreso con rango de búfer pintado (como los
 *    CDNs pintan lo descargado), arrastrable con pointer.
 *  · Doble toque a izquierda/derecha = ±10 s con onda.
 *  · Calidad (niveles HLS), velocidad, PiP, pantalla completa.
 *  · Failover: si el stream muere, avisa al padre para cambiar
 *    de servidor solo.
 * ============================================================ */

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import Hls, { type Level } from "hls.js";
import {
  IconoAnterior,
  IconoBateria,
  IconoCalidad,
  IconoChevronIzq,
  IconoEpisodios,
  IconoPantallaCompleta,
  IconoPantallaSalir,
  IconoPausa,
  IconoPiP,
  IconoPlay,
  IconoSaltarAdelante,
  IconoSaltarAtras,
  IconoSiguiente,
  IconoTurbulencia,
  IconoVelocidad,
  IconoVolumen,
  IconoVolumenOff,
} from "./iconos";
import type { ModoBuffer } from "./usuario";

/* ⚠️ El autoplay ya NO silencia: el video nace con volumen 1.0 y
 * sonido activo. Si el navegador bloquea el autoplay con sonido,
 * queda esperando el toque del usuario (botón play gigante) — nunca
 * más "se oye bajito y no puedo subir el volumen". */
const VOLUMEN_INICIAL = 1;

const VELOCIDADES = [0.5, 0.75, 1, 1.25, 1.5, 2];

/** Segundos de precarga objetivo según modo (la técnica del
 *  buffing: el video va ADELANTADO 45-90 s de lo que ves). */
const OBJETIVO_BUFFER: Record<ModoBuffer, { max: number; maxMax: number }> = {
  normal: { max: 45, maxMax: 60 },
  turbulencia: { max: 90, maxMax: 120 },
  auto: { max: 60, maxMax: 90 },
};

export interface PropsReproductor {
  /** URL final del stream (ya pasada por el proxy si hace falta). */
  url: string;
  /** m3u8 | mp4 */
  tipo: "m3u8" | "mp4";
  titulo: string;
  subtitulo?: string;
  /** Modo de búfer elegido por el usuario (ajustes). */
  modoBuffer: ModoBuffer;
  /** Posición guardada para reanudar (segundos). */
  posicionInicial?: number;
  /** Si hay episodio siguiente (para el auto-play final). */
  haySiguiente: boolean;
  /** Callbacks hacia la vista contenedora. */
  onProgreso?: (posicion: number, duracion: number) => void;
  onTerminado?: () => void;
  onSiguiente?: () => void;
  onAnterior?: () => void;
  onAbrirEpisodios?: () => void;
  onError?: (motivo: string) => void;
  onCambioNivel?: (etiqueta: string) => void;
}

const fmt = (s: number) => {
  const v = Math.max(0, Math.floor(s || 0));
  const h = Math.floor(v / 3600);
  const m = Math.floor((v % 3600) / 60);
  const seg = v % 60;
  return h > 0
    ? `${h}:${String(m).padStart(2, "0")}:${String(seg).padStart(2, "0")}`
    : `${m}:${String(seg).padStart(2, "0")}`;
};

export function Reproductor({
  url,
  tipo,
  titulo,
  subtitulo,
  modoBuffer,
  posicionInicial,
  haySiguiente,
  onProgreso,
  onTerminado,
  onSiguiente,
  onAnterior,
  onAbrirEpisodios,
  onError,
  onCambioNivel,
}: PropsReproductor) {
  const contRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<Hls | null>(null);

  const [reproduciendo, setReproduciendo] = useState(false);
  const [cargando, setCargando] = useState(true);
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
  const [modoEfectivo] = useState<ModoBuffer>(() => {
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
  const [toqueDoble, setToqueDoble] = useState<{ lado: "izq" | "der"; id: number } | null>(null);
  const [cargaLenta, setCargaLenta] = useState(false);

  const ultimoToqueRef = useRef<{ t: number; x: number }>({ t: 0, x: 0 });

  /* ── Detección de móvil (pantalla completa automática al dar play,
 * tal como pidió el usuario: el celular entra a pantalla completa
 * al reproducir un anime). ── */
  const esMovil = useMemo(
    () =>
      typeof window !== "undefined" &&
      window.matchMedia("(pointer: coarse)").matches,
    []
  );
  const yaPidioFsRef = useRef(false);
  const fsPendienteRef = useRef(false);

  /* ── Aviso de carga lenta (6 s sin primer frame) ── */
  useEffect(() => {
    if (!cargando) {
      // Limpieza asincrónica (patrón lint-safe: nunca setState sync)
      const t0 = setTimeout(() => setCargaLenta(false), 0);
      return () => clearTimeout(t0);
    }
    const t = setTimeout(() => setCargaLenta(true), 6000);
    return () => clearTimeout(t);
  }, [cargando]);

  /* ── WATCHDOG DE ARRANQUE (CDN congelado): si el stream no muestra
   * NADA en 14 s (socket a medias, CDN muerto a la mitad del primer
   * fragmento), se avisa al padre para que el FAILOVER de UltraSearch
   * cambie de fuente. Sin esto el usuario se quedaba mirando la
   * máscara "Cargando reproductor de Animax" para siempre. ── */
  useEffect(() => {
    if (!cargando || reproduciendo || actual > 0.5) return;
    const t = setTimeout(() => {
      const v = videoRef.current;
      if (!v || v.readyState === 0) {
        onError?.("El servidor tardó demasiado en mostrar el video");
      }
    }, 14000);
    return () => clearTimeout(t);
  }, [cargando, reproduciendo, actual, onError]);

  const configHls = useMemo(() => {
    const o = OBJETIVO_BUFFER[modoEfectivo];
    return {
      // ══ LA TÉCNICA DEL BUFFING ══
      // El video se precarga ADELANTADO hasta 45-90 s (o 90-120 en
      // turbulencia) del punto que el usuario está viendo: con wifi
      // malo los cortes desaparecen porque el búfer ya lo tiene.
      maxBufferLength: o.max,
      maxMaxBufferLength: o.maxMax,
      backBufferLength: 30,
      maxBufferSize: 90 * 1000 * 1000,
      // reintentos generosos: los CDNs de video hostiles fallan a ráfagas
      fragLoadingMaxRetry: 6,
      manifestLoadingMaxRetry: 4,
      levelLoadingMaxRetry: 4,
      startLevel: -1,
      abrEwmaDefaultEstimate: 500_000,
      lowLatencyMode: false,
    };
  }, [modoEfectivo]);

  /* ── Montaje del stream ─────────────────────────────── */
  // La vista contenedora remonta el reproductor al cambiar de URL
  // (key = slug|ep|servidor|-intento), así que NO hacen falta resets
  // de estado aquí: cada montaje nace limpio.
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !url) return;

    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    let cancelado = false;

    /* ── FIX FAILOVER ESPURIO ────────────────────────────────
     * Antes, tras un NETWORK_ERROR el startLoad() reanimaba el
     * stream PERO el timer de 8 s llamaba a onError INCONDICIONAL-
     * MENTE: si el stream se había recuperado (lo normal en CDNs
     * que fallan a ráfagas), se forzaba un failover espurio →
     * remount del player → el video se cortaba reproduciéndose.
     * Ahora: el timer se GUARDA, se CANCELA con señal de vida
     * ("playing" del <video> y FRAG_BUFFERED de hls.js) y antes
     * de dispararse comprueba el estado REAL: reproduciendo con
     * > 2 s de búfer por delante = el stream está vivo. */
    let timerFailoverEspurio: ReturnType<typeof setTimeout> | null = null;

    const limpiarTimerFailover = (): void => {
      if (timerFailoverEspurio !== null) {
        clearTimeout(timerFailoverEspurio);
        timerFailoverEspurio = null;
      }
    };

    /** Segundos de búfer cargados POR DELANTE del playhead. */
    const bufferAdelante = (v: HTMLVideoElement): number => {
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
    };

    // señal de vida del <video>: se cancela el failover pendiente
    const alReproducirse = (): void => limpiarTimerFailover();
    video.addEventListener("playing", alReproducirse);

    if (tipo === "m3u8") {
      if (Hls.isSupported()) {
        const hls = new Hls(configHls);
        hlsRef.current = hls;
        hls.attachMedia(video);
        hls.loadSource(url);
        hls.on(Hls.Events.MANIFEST_PARSED, (_e, datos) => {
          if (cancelado) return;
          setNiveles(datos.levels ?? []);
          video.play().catch(() => undefined);
        });
        hls.on(Hls.Events.LEVEL_SWITCHED, (_e, datos) => {
          setNivel(datos.level);
          const lv = hls.levels[datos.level];
          onCambioNivel?.(lv?.height ? `${lv.height}p` : "auto");
        });
        // señal de vida de hls.js: fragmento metido al búfer → la
        // red se recuperó, se cancela el failover pendiente
        hls.on(Hls.Events.FRAG_BUFFERED, limpiarTimerFailover);
        hls.on(Hls.Events.ERROR, (_e, datos) => {
          if (datos.fatal) {
            if (datos.type === Hls.ErrorTypes.NETWORK_ERROR) {
              // reintento de red una vez; si persiste → failover.
              // El timer queda GUARDADO: si el stream revive antes
              // de 8 s (playing/FRAG_BUFFERED) se cancela solo.
              hls.startLoad();
              limpiarTimerFailover(); // sin timers apilados
              timerFailoverEspurio = setTimeout(() => {
                if (cancelado) return;
                // ESTADO REAL: reproduciendo y con > 2 s de búfer
                // por delante → el startLoad() funcionó; era una
                // ráfaga del CDN, NO un failover.
                const v = videoRef.current ?? video;
                if (!v.paused && bufferAdelante(v) > 2) return;
                onError?.("La conexión con el servidor de video cayó");
              }, 8000);
            } else if (datos.type === Hls.ErrorTypes.MEDIA_ERROR) {
              hls.recoverMediaError();
            } else {
              onError?.("El stream no se pudo iniciar");
            }
          }
        });
      } else if (video.canPlayType("application/vnd.apple.mpegURL")) {
        video.src = url; // HLS nativo (Safari/iOS)
        video.play().catch(() => undefined);
      } else {
        onError?.("Este navegador no soporta HLS");
      }
    } else {
      video.src = url;
      video.load();
      video.play().catch(() => undefined);
    }

    return () => {
      cancelado = true;
      // el efecto se desmonta: que nunca dispare el failover diferido
      limpiarTimerFailover();
      video.removeEventListener("playing", alReproducirse);
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
    };
  }, [url, tipo]);

  /* ── Eventos del elemento <video> ───────────────────── */
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;

    const onLoaded = () => {
      setCargando(false);
      setDuracion(v.duration || 0);
      if (posicionInicial && posicionInicial > 8 && posicionInicial < (v.duration || 1e9) - 15) {
        try {
          v.currentTime = posicionInicial;
        } catch {
          /* nada */
        }
        setReanudarOfrecido(false);
      } else if (posicionInicial && posicionInicial > 8) {
        // si la posición guardada cae al final, se ofrece reanudar igual
        setReanudarOfrecido(true);
      }
    };
    const onPlay = () => setReproduciendo(true);
    const onPause = () => setReproduciendo(false);
    const onTime = () => {
      setActual(v.currentTime || 0);
      // búfer por delante (la métrica del buffing)
      try {
        const b = v.buffered;
        let adelante = 0;
        for (let i = 0; i < b.length; i++) {
          if (b.start(i) <= v.currentTime && v.currentTime <= b.end(i)) {
            adelante = b.end(i) - v.currentTime;
            break;
          }
        }
        setBufferSegs(adelante);
      } catch {
        /* nada */
      }
      onProgreso?.(v.currentTime || 0, v.duration || 0);
    };
    const onWaiting = () => setCargando(true);
    const onPlaying = () => setCargando(false);
    const onCanPlay = () => setCargando(false);
    const onEnded = () => {
      setReproduciendo(false);
      onTerminado?.();
      if (haySiguiente) setCuentaSiguiente(10);
    };
    const onVideoError = () => {
      if (tipo === "mp4") onError?.("El servidor de video falló");
    };
    const onVol = () => {
      setVolumen(v.volume);
      setSilencio(v.muted);
    };

    v.addEventListener("loadedmetadata", onLoaded);
    v.addEventListener("play", onPlay);
    v.addEventListener("pause", onPause);
    v.addEventListener("timeupdate", onTime);
    v.addEventListener("waiting", onWaiting);
    v.addEventListener("playing", onPlaying);
    v.addEventListener("canplay", onCanPlay);
    v.addEventListener("ended", onEnded);
    v.addEventListener("error", onVideoError);
    v.addEventListener("volumechange", onVol);
    // ══ FIX VOLUMEN ══: nace con volumen 1.0 y SIN silencio. El
    // autoplay con sonido puede ser bloqueado por el navegador: en
    // ese caso el botón play queda esperando el toque del usuario
    // (gesto real → reproduce CON sonido, sin trucos de mute).
    v.volume = VOLUMEN_INICIAL;
    v.muted = false;
    try {
      if (v.muted) v.muted = false;
    } catch {
      /* iOS viejos */
    }
    return () => {
      v.removeEventListener("loadedmetadata", onLoaded);
      v.removeEventListener("play", onPlay);
      v.removeEventListener("pause", onPause);
      v.removeEventListener("timeupdate", onTime);
      v.removeEventListener("waiting", onWaiting);
      v.removeEventListener("playing", onPlaying);
      v.removeEventListener("canplay", onCanPlay);
      v.removeEventListener("ended", onEnded);
      v.removeEventListener("error", onVideoError);
      v.removeEventListener("volumechange", onVol);
    };
  }, [haySiguiente, posicionInicial, tipo]);

  /* ── Cuenta atrás del siguiente episodio ────────────── */
  useEffect(() => {
    if (cuentaSiguiente === null) return;
    if (cuentaSiguiente <= 0) {
      // transición asincrónica (patrón lint-safe)
      const t0 = setTimeout(() => {
        setCuentaSiguiente(null);
        onSiguiente?.();
      }, 0);
      return () => clearTimeout(t0);
    }
    const t = setTimeout(() => setCuentaSiguiente((c) => (c === null ? null : c - 1)), 1000);
    return () => clearTimeout(t);
  }, [cuentaSiguiente, onSiguiente]);

  /* ── Auto-ocultar controles ───────────────────────────
   * Cada interacción produce un "pulso" que reinicia el temporizador
   * de ocultamiento (3,6 s). Sin setState síncrono en efectos. */
  const [pulso, setPulso] = useState(0);
  const programarOcultar = useCallback(() => {
    setControlesVisibles(true);
    setPulso((p) => p + 1);
  }, []);

  useEffect(() => {
    if (!reproduciendo || !controlesVisibles) return;
    const t = setTimeout(() => {
      setControlesVisibles(false);
      setMenuAbierto(null);
    }, 3600);
    return () => clearTimeout(t);
  }, [reproduciendo, controlesVisibles, pulso]);

  /* ── Pantalla completa + orientación (móvil) ──────────
 * Se define ANTES de los efectos que lo usan. */
  const pedirPantallaCompleta = useCallback(async () => {
    try {
      const el = contRef.current as (HTMLDivElement & {
        webkitRequestFullscreen?: () => Promise<void> | void;
      }) | null;
      const vd = videoRef.current as (HTMLVideoElement & {
        webkitEnterFullscreen?: () => void;
      }) | null;
      if (document.fullscreenElement) return;
      if (el?.requestFullscreen) {
        await el.requestFullscreen();
      } else if (el?.webkitRequestFullscreen) {
        await el.webkitRequestFullscreen();
      } else if (vd?.webkitEnterFullscreen) {
        // iOS: única vía es el fullscreen nativo del <video>
        vd.webkitEnterFullscreen();
      }
      // En pantalla completa se intenta bloquear en horizontal (el
      // anime es 16:9). Si el navegador no lo permite, se ignora.
      const so = screen.orientation as (ScreenOrientation & {
        lock?: (o: string) => Promise<void>;
      }) | undefined;
      so?.lock?.("landscape").catch(() => undefined);
    } catch {
      /* el navegador puede rechazar; nunca rompe la reproducción */
    }
  }, []);

  /* ── Pantalla completa (escucha de cambios) ─────────── */
  useEffect(() => {
    const onFs = () => setPantallaCompleta(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFs);
    return () => document.removeEventListener("fullscreenchange", onFs);
  }, []);

  /* ── PANTALLA COMPLETA AUTOMÁTICA (celular): cuando arranca la
   * reproducción el teléfono entra a pantalla completa y se intenta
   * bloquear en horizontal — tal como pidió el usuario. Solo la
   * primera vez; después el botón de FS queda bajo su control. ── */
  useEffect(() => {
    if (!reproduciendo || !esMovil || !fsPendienteRef.current) return;
    fsPendienteRef.current = false;
    void pedirPantallaCompleta();
  }, [reproduciendo, esMovil, pedirPantallaCompleta]);

  /* ── Pulso de los botones (los BotonControl avisan por CustomEvent
   * para mantener los controles visibles sin acoplamientos). ── */
  useEffect(() => {
    const el = contRef.current;
    if (!el) return;
    const onPulso = () => programarOcultar();
    el.addEventListener("animax:pulso", onPulso);
    return () => el.removeEventListener("animax:pulso", onPulso);
  }, [programarOcultar]);

  /* ── Teclado (escritorio) ───────────────────────────── */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === "INPUT") return;
      const v = videoRef.current;
      if (!v) return;
      switch (e.key) {
        case " ":
        case "k": {
          e.preventDefault();
          const vd = videoRef.current;
          if (vd) {
            if (vd.paused) void vd.play().catch(() => undefined);
            else vd.pause();
          }
          break;
        }
        case "ArrowRight":
          v.currentTime = Math.min(v.currentTime + 10, v.duration || 1e9);
          break;
        case "ArrowLeft":
          v.currentTime = Math.max(v.currentTime - 10, 0);
          break;
        case "m":
          v.muted = !v.muted;
          break;
        case "f": {
          const el = contRef.current;
          if (document.fullscreenElement) {
            void document.exitFullscreen().catch(() => undefined);
          } else if (el) {
            void el.requestFullscreen?.().catch(() => undefined);
          }
          break;
        }
      }
      programarOcultar();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [programarOcultar]);

  const alternarPantallaCompleta = () => {
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => undefined);
      const so = screen.orientation as (ScreenOrientation & {
        unlock?: () => void;
      }) | undefined;
      try {
        so?.unlock?.();
      } catch {
        /* nada */
      }
    } else {
      void pedirPantallaCompleta();
    }
  };

  const alternarPlay = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      // El toque es un gesto real: garantiza audio con volumen.
      try {
        if (v.muted) v.muted = false;
        if (v.volume < 0.05) {
          v.volume = VOLUMEN_INICIAL;
          setVolumen(VOLUMEN_INICIAL);
        }
      } catch {
        /* iOS */
      }
      void v.play().catch(() => undefined);
      // ── PANTALLA COMPLETA AUTOMÁTICA en celular (primera vez) ──
      if (esMovil && !yaPidioFsRef.current) {
        yaPidioFsRef.current = true;
        fsPendienteRef.current = true;
      }
    } else {
      v.pause();
    }
    programarOcultar();
  };

  const saltar = (delta: number) => {
    const v = videoRef.current;
    if (!v) return;
    v.currentTime = Math.max(0, Math.min(v.currentTime + delta, v.duration || 1e9));
    setToqueDoble({ lado: delta > 0 ? "der" : "izq", id: Date.now() });
    setTimeout(() => setToqueDoble(null), 700);
    programarOcultar();
  };

  /* ── Toque doble (zonas izquierda/derecha) ──────────── */
  const enToque = (e: React.PointerEvent) => {
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const x = e.clientX - rect.left;
    const ahora = Date.now();
    const esDoble =
      ahora - ultimoToqueRef.current.t < 320 &&
      Math.abs(x - ultimoToqueRef.current.x) < rect.width * 0.25;
    ultimoToqueRef.current = { t: ahora, x };
    if (esDoble) {
      saltar(x < rect.width * 0.35 ? -10 : x > rect.width * 0.65 ? 10 : 0);
      return;
    }
    if (menuAbierto) {
      setMenuAbierto(null);
      return;
    }
    if (controlesVisibles) {
      setControlesVisibles(false);
    } else {
      programarOcultar();
    }
  };

  /* ── Barra de progreso (pointer drag) ───────────────── */
  const barraRef = useRef<HTMLDivElement>(null);
  const [arrastrando, setArrastrando] = useState<number | null>(null);

  const posicionDesdeEvento = (clientX: number): number => {
    const barra = barraRef.current;
    const v = videoRef.current;
    if (!barra || !v || !v.duration) return 0;
    const rect = barra.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    return ratio * v.duration;
  };

  const enBarraDown = (e: React.PointerEvent) => {
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {
      /* puntero sintético: el arrastre sigue funcionando */
    }
    setArrastrando(posicionDesdeEvento(e.clientX));
  };
  const enBarraMove = (e: React.PointerEvent) => {
    if (arrastrando === null) return;
    setArrastrando(posicionDesdeEvento(e.clientX));
  };
  const enBarraUp = (e: React.PointerEvent) => {
    if (arrastrando === null) return;
    const destino = posicionDesdeEvento(e.clientX);
    const v = videoRef.current;
    if (v) {
      try {
        v.currentTime = destino;
      } catch {
        /* nada */
      }
    }
    setArrastrando(null);
    programarOcultar();
  };

  /* ── Render helpers ─────────────────────────────────── */
  // "arrancando": fase de arranque (antes del primer frame/play) —
  // es cuando se muestra la máscara CARGANDO REPRODUCTOR DE ANIMAX.
  const arrancando = cargando && actual < 0.5;
  const pctActual = duracion > 0 ? (arrastrando ?? actual) / duracion : 0;
  const pctBuffer = duracion > 0 ? Math.min(1, (actual + bufferSegs) / duracion) : 0;
  const segundosAdelante = Math.round(bufferSegs);
  const estadoBuffer =
    segundosAdelante >= 45
      ? "text-emerald-300"
      : segundosAdelante >= 15
        ? "text-[#FFD400]"
        : "text-red-400";

  const etiquetaNivel = nivel === -1 || !niveles[nivel]?.height ? "AUTO" : `${niveles[nivel].height}p`;

  return (
    <div
      ref={contRef}
      data-reproductor
      className="group relative aspect-video w-full select-none overflow-hidden rounded-3xl bg-black md:rounded-[28px]"
      onPointerMove={(e) => {
        if ((e.target as HTMLElement).closest("[data-control]")) programarOcultar();
      }}
    >
      {/* Capa de vídeo */}
      <video
        ref={videoRef}
        className="h-full w-full bg-black object-contain"
        playsInline
        preload="auto"
        aria-label={`Reproductor ANIMAX: ${titulo}`}
      />

      {/* Zona de gestos */}
      <div className="absolute inset-0" onPointerDown={enToque} aria-hidden />

      {/* Ondas de doble toque */}
      {toqueDoble && (
        <div
          key={toqueDoble.id}
          className={`pointer-events-none absolute top-1/2 -translate-y-1/2 ${toqueDoble.lado === "izq" ? "left-[12%]" : "right-[12%]"} flex h-24 w-24 items-center justify-center rounded-full border-2 border-[#FFD400]/70 bg-[#FFD400]/15 text-2xl font-black text-[#FFD400]`}
        >
          {toqueDoble.lado === "izq" ? "-10" : "+10"}
        </div>
      )}

      {/* ══ ARRANQUE: "CARGANDO REPRODUCTOR DE ANIMAX" ══
          Máscara de marca mientras llega el primer frame (la
          reproducción en curso usa el spinner pequeño de abajo). */}
      {arrancando && !cuentaSiguiente && (
        <div className="pointer-events-none absolute inset-0 z-30 flex flex-col items-center justify-center gap-5 bg-black">
          <div className="relative flex h-24 w-24 items-center justify-center">
            <span className="absolute inset-0 animate-ping rounded-full bg-[#FFD400]/25" />
            <span className="absolute inset-0 animate-pulse rounded-full border-2 border-[#FFD400]/50" />
            <span className="flex h-[4.4rem] w-[4.4rem] items-center justify-center rounded-full bg-gradient-to-br from-[#FFE14D] to-[#FFD400] text-2xl font-black tracking-tighter text-[#141005] shadow-[0_0_45px_-6px_#FFD400AA]">
              AX
            </span>
          </div>
          <div className="flex flex-col items-center gap-1.5">
            <p className="text-[13px] font-black uppercase tracking-[0.28em] text-[#FFD400]">
              Cargando reproductor de Animax
            </p>
            <p className="text-[11px] font-medium text-zinc-500">
              Precargando búfer adelantado · 45–90 s
            </p>
          </div>
          {cargaLenta && (
            <p className="rounded-full bg-[#FFD400]/10 px-4 py-1.5 text-[11px] font-bold text-[#FFD400]">
              La conexión va lenta — la turbulencia está trabajando
            </p>
          )}
        </div>
      )}

      {/* Spinner central de re-buffer (reproducción en curso) */}
      {cargando && !arrancando && !cuentaSiguiente && (
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-3">
          <div className="h-16 w-16 animate-spin rounded-full border-[3px] border-white/15 border-t-[#FFD400]" />
          {cargaLenta && (
            <p className="rounded-full bg-black/60 px-4 py-1.5 text-[11px] font-bold text-zinc-300 backdrop-blur-sm">
              La conexión va lenta — el búfer adelantado está trabajando
            </p>
          )}
        </div>
      )}

      {/* HUD superior: título + precarga */}
      <div
        className={`pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-3 bg-gradient-to-b from-black/85 to-transparent p-4 pb-10 transition-opacity duration-300 ${
          controlesVisibles ? "opacity-100" : "opacity-0"
        }`}
      >
        <div className="min-w-0">
          <p className="truncate text-sm font-black uppercase tracking-wide text-white drop-shadow">
            {titulo}
          </p>
          {subtitulo && (
            <p className="mt-0.5 truncate text-[11px] font-medium text-zinc-400">{subtitulo}</p>
          )}
        </div>
        <div
          className={`pointer-events-auto flex shrink-0 items-center gap-1.5 rounded-full bg-black/60 px-3 py-1.5 backdrop-blur-sm ${estadoBuffer}`}
          title={`Precarga por delante: ${segundosAdelante} s (modo ${modoEfectivo === "turbulencia" ? "turbulencia 90-120 s" : modoEfectivo === "normal" ? "normal 45 s" : "auto"})`}
        >
          {modoEfectivo === "turbulencia" ? <IconoTurbulencia tamano={14} /> : <IconoBateria tamano={14} />}
          <span className="text-[11px] font-bold tabular-nums">
            {segundosAdelante}s
          </span>
        </div>
      </div>

      {/* Botón central play/pausa (enorme, circular, dorado) */}
      <div
        className={`absolute inset-0 flex items-center justify-center transition-opacity duration-300 ${
          controlesVisibles || !reproduciendo ? "opacity-100" : "pointer-events-none opacity-0"
        }`}
      >
        <button
          type="button"
          data-control
          onClick={alternarPlay}
          aria-label={reproduciendo ? "Pausar" : "Reproducir"}
          className="flex h-16 w-16 items-center justify-center rounded-full border border-[#FFEC80]/50 bg-gradient-to-b from-[#FFE14D] to-[#FFD400] text-[#141005] shadow-[0_10px_40px_-10px_#FFD400AA] transition-transform hover:scale-105 active:scale-95 sm:h-20 sm:w-20"
        >
          {reproduciendo ? <IconoPausa tamano={30} /> : <IconoPlay tamano={30} />}
        </button>
      </div>

      {/* Menús flotantes (calidad / velocidad / volumen) */}
      {menuAbierto && (
        <div
          data-control
          className="absolute bottom-24 right-4 z-20 w-52 overflow-hidden rounded-2xl border border-white/10 bg-[#0c0c12]/95 shadow-2xl backdrop-blur-md"
        >
          <p className="px-4 pt-3 pb-1 text-[10px] font-black uppercase tracking-[0.2em] text-zinc-500">
            {menuAbierto === "calidad" ? "Calidad" : menuAbierto === "velocidad" ? "Velocidad" : "Volumen"}
          </p>
          {menuAbierto === "calidad" && (
            <div className="max-h-56 overflow-y-auto pb-2">
              {[{ height: 0 } as Level, ...niveles].map((lv, i) => {
                const idx = i === 0 ? -1 : i - 1;
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => {
                      if (hlsRef.current) hlsRef.current.currentLevel = idx;
                      setNivel(idx);
                      setMenuAbierto(null);
                    }}
                    className={`flex w-full items-center justify-between px-4 py-2 text-left text-sm font-bold transition-colors hover:bg-[#FFD400]/10 ${
                      nivel === idx ? "text-[#FFD400]" : "text-zinc-300"
                    }`}
                  >
                    {idx === -1 ? "Automática" : `${lv.height}p`}
                    {nivel === idx && <span className="h-2 w-2 rounded-full bg-[#FFD400]" />}
                  </button>
                );
              })}
              {niveles.length === 0 && (
                <p className="px-4 py-2 text-xs text-zinc-500">Una sola calidad disponible</p>
              )}
            </div>
          )}
          {menuAbierto === "velocidad" && (
            <div className="pb-2">
              {VELOCIDADES.map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => {
                    const vd = videoRef.current;
                    if (vd) vd.playbackRate = v;
                    setVelocidad(v);
                    setMenuAbierto(null);
                  }}
                  className={`flex w-full items-center justify-between px-4 py-2 text-left text-sm font-bold transition-colors hover:bg-[#FFD400]/10 ${
                    velocidad === v ? "text-[#FFD400]" : "text-zinc-300"
                  }`}
                >
                  {v}x
                  {velocidad === v && <span className="h-2 w-2 rounded-full bg-[#FFD400]" />}
                </button>
              ))}
            </div>
          )}
          {menuAbierto === "volumen" && (
            <BarraVolumen
              volumen={volumen}
              silencio={silencio}
              onSilenciar={() => {
                const vd = videoRef.current;
                if (!vd) return;
                vd.muted = !vd.muted;
                setSilencio(vd.muted);
              }}
              onCambiar={(valor) => {
                const vd = videoRef.current;
                if (!vd) return;
                try {
                  vd.volume = valor;
                  vd.muted = valor === 0;
                  setVolumen(valor);
                  setSilencio(valor === 0);
                } catch {
                  /* iOS: volumen por hardware */
                }
              }}
            />
          )}
        </div>
      )}

      {/* Controles inferiores */}
      <div
        className={`absolute inset-x-0 bottom-0 z-10 bg-gradient-to-t from-black/90 via-black/50 to-transparent px-3 pb-3 pt-12 transition-all duration-300 sm:px-5 sm:pb-4 ${
          controlesVisibles ? "translate-y-0 opacity-100" : "pointer-events-none translate-y-6 opacity-0"
        }`}
      >
        {/* Barra de progreso */}
        <div
          ref={barraRef}
          data-control
          role="slider"
          aria-label="Posición del video"
          aria-valuemin={0}
          aria-valuemax={Math.round(duracion)}
          aria-valuenow={Math.round(arrastrando ?? actual)}
          tabIndex={0}
          className="group-barra relative -mx-1 cursor-pointer py-3"
          onPointerDown={enBarraDown}
          onPointerMove={enBarraMove}
          onPointerUp={enBarraUp}
          onPointerCancel={() => setArrastrando(null)}
        >
          <div className="relative h-1.5 overflow-hidden rounded-full bg-white/15">
            <div
              className="absolute inset-y-0 left-0 rounded-full bg-white/25"
              style={{ width: `${pctBuffer * 100}%` }}
            />
            <div
              className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-[#FFD400] to-[#FFD400]"
              style={{ width: `${pctActual * 100}%` }}
            />
          </div>
          <span
            className="pointer-events-none absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[#141005] bg-[#FFD400] shadow transition-transform group-hover:scale-125"
            style={{ left: `${pctActual * 100}%`, width: 14, height: 14, marginTop: 0 }}
          />
        </div>

        {/* Tiempos */}
        <div className="flex items-center justify-between px-1 text-[11px] font-bold tabular-nums text-zinc-400">
          <span>{fmt(arrastrando ?? actual)}</span>
          <span>{fmt(duracion)}</span>
        </div>

        {/* Fila de botones */}
        <div className="mt-1 flex items-center justify-between gap-1">
          <div className="flex items-center gap-0.5 sm:gap-1.5">
            {onAbrirEpisodios && (
              <BotonControl etiqueta="Episodios" onClick={onAbrirEpisodios}>
                <IconoEpisodios tamano={20} />
              </BotonControl>
            )}
            {onAnterior && (
              <BotonControl etiqueta="Episodio anterior" onClick={onAnterior}>
                <IconoAnterior tamano={20} />
              </BotonControl>
            )}
            <BotonControl etiqueta="Retroceder 10 segundos" onClick={() => saltar(-10)}>
              <IconoSaltarAtras tamano={20} />
            </BotonControl>
            <BotonControl etiqueta="Adelantar 10 segundos" onClick={() => saltar(10)}>
              <IconoSaltarAdelante tamano={20} />
            </BotonControl>
            {onSiguiente && (
              <BotonControl etiqueta="Siguiente episodio" onClick={onSiguiente}>
                <IconoSiguiente tamano={20} />
              </BotonControl>
            )}
          </div>

          <div className="flex items-center gap-0.5 sm:gap-1.5">
            <BotonControl
              etiqueta="Volumen"
              onClick={() => setMenuAbierto(menuAbierto === "volumen" ? null : "volumen")}
            >
              {silencio ? <IconoVolumenOff tamano={20} /> : <IconoVolumen tamano={20} />}
            </BotonControl>
            <BotonControl
              etiqueta={`Velocidad (${velocidad}x)`}
              onClick={() => setMenuAbierto(menuAbierto === "velocidad" ? null : "velocidad")}
            >
              <span className="text-[11px] font-black">{velocidad}x</span>
            </BotonControl>
            {tipo === "m3u8" && niveles.length > 1 && (
              <BotonControl
                etiqueta={`Calidad (${etiquetaNivel})`}
                onClick={() => setMenuAbierto(menuAbierto === "calidad" ? null : "calidad")}
              >
                <IconoCalidad tamano={20} />
              </BotonControl>
            )}
            <BotonControl
              etiqueta="Pantalla pequeña flotante"
              onClick={() => {
                const v = videoRef.current as (HTMLVideoElement & {
                  requestPictureInPicture?: () => Promise<unknown>;
                }) | null;
                v?.requestPictureInPicture?.().catch(() => undefined);
              }}
              className="hidden sm:flex"
            >
              <IconoPiP tamano={20} />
            </BotonControl>
            <BotonControl etiqueta="Pantalla completa" onClick={alternarPantallaCompleta}>
              {pantallaCompleta ? <IconoPantallaSalir tamano={20} /> : <IconoPantallaCompleta tamano={20} />}
            </BotonControl>
          </div>
        </div>
      </div>

      {/* Oferta de reanudación */}
      {reanudarOfercioVisible(posicionInicial, reanudarOfrecido, duracion) && (
        <div className="absolute bottom-24 left-1/2 z-20 flex -translate-x-1/2 items-center gap-3 rounded-full border border-[#FFD400]/40 bg-[#0c0c12]/95 py-2 pl-5 pr-2 shadow-2xl backdrop-blur-md">
          <IconoChevronIzq tamano={16} className="text-[#FFD400]" />
          <span className="text-xs font-bold text-zinc-200">
            ¿Seguir en {fmt(posicionInicial ?? 0)}?
          </span>
          <button
            type="button"
            data-control
            onClick={() => {
              const v = videoRef.current;
              if (v && posicionInicial) {
                try {
                  v.currentTime = posicionInicial;
                } catch {
                  /* nada */
                }
              }
              setReanudarOfrecido(false);
            }}
            className="rounded-full bg-gradient-to-b from-[#FFE14D] to-[#FFD400] px-4 py-1.5 text-[11px] font-black uppercase tracking-wider text-[#141005]"
          >
            Seguir
          </button>
          <button
            type="button"
            data-control
            aria-label="No reanudar"
            onClick={() => setReanudarOfrecido(false)}
            className="pr-2 text-xs font-bold text-zinc-500 hover:text-zinc-300"
          >
            Desde cero
          </button>
        </div>
      )}

      {/* Cuenta atrás del siguiente episodio */}
      {cuentaSiguiente !== null && (
        <div className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-5 bg-black/85 backdrop-blur-sm">
          <p className="text-sm font-black uppercase tracking-[0.2em] text-[#FFD400]">
            Siguiente episodio
          </p>
          <div className="relative h-24 w-24">
            <svg viewBox="0 0 36 36" className="h-full w-full -rotate-90">
              <circle cx="18" cy="18" r="15.9155" fill="none" stroke="#ffffff20" strokeWidth="2.6" />
              <circle
                cx="18"
                cy="18"
                r="15.9155"
                fill="none"
                stroke="#FFD400"
                strokeWidth="2.6"
                strokeLinecap="round"
                strokeDasharray={`${(cuentaSiguiente / 10) * 100} 100`}
              />
            </svg>
            <span className="absolute inset-0 flex items-center justify-center text-3xl font-black text-white">
              {cuentaSiguiente}
            </span>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              data-control
              onClick={() => {
                setCuentaSiguiente(null);
                onSiguiente?.();
              }}
              className="rounded-full bg-gradient-to-b from-[#FFE14D] to-[#FFD400] px-8 py-3 text-sm font-black uppercase tracking-wider text-[#141005]"
            >
              Ver ahora
            </button>
            <button
              type="button"
              data-control
              onClick={() => setCuentaSiguiente(null)}
              className="rounded-full border border-white/20 px-6 py-3 text-sm font-bold text-zinc-300 hover:border-white/40"
            >
              Cancelar
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function reanudarOfercioVisible(
  posicionInicial: number | undefined,
  ofrecido: boolean,
  duracion: number
): boolean {
  if (!ofrecido || !posicionInicial) return false;
  if (duracion && posicionInicial >= duracion - 15) return false;
  return posicionInicial > 8;
}

function BotonControl({
  children,
  etiqueta,
  onClick,
  className = "",
}: {
  children: ReactNode;
  etiqueta: string;
  onClick: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      data-control
      aria-label={etiqueta}
      title={etiqueta}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
        // al tocar cualquier control los controles se quedan visibles
        // un rato más (en móvil el hover no existe)
        const cont = (e.currentTarget as HTMLElement).closest("[data-reproductor]");
        cont?.dispatchEvent(new CustomEvent("animax:pulso", { bubbles: true }));
      }}
      className={`flex h-10 w-10 items-center justify-center rounded-full text-zinc-200 transition-all hover:bg-[#FFD400]/15 hover:text-[#FFD400] active:scale-90 ${className}`}
    >
      {children}
    </button>
  );
}

/* ══ BARRA DE VOLUMEN PROPIA ════════════════════════════
 * El <input type=range> nativo tenía dos bugs en móvil: con
 * appearance-none el thumb quedaba INVISIBLE (no se veía dónde
 * estaba el volumen ni se podía agarrar) y arrastrarlo no movía
 * nada en algunos navegadores. Esta barra de puntero es 100%
 * propia: thumb dorado grande, arrastre con pointer capture y
 * porcentaje siempre visible. */
function BarraVolumen({
  volumen,
  silencio,
  onCambiar,
  onSilenciar,
}: {
  volumen: number;
  silencio: boolean;
  onCambiar: (valor: number) => void;
  onSilenciar: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const pct = silencio ? 0 : Math.round(Math.max(0, Math.min(1, volumen)) * 100);

  const valorDesde = (clientX: number): number => {
    const el = ref.current;
    if (!el) return 0;
    const r = el.getBoundingClientRect();
    return Math.max(0, Math.min(1, (clientX - r.left) / r.width));
  };

  const enDown = (e: React.PointerEvent) => {
    e.stopPropagation();
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {
      /* puntero sintético o ya liberado: el ajuste sigue igual */
    }
    onCambiar(valorDesde(e.clientX));
  };
  const enMove = (e: React.PointerEvent) => {
    if (!(e.currentTarget as HTMLElement).hasPointerCapture(e.pointerId)) return;
    e.stopPropagation();
    onCambiar(valorDesde(e.clientX));
  };
  const enUp = (e: React.PointerEvent) => {
    e.stopPropagation();
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {
      /* ya soltado */
    }
  };

  return (
    <div className="flex items-center gap-3 px-4 pb-4 pt-1">
      <button
        type="button"
        data-control
        aria-label={silencio ? "Activar sonido" : "Silenciar"}
        onClick={(e) => {
          e.stopPropagation();
          onSilenciar();
        }}
        className="flex h-9 w-9 items-center justify-center rounded-full text-zinc-300 transition-colors hover:bg-[#FFD400]/15 hover:text-[#FFD400]"
      >
        {silencio ? <IconoVolumenOff tamano={18} /> : <IconoVolumen tamano={18} />}
      </button>
      <div
        ref={ref}
        data-control
        role="slider"
        aria-label="Volumen"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        tabIndex={0}
        onPointerDown={enDown}
        onPointerMove={enMove}
        onPointerUp={enUp}
        onPointerCancel={enUp}
        className="group-vol relative h-7 flex-1 cursor-pointer touch-none"
      >
        <div className="relative top-[7px] h-1.5 rounded-full bg-white/20">
          <div
            className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-[#FFD400] to-[#FFD400]"
            style={{ width: `${pct}%` }}
          />
          <span
            className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[#141005] bg-[#FFD400] shadow transition-transform group-hover-vol:scale-125"
            style={{ left: `${pct}%`, width: 15, height: 15 }}
          />
        </div>
      </div>
      <span className="w-10 text-right text-[11px] font-black tabular-nums text-zinc-400">
        {pct}%
      </span>
    </div>
  );
}
