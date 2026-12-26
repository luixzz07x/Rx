"use client";

/* ============================================================
 * ANIMAX CLÁSICO v11 · VISTA REPRODUCTOR (desde cero)
 * ------------------------------------------------------------
 * REGLA DE ORO (pedido literal de Sofia):
 *   TODO lo de los servidores está OCULTO. Lo único visible:
 *   «ANIMAX-MEGA [LATINO] + el título del capítulo» y lo mismo
 *   para SUB. Cero nombres de servidores, cero contadores de
 *   conexiones, cero jerarquías. El usuario solo elige el
 *   idioma del mega y el video sale.
 *
 *  · Conmutador LATINO ↔ SUB instantáneo (conserva el minuto
 *    exacto donde iba el video).
 *  · Los 2 megas funcionan al 100% en el mismo anime+capítulo:
 *    si un idioma no resolvió todavía, se sirve el stream del
 *    otro mega EN PRÉSTAMO mientras la caza sigue en fondo.
 *  · Failover invisible: si una fuente muere, el mega cambia
 *    de rama solo, sin mostrar nada al usuario.
 *  · Hoja de DESCARGAS DIRECTAS con todos los links reales.
 * ============================================================ */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  fetchDescargasEnlaces,
  navegar,
  precalentarCarrera,
  precalentarServidores,
  reportarServidor,
  urlStreamDe,
  useAnime,
  useCarrera,
  useServidores,
  type DetalleAnime,
  type EnlaceDescarga,
  type HojaAnimax,
  type ServidorVideo,
} from "./api";
import {
  episodioVisto,
  guardarIdiomaAnime,
  guardarProgreso,
  leerIdiomaAnime,
  marcarVisto,
  useUsuario,
} from "./usuario";
import { AnimaxReproductor } from "./AnimaxReproductor";
import { HojaMega } from "./HojaMega";
import {
  BotonAng,
  BotonCorte,
  EstadoVacio,
  EtiquetaTecnica,
  HojaInferior,
  Sello,
  Seccion,
} from "./nucleo";
import { DEGRADADO_SENAL, FRANJAS_PELIGRO, corte } from "./estilo";
import {
  IconoCompartir,
  IconoDescargar,
  IconoEpisodios,
  IconoFlechaAtras,
  IconoIdioma,
  IconoMas,
  IconoRefrescar,
  IconoServidor,
} from "./iconos";

const claveDe = (s: ServidorVideo) => `${s.fuente}|${s.servidor}`;

type IdiomaMega = "latino" | "sub";

/**
 * v13 · RE-RESOLUCIÓN REAL en el failover: los links firmados de los
 * CDNs (mp4upload, mixdrop…) caducan en ~1 h mientras el caché de
 * servidores vive 6 h — el refetch normal devolvía los mismos links
 * MUERTOS. Esto pide ?refrescar=1 al backend (invalida + re-resuelve
 * con links frescos) y luego refresca las queries del reproductor.
 */
async function reresolverFresco(slug: string, ep: number, alTerminar: () => void): Promise<void> {
  try {
    await fetch(
      `/api/v1/servidores/${encodeURIComponent(slug)}/${ep}?refrescar=1`,
      { cache: "no-store" }
    );
  } catch {
    /* el refetch normal igual intenta */
  }
  alTerminar();
}

export function VistaReproductor({ slug, ep }: { slug: string; ep: number }) {
  const anime = useAnime(slug);
  const servidores = useServidores(slug, ep);
  const usuario = useUsuario();

  // ── El idioma del MEGA elegido (recuerda por anime) ──
  const [idiomaMega, setIdiomaMega] = useState<IdiomaMega>(
    () => leerIdiomaAnime(slug) ?? "latino"
  );
  const carrera = useCarrera(slug, ep, idiomaMega);

  const [seleccion, setSeleccion] = useState<{ clave: string; idx: number } | null>(null);
  const [hojaEpisodios, setHojaEpisodios] = useState(false);
  const [hojaDescargas, setHojaDescargas] = useState(false);
  /* v18 · EXPLORADOR DE JERARQUÍA: la hoja MEGA (88.000) montada
   * desde el reproductor — y el servidor hoja que el usuario elija
   * a mano (hojaExterna) entra directo a la reproducción. Lleva su
   * episodio: una hoja de otro capítulo NUNCA puede colarse (los
   * links firmados caducan y la clave fuente|servidor se repite
   * entre episodios). */
  const [hojaMega, setHojaMega] = useState(false);
  const [hojaExterna, setHojaExterna] = useState<{ ep: number; servidor: ServidorVideo } | null>(null);
  const [falloTotal, setFalloTotal] = useState(false);
  const [intento, setIntento] = useState(0);
  /** minuto exacto para conservar al cambiar de idioma */
  const [minutoActual, setMinutoActual] = useState<number | null>(null);
  /** re-búsquedas agotadas antes de declarar fallo total */
  const [rebusquedas, setRebusquedas] = useState(0);
  /** v14 · BUSCADOR TOTAL DE INTERNET: cuando ninguna fuente conocida
   * tiene el episodio, el reproductor NO se rinde — lanza sondas de
   * internet en vivo (el backend barre ~200 dominios con todos los
   * slugs posibles) y muestra el progreso. NUNCA más un mensaje
   * muerto de «servidor no disponible».
   * v15 · CAZA FORZADA: también se dispara cuando TODAS las rutas
   * conocidas FALLARON en reproducción (no solo lista vacía):
   * jerarquía completa local → re-búsqueda → INTERNET → fin. */
  type FaseCaza = "inactiva" | "ronda1" | "ronda2" | "agotada";
  const [faseCaza, setFaseCaza] = useState<FaseCaza>("inactiva");
  const [segundosCaza, setSegundosCaza] = useState(0);
  const [cazaForzada, setCazaForzada] = useState(false);
  const cazandoInternetRef = useRef(false);
  /** espejo-ref de «caza activa» para usar dentro de callbacks/timeouts
   *  sin re-crearlos (el valor derivado vive más abajo en el flujo) */
  const cazaActivaRef = useRef(false);
  useEffect(() => {
    cazaActivaRef.current = faseCaza === "ronda1" || faseCaza === "ronda2";
  }, [faseCaza]);

  const fallidosRef = useRef<Set<string>>(new Set());
  const listaRef = useRef<ServidorVideo[]>([]);
  const listaMegaRef = useRef<ServidorVideo[]>([]);
  const epRef = useRef(ep);
  const slugRef = useRef(slug);
  const idiomaRef = useRef<IdiomaMega>(idiomaMega);
  /** v16 · CORTE DURÍSIMO anti-bucle: TODO el ciclo de failover
   * (rotar → rescatar → re-buscar → cazar) tiene un presupuesto
   * TOTAL de ciclos por episodio+idioma. Agotado: panel honesto
   * con reintento manual (que resetea el contador). Ni el bug
   * más exótico puede volver a colgar al usuario en un bucle. */
  const ciclosRef = useRef(0);
  const MAX_CICLOS = 40;
  /** v16 · RESCATES: rutas nivel ≤ 2 con streamUrl SIN validar que
   * se prueban a lo bruto cuando lo verificado se agotó — la
   * «jerarquía de 60.000 servidores» prometida: el datacenter no
   * pudo validar ≠ el usuario no puede reproducir. */
  const rescatesRef = useRef(0);
  const MAX_RESCATES = 8;
  /** espejo-ref de faseCaza para los callbacks (sin re-crearlos) */
  const faseCazaRef = useRef<FaseCaza>("inactiva");
  useEffect(() => {
    faseCazaRef.current = faseCaza;
  }, [faseCaza]);
  /** v13 · CIRCUIT-BREAKER DURO anti-bucle-infinito:
   * · MAX_ROTACIONES fuentes intentadas por episodio (cada fuente
   *   cuenta UNA sola vez: errores repetidos de la misma fuente se
   *   IGNORAN — antes el watchdog rearmado disparaba onError cada
   *   12 s y consumía el presupuesto entero con UNA sola fuente).
   * · Tras agotar: panel manual con TODAS las rutas visibles.
   * · Si el episodio no existe en ninguna fuente (todas 404), no
   *   hay nada que rotar: se dice claramente y SE PARA. */
  const rotacionesRef = useRef(0);
  const MAX_ROTACIONES = 3;
  /** clave de la fuente que acaba de fallar (para dedup) */
  const ultimoFalloRef = useRef<string | null>(null);
  /** true mientras la re-búsqueda de fuentes está en vuelo */
  const [rebuscando, setRebuscando] = useState(false);

  useEffect(() => {
    idiomaRef.current = idiomaMega;
  }, [idiomaMega]);

  // ── TURBO: el backend resuelve ep±1 mientras se ve este ──
  useEffect(() => {
    if (ep > 1) {
      precalentarCarrera(slug, [ep - 1]);
      precalentarServidores(slug, ep - 1);
    }
    precalentarCarrera(slug, [ep + 1]);
    precalentarServidores(slug, ep + 1);
  }, [slug, ep]);

  // ── FUSIÓN: ganador de la carrera + lista clásica (interno,
  //    JAMÁS se muestra al usuario) ──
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

  // ── POOL DEL MEGA ELEGIDO (con PRÉSTAMO del otro idioma) ──
  // El mega del idioma elegido no tiene fuentes todavía → sirve
  // el stream del OTRO mega mientras la caza del doblaje sigue.
  const delMega = useMemo(
    () => listaServidores.filter((s) => s.idioma === "latino"),
    [listaServidores]
  );
  const delOtro = useMemo(
    () => listaServidores.filter((s) => s.idioma !== "latino"),
    [listaServidores]
  );
  const listaMegaBase = idiomaMega === "latino" ? delMega : delOtro;
  const enPrestamo = listaMegaBase.length === 0 && listaServidores.length > 0;
  const listaMega = useMemo(() => {
    const fuente = enPrestamo ? (idiomaMega === "latino" ? delOtro : delMega) : listaMegaBase;
    // v12 · VERIFICADOS PRIMERO: un servidor nivel 1 (verificado contra
    // el CDN al resolver) y con confianza ≥ 40 SIEMPRE va antes que un
    // nivel 2 sin verificar (los 403 del CDN ya no son la primera opción
    // de reproducción — causa del ciclo infinito de «reconectando»).
    const jugable = (s: ServidorVideo): number => {
      const nivel = s.nivelConfianza ?? 3;
      if (nivel >= 4) return 9; // placeholder/muerto: jamás auto-play
      if (nivel === 1 && (s.confianza ?? 55) >= 40) return 0; // verificado vivo
      if (nivel === 1) return 1;
      if (s.streamUrl) return 2; // extraído sin verificar
      if (s.tipo === "external") return 4;
      return 3; // embed puro
    };
    return [...fuerte(fuente)].sort((a, b) => jugable(a) - jugable(b));
  }, [enPrestamo, idiomaMega, delMega, delOtro, listaMegaBase]);

  useEffect(() => {
    listaMegaRef.current = listaMega;
  }, [listaMega]);

  // ── SELECCIÓN AUTOMÁTICA: el primer servidor jugable del mega ──
  // v13 · NUNCA se auto-selecciona una fuente que ya falló (antes el
  // fallback `?? listaMega[0]` reproducía en bucle la misma fuente
  // muerta) y se espera a que la re-búsqueda aterrice antes de elegir.
  useEffect(() => {
    if (listaMega.length === 0 || seleccion !== null || rebuscando) return;
    const t = setTimeout(() => {
      // tras una re-búsqueda no se repite un servidor que ya falló
      const jugables = listaMega.filter(
        (s) =>
          s.tipo !== "external" &&
          /^https?:\/\//i.test(s.url || "") &&
          !fallidosRef.current.has(claveDe(s))
      );
      // v13 · sin vivos → NO se elige nada: el panel de fallo total
      // (o la hoja manual) toma el control. Fin del ciclo infinito.
      // v15 · con la caza forzada activa se espera a que terminen sus
      // rondas ANTES de declarar el fallo total (jerarquía completa).
      const primero = jugables[0];
      if (primero) {
        setSeleccion({ clave: claveDe(primero), idx: 0 });
      } else if (
        fallidosRef.current.size > 0 &&
        !cazaForzada &&
        !cazaActivaRef.current &&
        faseCazaRef.current === "agotada"
      ) {
        // v16 · solo tras agotar TAMBIÉN la caza de Internet
        setFalloTotal(true);
      } else if (
        fallidosRef.current.size > 0 &&
        !cazaForzada &&
        !cazaActivaRef.current &&
        faseCazaRef.current !== "agotada"
      ) {
        /* v17 · CALLEJÓN CERRADO: todas las rutas del mega fallaron
         * pero la lista NO está vacía (servidores muertos en cache)
         * → la caza en Internet NUNCA arrancaba y el reproductor
         * quedaba en blanco para siempre. Se FUERZA la caza: o
         * encuentra rutas nuevas o llega al panel honesto. */
        setCazaForzada(true);
      }
    }, 0);
    return () => clearTimeout(t);
  }, [listaMega, seleccion, rebuscando]);

  // ── RESET al cambiar de idioma/slug/ep (conserva el minuto) ──
  useEffect(() => {
    const t = setTimeout(() => {
      setSeleccion(null);
      setFalloTotal(false);
      setRebusquedas(0);
      setRebuscando(false);
      setFaseCaza("inactiva");
      setCazaForzada(false);
      cazandoInternetRef.current = false;
      fallidosRef.current = new Set();
      rotacionesRef.current = 0;
      ciclosRef.current = 0;
      rescatesRef.current = 0;
      ultimoFalloRef.current = null;
      setIntento((i) => i + 1);
    }, 0);
    return () => clearTimeout(t);
  }, [idiomaMega, slug, ep]);

  // ── RESCATE de la carrera: ganador reproducible del idioma ──
  // v15 · NUNCA rescata un ganador que ya falló (el bug del bucle
  // eterno: ganador fallaba → rotaba → el rescate lo re-elegía →
  // fallaba → el dedup de enError lo ignoraba → «RECUPERANDO
  // SEÑAL» para siempre sobre la misma fuente muerta).
  useEffect(() => {
    const t = setTimeout(() => {
      const c = carrera.data;
      const actual = seleccion ? listaServidores.find((s) => claveDe(s) === seleccion.clave) : null;
      if (
        c?.ok &&
        c.ganador &&
        actual &&
        actual.tipo === "external" &&
        c.ganador.tipo !== "external" &&
        (c.ganador.idioma === idiomaMega || enPrestamo) &&
        !fallidosRef.current.has(claveDe(c.ganador))
      ) {
        setSeleccion({ clave: claveDe(c.ganador), idx: 0 });
        setIntento((i) => i + 1);
      }
    }, 0);
    return () => clearTimeout(t);
  }, [carrera.data, seleccion, listaServidores, idiomaMega, enPrestamo]);

  // ── SONDA de tipo para embeds (m3u8/mp4/mpd real) ──
  const [sonda, setSonda] = useState<{ clave: string; tipo: "m3u8" | "mp4" | "mpd" } | null>(null);
  const claveActual = seleccion ? seleccion.clave : "";
  const tipoDetectado = sonda && sonda.clave === claveActual ? sonda.tipo : null;

  const servidor = useMemo(() => {
    if (!seleccion) return undefined;
    const hojaOk =
      hojaExterna && hojaExterna.ep === ep && claveDe(hojaExterna.servidor) === seleccion.clave
        ? hojaExterna.servidor
        : null;
    return (
      hojaOk ??
      listaMega.find((s) => claveDe(s) === seleccion.clave) ??
      listaServidores.find((s) => claveDe(s) === seleccion.clave) ??
      listaMega[0]
    );
  }, [seleccion, listaMega, listaServidores, hojaExterna, ep]);

  useEffect(() => {
    if (!servidor) return;
    if (servidor.tipo === "m3u8" || servidor.tipo === "mp4" || servidor.tipo === "mpd" || servidor.tipo === "external") return;
    const urlSonda = urlStreamDe(servidor);
    const claveSonda = claveDe(servidor);
    let cancelado = false;
    (async () => {
      try {
        // v17 · SONDA CON TOPE: fetch sin timeout podía colgarse para
        // siempre (spinner eterno) — 8 s y fuera, el watchdog del
        // reproductor hace el failover.
        const r = await fetch(urlSonda, {
          headers: { Range: "bytes=0-511" },
          signal: AbortSignal.timeout(8000),
        });
        if (cancelado) return;
        // ══ SONDA CON ESTADO: 4xx/5xx = CDN muerto. Se marca como mp4
        // para desmontar la sonda; el watchdog del reproductor hará el
        // failover al detectar el readyState 0 (nunca colgar). ══
        if (!r.ok && r.status >= 400) {
          setSonda({ clave: claveSonda, tipo: "mp4" });
          return;
        }
        const ct = r.headers.get("content-type") || "";
        if (/mpegurl/i.test(ct)) return setSonda({ clave: claveSonda, tipo: "m3u8" });
        if (/dash\+xml/i.test(ct)) return setSonda({ clave: claveSonda, tipo: "mpd" });
        const texto = await r.text();
        if (cancelado) return;
        if (texto.trimStart().startsWith("#EXTM3U")) return setSonda({ clave: claveSonda, tipo: "m3u8" });
        if (/^\s*<\?xml/.test(texto) && /<MPD/i.test(texto)) return setSonda({ clave: claveSonda, tipo: "mpd" });
        setSonda({ clave: claveSonda, tipo: "mp4" });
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
    (servidor.tipo === "external" || !/^https?:\/\//i.test(servidor.url || ""));
  const esperandoSonda =
    !!servidor &&
    servidor.tipo !== "m3u8" &&
    servidor.tipo !== "mp4" &&
    servidor.tipo !== "mpd" &&
    servidor.tipo !== "external" &&
    tipoDetectado === null;

  const urlVideo = servidor ? urlStreamDe(servidor) : "";
  const tipoVideo: "m3u8" | "mp4" | "mpd" =
    servidor?.tipo === "mpd" || tipoDetectado === "mpd" || urlVideo.includes(".mpd")
      ? "mpd"
      : servidor?.tipo === "m3u8" || tipoDetectado === "m3u8" || urlVideo.includes(".m3u8")
        ? "m3u8"
        : "mp4";

  const detalle = anime.data;
  const eps = detalle?.episodios ?? [];
  const numeros = useMemo(() => eps.map((e) => e.numero).sort((a, b) => a - b), [eps]);
  const haySiguiente = numeros.includes(ep + 1);
  const hayAnterior = ep > 1 && numeros.includes(ep - 1);

  // ── Progreso del usuario ──
  const enProgreso = useCallback(
    (posicion: number, duracion: number) => {
      setMinutoActual(posicion); // para el cambio de idioma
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
    if (servidor) reportarServidor(claveDe(servidor), true);
  }, [servidor]);

  // ── FAILOVER CON JERARQUÍA COMPLETA (v16) ──────────────────
  // REGLA DE SOFIA: «nunca tiene que mostrar servidor no disponible
  // porque tenemos una jerarquía de más de 60.000 servidores». La
  // cadena de failover ahora es INAGOTABLE mientras haya rutas sin
  // probar, y con CORTE DURÍSIMO al final (nada de bucles):
  //   1. Rotar a la siguiente fuente viva del mega (dedup por
  //      fallidosRef: cada fuente cuenta UNA vez).
  //   2. RESCATE: rutas nivel ≤ 2 con streamUrl sin validar — el
  //      datacenter bloqueado por Cloudflare puede validar menos
  //      que el navegador del usuario: se prueban a lo bruto (≤ 8).
  //   3. Al llegar a MAX_ROTACIONES, re-búsqueda EN PARALELO.
  //   4. Sin rutas: CAZA EN TODO INTERNET (2 rondas, ~200 domi-
  //      nios, todos los slugs derivados — el Buscador Total).
  //   5. SOLO tras agotar Internet: panel honesto (y con botón de
  //      reintentar la caza completa que RESET todo el ciclo).
  //   ⛔ MAX_CICLOS corta CUALQUIER combinación patológica de lo
  //   anterior: 40 ciclos y panel honesto. El «Recuperando señal
  //   eterno» es imposible por construcción.
  const enError = useCallback(
    (motivo: string) => {
      const clave = servidor ? claveDe(servidor) : "";
      const yaFallido = clave ? fallidosRef.current.has(clave) : false;
      if (!yaFallido) {
        ultimoFalloRef.current = clave;
        if (clave) {
          reportarServidor(clave, false);
          fallidosRef.current.add(clave);
        }
        rotacionesRef.current += 1;
        ciclosRef.current += 1;
      }
      // ⛔ corte durísimo: el bucle termina SIEMPRE
      if (ciclosRef.current > MAX_CICLOS) {
        setFalloTotal(true);
        return;
      }
      const fallados = fallidosRef.current;
      const vivos = listaMegaRef.current.filter(
        (s) => !fallados.has(claveDe(s)) && s.tipo !== "external" && /^https?:\/\//i.test(s.url || "")
      );
      const vivosOtros = listaRef.current.filter(
        (s) =>
          !fallados.has(claveDe(s)) &&
          s.tipo !== "external" &&
          /^https?:\/\//i.test(s.url || "") &&
          !vivos.some((v) => claveDe(v) === claveDe(s))
      );
      const siguiente = vivos[0] ?? vivosOtros[0];
      if (siguiente) {
        toast("Cambiando de fuente…", {
          description: `La jerarquía del mega sigue: ${vivos.length + vivosOtros.length} rutas más disponibles.`,
        });
        setSeleccion({ clave: claveDe(siguiente), idx: 0 });
        setIntento((i) => i + 1);
        // re-búsqueda preventiva EN PARALELO al agotar el presupuesto
        if (rotacionesRef.current >= MAX_ROTACIONES && rebusquedas < 1 && !rebuscando) {
          setRebusquedas((r) => r + 1);
          setRebuscando(true);
          reresolverFresco(slug, ep, () => {
            void servidores.refetch();
            void carrera.refetch().finally(() => setRebuscando(false));
          });
          setTimeout(() => setRebuscando(false), 15_000);
        }
        return;
      }
      // ══ 2) RESCATE BRUTO: rutas sin validar del pool completo ══
      if (rescatesRef.current < MAX_RESCATES) {
        const rescates = listaRef.current.filter(
          (s) =>
            !fallados.has(claveDe(s)) &&
            (s.nivelConfianza ?? 3) <= 2 &&
            !!s.streamUrl &&
            /^https?:\/\//i.test(s.streamUrl)
        );
        if (rescates.length > 0) {
          rescatesRef.current += 1;
          toast("Probando otra ruta de la jerarquía…", {
            description: "Ruta sin validar por el servidor — tu navegador la prueba directamente.",
          });
          setSeleccion({ clave: claveDe(rescates[0]), idx: 0 });
          setIntento((i) => i + 1);
          return;
        }
      }
      if (rebusquedas < 1 && !rebuscando) {
        // ══ 3) RE-BÚSQUEDA (1 sola vez): la caza de fondo puede haber
        // encontrado fuentes nuevas. `rebuscando` bloquea la
        // auto-selección hasta que la refetch aterrice. ══
        setRebusquedas((r) => r + 1);
        setRebuscando(true);
        toast("El mega está rebuscando fuentes…", {
          description: `${motivo}. Re-sondeando las fuentes en vivo.`,
        });
        setSeleccion(null);
        reresolverFresco(slug, ep, () => {
          void servidores.refetch();
          void carrera.refetch().finally(() => setRebuscando(false));
        });
        setTimeout(() => setRebuscando(false), 15_000);
      } else if (!cazaActivaRef.current && faseCazaRef.current !== "agotada") {
        // ══ 4) ÚLTIMA JERARQUÍA: CAZA EN TODO INTERNET antes de
        // rendirse — el Buscador Total sondea ~200 dominios con todos
        // los slugs/temporadas derivados del título. ══
        toast("Buscando el capítulo en todo Internet…", {
          description: "Ninguna ruta conocida respondió. Sondeando cada rincón de la red.",
        });
        setSeleccion(null);
        setFalloTotal(false);
        setFaseCaza("inactiva");
        cazandoInternetRef.current = false;
        setCazaForzada(true);
      } else {
        setFalloTotal(true);
      }
    },
    [servidor, servidores, carrera, rebusquedas, rebuscando, slug, ep]
  );

  // ── CAMBIO DE IDIOMA: conmutador LATINO ↔ SUB ──
  const cambiarMega = useCallback(
    (idioma: IdiomaMega) => {
      if (idioma === idiomaMega) return;
      guardarIdiomaAnime(slug, idioma);
      setMinutoActual((m) => m ?? 0);
      setIdiomaMega(idioma);
    },
    [idiomaMega, slug]
  );

  // ── HOJA DE DESCARGAS (links directos reales) ──
  const descargas = useQuery({
    queryKey: ["animax", "descargas", slug, ep],
    queryFn: () => fetchDescargasEnlaces(slug, ep),
    enabled: hojaDescargas,
    staleTime: 10 * 60_000,
    retry: 1,
  });

  const nombreMega = idiomaMega === "latino" ? "ANIMAX-MEGA [LATINO]" : "ANIMAX-MEGA [SUB]";

  /** v14 · VACÍO = el backend no tiene NADA para este episodio (ni del
   *  idioma elegido ni del otro, sin cargas en vuelo). Dispara la caza
   *  de Internet en vivo (2 rondas automáticas) y solo tras agotarlas
   *  muestra el mensaje honesto. (Declarado ANTES de los early-returns
   *  porque el useEffect de la caza lo necesita — reglas de hooks.)
   *  v15 · cazaForzada: TODAS las rutas conocidas fallaron en
   *  reproducción → la caza se dispara igual (jerarquía completa). */
  const vacio =
    listaServidores.length === 0 &&
    !servidores.isLoading &&
    !servidores.isFetching &&
    !carrera.isLoading &&
    !carrera.isFetching &&
    !rebuscando;
  const cazaActiva = faseCaza === "ronda1" || faseCaza === "ronda2";
  const sinFuentes = vacio && !cazaActiva && faseCaza === "inactiva";

  // ── v15 · la caza encontró rutas jugables nuevas → se apaga sola ──
  // (diferido un tick: nada de setState síncrono dentro del efecto)
  useEffect(() => {
    if (!cazaForzada) return;
    if (faseCaza === "agotada") return;
    const jugables = listaServidores.filter(
      (s) =>
        s.tipo !== "external" &&
        /^https?:\/\//i.test(s.url || "") &&
        !fallidosRef.current.has(claveDe(s))
    );
    if (jugables.length > 0 && !rebuscando && !cazaActivaRef.current) {
      const t = setTimeout(() => {
        setCazaForzada(false);
        setFaseCaza("inactiva");
      }, 0);
      return () => clearTimeout(t);
    }
  }, [listaServidores, cazaForzada, faseCaza, rebuscando]);

  // ── v14 · DISPARO AUTOMÁTICO DEL BUSCADOR TOTAL (2 rondas) ──
  // vacio (o cazaForzada por failover total) → ronda 1 → (3 s) →
  // ronda 2 → agotada. Si alguna encuentra servidores, la selección
  // automática los coge sola y los paneles desaparecen. El backend
  // barre ~200 dominios con todos los slugs/temporadas del título.
  useEffect(() => {
    if ((!vacio && !cazaForzada) || cazandoInternetRef.current) return;
    if (faseCaza === "inactiva" || faseCaza === "ronda1") {
      const siguiente: FaseCaza = faseCaza === "inactiva" ? "ronda1" : "ronda2";
      const espera = faseCaza === "inactiva" ? 0 : 3000;
      const lanzar = (): void => {
        cazandoInternetRef.current = true;
        setFaseCaza(siguiente);
        setSegundosCaza(0);
        const t0 = Date.now();
        const reloj = setInterval(
          () => setSegundosCaza(Math.floor((Date.now() - t0) / 1000)),
          500
        );
        reresolverFresco(slug, ep, () => {
          void servidores.refetch().finally(() => {
            clearInterval(reloj);
            cazandoInternetRef.current = false;
          });
        });
        // cinturón de seguridad: la ronda jamás cuelga el estado
        setTimeout(() => {
          clearInterval(reloj);
          cazandoInternetRef.current = false;
        }, 45_000);
      };
      if (espera > 0) {
        const t = setTimeout(lanzar, espera);
        return () => clearTimeout(t);
      }
      lanzar();
    } else if (faseCaza === "ronda2") {
      // las 2 rondas agotadas sin nada: mensaje honesto
      const t = setTimeout(() => {
        setFaseCaza("agotada");
        setCazaForzada(false);
        if (fallidosRef.current.size > 0) setFalloTotal(true);
      }, 1200);
      return () => clearTimeout(t);
    }
  }, [vacio, cazaForzada, faseCaza, slug, ep]);

  // ── Vista ──
  /* v16 · TEMPORADAS (hooks ANTES de los early-returns): calcula
   * a qué temporada pertenece cada episodio global usando las refs
   * del índice (Rent a Girlfriend: S1-5 = 12×5 = 60 eps). Sofia:
   * «Rent a Girlfriend temporada 1,2,3,4,5 tienen doblaje» → cada
   * capítulo se muestra con SU temporada y episodio relativo. */
  const rangosTemporada = useMemo(() => {
    const temps = (detalle?.temporadas ?? []).filter((t) => t.esTemporada);
    if (temps.length < 2) return null;
    const rangos: { t: number; inicio: number; fin: number }[] = [];
    let inicio = 1;
    temps.forEach((tmp, i) => {
      let total = tmp.totalEpisodios ?? 0;
      if (total <= 0 && i === temps.length - 1) {
        total = Math.max(0, (detalle?.totalEpisodios ?? 0) - inicio + 1);
      }
      if (total > 0) {
        rangos.push({ t: i + 1, inicio, fin: inicio + total - 1 });
        inicio += total;
      }
    });
    return rangos.length >= 2 ? rangos : null;
  }, [detalle]);
  const temporadaDeEp = useCallback(
    (n: number): { t: number; inicio: number; fin: number } | null =>
      rangosTemporada?.find((r) => n >= r.inicio && n <= r.fin) ?? null,
    [rangosTemporada]
  );
  if (anime.isLoading) {
    return (
      <div className="space-y-4">
        <div className="aspect-video w-full animate-pulse bg-[#101012]" style={{ clipPath: corte(20) }} />
        <div className="h-7 w-2/3 animate-pulse bg-[#101012]" style={{ clipPath: corte(8) }} />
      </div>
    );
  }
  if (anime.isError || !detalle) {
    return (
      <div className="space-y-4">
        <div className="flex items-center gap-3">
          <BotonCorte etiqueta="Volver" onClick={() => navegar(`/anime/${encodeURIComponent(slug)}`)}>
            <IconoFlechaAtras tamano={18} />
          </BotonCorte>
          <BotonAng variante="superficie" onClick={() => void anime.refetch()}>
            <IconoRefrescar tamano={14} /> Reintentar
          </BotonAng>
        </div>
        <EstadoVacio
          icono={<IconoRefrescar tamano={24} />}
          titulo="No se pudo abrir el episodio"
          texto="La ficha del anime no cargó. Reintenta o vuelve a la ficha."
        />
      </div>
    );
  }

  const resolviendo =
    (servidores.isLoading && listaServidores.length === 0 && !carrera.data) || esperandoSonda;

  // (vacio / cazaActiva / sinFuentes y el efecto del Buscador Total
  // viven ARRIBA, antes de los early-returns — reglas de hooks.)

  const rangoActual = temporadaDeEp(ep);
  const tituloCapitulo = rangoActual
    ? `Temporada ${rangoActual.t} · Episodio ${ep - rangoActual.inicio + 1}${detalle.totalEpisodios ? ` de ${rangoActual.fin - rangoActual.inicio + 1}` : ""}`
    : `Episodio ${ep}${detalle.totalEpisodios ? ` de ${detalle.totalEpisodios}` : ""}`;

  return (
    <div className="space-y-5">
      {/* ══ BARRA SUPERIOR: volver + MEGA + capítulo (NADA MÁS) ══ */}
      <div className="flex items-center gap-3">
        <BotonCorte etiqueta="Volver a la ficha" onClick={() => navegar(`/anime/${encodeURIComponent(slug)}`)}>
          <IconoFlechaAtras tamano={18} />
        </BotonCorte>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span
              className="shrink-0 px-2 py-0.5 text-[10px] font-black uppercase italic tracking-widest text-[#1A0500]"
              style={{ background: DEGRADADO_SENAL, clipPath: corte(7) }}
            >
              {nombreMega}
            </span>
            {enPrestamo && (
              <EtiquetaTecnica>buscando {idiomaMega === "latino" ? "doblaje" : "sub"}…</EtiquetaTecnica>
            )}
          </div>
          <p className="mt-1 truncate text-sm font-black uppercase italic tracking-tight text-white">
            {detalle.titulo} — {tituloCapitulo}
          </p>
        </div>
      </div>

      {/* ══ EL REPRODUCTOR ══ */}
      <div className="relative">
        {resolviendo && (
          <div
            className="flex aspect-video w-full flex-col items-center justify-center gap-5 border border-white/10 bg-black"
            style={{ clipPath: corte(20) }}
          >
            <div className="relative flex h-20 w-20 items-center justify-center">
              <span className="absolute inset-0 animate-ping rounded-full bg-[#FF3D00]/25" />
              <span
                className="flex h-14 w-14 -skew-x-6 items-center justify-center text-xl font-black italic text-[#1A0500] shadow-[0_0_40px_-6px_#FF3D00AA]"
                style={{ background: DEGRADADO_SENAL, clipPath: corte(14) }}
              >
                AX
              </span>
            </div>
            <div className="flex flex-col items-center gap-1.5">
              <p className="text-[13px] font-black uppercase italic tracking-[0.28em] text-[#FF3D00]">
                Sintonizando {nombreMega}
              </p>
              <p className="max-w-xs text-center text-[11px] font-medium leading-relaxed text-zinc-500">
                {carrera.isFetching
                  ? "Conectando con la señal…"
                  : "Buscando la mejor ruta del mega…"}
              </p>
            </div>
            {/* barra de peligro animada */}
            <div className="h-1.5 w-48 overflow-hidden" style={{ clipPath: corte(6) }}>
              <div className="h-full w-1/3 animate-[deslizar_1.1s_ease-in-out_infinite] bg-[#FF3D00]" />
            </div>
          </div>
        )}

        {!resolviendo && servidor && !sinStream && (
          <AnimaxReproductor
            key={`${slug}-${ep}-${claveActual}-${intento}`}
            url={urlVideo}
            tipo={tipoVideo}
            titulo={detalle.titulo}
            subtitulo={`${tituloCapitulo} · ${nombreMega}`}
            modoBuffer={usuario.modoBuffer}
            posicionInicial={minutoActual ?? undefined}
            haySiguiente={haySiguiente}
            onProgreso={enProgreso}
            onTerminado={enTerminado}
            onSiguiente={haySiguiente ? () => navegar(`/ver/${encodeURIComponent(slug)}/${ep + 1}`) : undefined}
            onAnterior={hayAnterior ? () => navegar(`/ver/${encodeURIComponent(slug)}/${ep - 1}`) : undefined}
            onAbrirEpisodios={() => setHojaEpisodios(true)}
            onAbrirDescargas={() => setHojaDescargas(true)}
            onError={enError}
          />
        )}

        {!resolviendo && servidor && sinStream && (
          <div
            className="flex aspect-video w-full flex-col items-center justify-center gap-4 border border-white/10 bg-[#0B0B0C] px-6 text-center"
            style={{ clipPath: corte(20) }}
          >
            <span
              className="flex h-14 w-14 items-center justify-center text-[#FF3D00]"
              style={{ background: FRANJAS_PELIGRO, clipPath: corte(14) }}
            >
              <IconoDescargar tamano={24} />
            </span>
            <div>
              <p className="text-sm font-black uppercase italic tracking-tight text-zinc-100">
                Esta ruta es de descarga directa
              </p>
              <p className="mt-1 max-w-sm text-xs leading-relaxed text-zinc-500">
                El mega está buscando otra ruta reproducible. También puedes descargar el
                capítulo con los enlaces directos.
              </p>
            </div>
            <div className="flex items-center gap-3">
              <BotonAng variante="senal" onClick={() => setHojaDescargas(true)}>
                <IconoDescargar tamano={14} /> Enlaces directos
              </BotonAng>
              <BotonAng
                variante="superficie"
                onClick={() => {
                  fallidosRef.current.add(claveDe(servidor));
                  setSeleccion(null);
                  setIntento((i) => i + 1);
                }}
              >
                <IconoRefrescar tamano={14} /> Otra ruta
              </BotonAng>
            </div>
          </div>
        )}

        {/* ══ v14 · BUSCADOR TOTAL DE INTERNET: ninguna fuente conocida
         * tiene el episodio → la app lo busca EN VIVO por todo Internet
         * (~200 dominios, todos los slugs, todas las temporadas). Este
         * panel NUNCA es un punto muerto: o encuentra el stream o
         * mantiene la caza a la vista del usuario. ══ */}
        {!resolviendo && !servidor && !falloTotal && (vacio || cazaForzada) && (cazaActiva || sinFuentes || cazaForzada) && (
          <div
            className="flex aspect-video w-full flex-col items-center justify-center gap-4 border border-[#FF3D00]/25 bg-[#140B06] px-6 text-center"
            style={{ clipPath: corte(20) }}
          >
            <div className="relative flex h-20 w-20 items-center justify-center">
              <span className="absolute inset-0 animate-ping rounded-full bg-[#FF3D00]/20" />
              <span
                className="flex h-14 w-14 -skew-x-6 items-center justify-center text-xl font-black italic text-[#1A0500] shadow-[0_0_40px_-6px_#FF3D00AA]"
                style={{ background: DEGRADADO_SENAL, clipPath: corte(14) }}
              >
                AX
              </span>
            </div>
            <div>
              <p className="text-[13px] font-black uppercase italic tracking-[0.24em] text-[#FF3D00]">
                Buscando en todo Internet
              </p>
              <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-zinc-500">
                {faseCaza === "ronda2"
                  ? `Ronda 2 · ${segundosCaza}s sondeando cada rincón de la red…`
                  : "Sondeando ~200 dominios y 60.000 rutas del mega. Si este capítulo existe en Internet, lo vamos a encontrar."}
              </p>
            </div>
            {/* radar animado */}
            <div className="h-1.5 w-56 overflow-hidden" style={{ clipPath: corte(6) }}>
              <div className="h-full w-1/3 animate-[deslizar_1.1s_ease-in-out_infinite] bg-[#FF3D00]" />
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <BotonAng
                variante="superficie"
                tam="sm"
                onClick={() => cambiarMega(idiomaMega === "latino" ? "sub" : "latino")}
              >
                <IconoIdioma tamano={14} /> Probar {idiomaMega === "latino" ? "[SUB]" : "[LATINO]"}
              </BotonAng>
              <BotonAng variante="superficie" tam="sm" onClick={() => setHojaEpisodios(true)}>
                <IconoEpisodios tamano={14} /> Episodios
              </BotonAng>
            </div>
          </div>
        )}

        {/* ══ v14 · TRAS 2 RONDAS SIN NADA: nadie lo ha subido aún —
         * mensaje honesto con salida, NO un callejón sin salida ══ */}
        {!resolviendo && !servidor && !falloTotal && (vacio || cazaForzada) && faseCaza === "agotada" && (
          <div
            className="flex aspect-video w-full flex-col items-center justify-center gap-4 border border-amber-500/25 bg-[#14110A] px-6 text-center"
            style={{ clipPath: corte(20) }}
          >
            <span
              className="flex h-14 w-14 items-center justify-center font-black italic text-amber-300"
              style={{ background: FRANJAS_PELIGRO, clipPath: corte(14) }}
            >
              ?
            </span>
            <div>
              <p className="text-sm font-black uppercase italic tracking-tight text-zinc-100">
                Nadie lo ha subido todavía
              </p>
              <p className="mt-1 max-w-sm text-xs leading-relaxed text-zinc-500">
                Dos barridos completos de Internet no lo encontraron: el capítulo probablemente
                aún no se ha emitido o ninguna web lo publicó. Prueba el otro idioma, otro
                episodio o vuelve más tarde — la caza se repite sola.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-3">
              <BotonAng
                variante="senal"
                onClick={() => {
                  // v16 · reintento TOTAL: resetea TODO el ciclo (rescates
                  // incluidos) y relanza la caza desde cero
                  fallidosRef.current = new Set();
                  rotacionesRef.current = 0;
                  ciclosRef.current = 0;
                  rescatesRef.current = 0;
                  ultimoFalloRef.current = null;
                  setFalloTotal(false);
                  setRebusquedas(0);
                  setRebuscando(false);
                  setFaseCaza("inactiva");
                  setCazaForzada(false);
                  cazandoInternetRef.current = false;
                  setSeleccion(null);
                  setIntento((i) => i + 1);
                  void servidores.refetch();
                  void carrera.refetch();
                }}
              >
                <IconoRefrescar tamano={14} /> Cazar de nuevo
              </BotonAng>
              <BotonAng
                variante="superficie"
                onClick={() => cambiarMega(idiomaMega === "latino" ? "sub" : "latino")}
              >
                <IconoIdioma tamano={14} /> Probar {idiomaMega === "latino" ? "[SUB]" : "[LATINO]"}
              </BotonAng>
              <BotonAng variante="superficie" onClick={() => setHojaEpisodios(true)}>
                <IconoEpisodios tamano={14} /> Episodios
              </BotonAng>
            </div>
          </div>
        )}

        {!resolviendo && !servidor && !falloTotal && !vacio && !cazaForzada && (
          <div
            className="flex aspect-video w-full items-center justify-center border border-white/10 bg-[#0B0B0C]"
            style={{ clipPath: corte(20) }}
          >
            <div className="h-10 w-10 animate-spin rounded-full border-[3px] border-white/10 border-t-[#FF3D00]" />
          </div>
        )}

        {falloTotal && (
          <div
            className="flex aspect-video w-full flex-col items-center justify-center gap-4 border border-red-500/25 bg-[#140A0A] px-6 text-center"
            style={{ clipPath: corte(20) }}
          >
            <span
              className="flex h-14 w-14 items-center justify-center font-black italic text-red-400"
              style={{ background: FRANJAS_PELIGRO, clipPath: corte(14) }}
            >
              !
            </span>
            <div>
              <p className="text-sm font-black uppercase italic tracking-tight text-zinc-100">
                La señal se perdió del todo
              </p>
              <p className="mt-1 max-w-sm text-xs leading-relaxed text-zinc-500">
                Todas las rutas del mega se cayeron. Las fuentes se re-sondean en vivo:
                reintenta en unos segundos o prueba los enlaces de descarga.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-3">
              <BotonAng
                variante="senal"
                onClick={() => {
                  fallidosRef.current = new Set();
                  rotacionesRef.current = 0;
                  ciclosRef.current = 0;
                  rescatesRef.current = 0;
                  ultimoFalloRef.current = null;
                  setFalloTotal(false);
                  setRebusquedas(0);
                  setRebuscando(false);
                  setSeleccion(null);
                  setIntento((i) => i + 1);
                  void servidores.refetch();
                  void carrera.refetch();
                }}
              >
                <IconoRefrescar tamano={14} /> Reintentar
              </BotonAng>
              {/* v12 · el OTRO mega puede tener rutas vivas: cambio directo */}
              <BotonAng
                variante="superficie"
                onClick={() => {
                  fallidosRef.current = new Set();
                  rotacionesRef.current = 0;
                  ultimoFalloRef.current = null;
                  setFalloTotal(false);
                  setRebusquedas(0);
                  setRebuscando(false);
                  cambiarMega(idiomaMega === "latino" ? "sub" : "latino");
                }}
              >
                <IconoIdioma tamano={14} /> Probar {idiomaMega === "latino" ? "[SUB]" : "[LATINO]"}
              </BotonAng>
              <BotonAng variante="superficie" onClick={() => setHojaEpisodios(true)}>
                <IconoEpisodios tamano={14} /> Episodios
              </BotonAng>
              <BotonAng variante="superficie" onClick={() => setHojaDescargas(true)}>
                <IconoDescargar tamano={14} /> Descargas
              </BotonAng>
            </div>
          </div>
        )}
      </div>

      {/* ══ CONMUTADOR DE IDIOMA: los 2 megas, siempre ══ */}
      <div className="flex gap-2" role="group" aria-label="Elegir idioma del servidor ANIMAX-MEGA">
        {(["latino", "sub"] as IdiomaMega[]).map((idioma) => {
          const activo = idiomaMega === idioma;
          const prestamo = idioma === "latino" ? delMega.length === 0 && delOtro.length > 0 : delOtro.length === 0 && delMega.length > 0;
          return (
            <button
              key={idioma}
              type="button"
              onClick={() => cambiarMega(idioma)}
              aria-pressed={activo}
              className={`relative flex h-9 flex-1 items-center justify-center gap-2 text-[10px] font-black uppercase italic tracking-widest transition-all duration-150 sm:h-10 sm:text-[11px] ${
                activo
                  ? "text-[#1A0500] shadow-[0_10px_30px_-10px_rgba(255,61,0,0.7)]"
                  : "border border-white/10 bg-[#101012] text-zinc-400 hover:border-[#FF3D00]/50 hover:text-white"
              }`}
              style={
                activo
                  ? { background: DEGRADADO_SENAL, clipPath: corte(12) }
                  : { clipPath: corte(12) }
              }
            >
              <IconoIdioma tamano={15} />
              ANIMAX-MEGA [{idioma === "latino" ? "LATINO" : "SUB"}]
              {prestamo && !activo && (
                <span className="absolute -top-1.5 right-2 h-2 w-2 animate-pulse rounded-full bg-[#FF3D00]" />
              )}
            </button>
          );
        })}
      </div>

      {/* ══ ACCIONES ══ */}
      <div className="flex flex-wrap items-center gap-2">
        <BotonAng variante="superficie" tam="sm" onClick={() => setHojaEpisodios(true)}>
          <IconoEpisodios tamano={14} /> Episodios
        </BotonAng>
        {haySiguiente && (
          <BotonAng
            variante="superficie"
            tam="sm"
            onClick={() => navegar(`/ver/${encodeURIComponent(slug)}/${ep + 1}`)}
          >
            <IconoMas tamano={14} /> Siguiente
          </BotonAng>
        )}
        <BotonAng variante="superficie" tam="sm" onClick={() => setHojaDescargas(true)}>
          <IconoDescargar tamano={14} /> Descargas directas
        </BotonAng>
        {/* v18 · EXPLORADOR: la jerarquía completa de 88.000 (MEGA →
            ULTRA → Normal → Animax) navegable nivel a nivel. */}
        <BotonAng variante="superficie" tam="sm" onClick={() => setHojaMega(true)}>
          <IconoServidor tamano={14} /> Jerarquía MEGA
        </BotonAng>
        <BotonAng
          variante="superficie"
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
          <IconoCompartir tamano={14} /> Compartir
        </BotonAng>
      </div>

      {/* Sinopsis compacta */}
      {detalle.sinopsisEs && (
        <Seccion titulo="De qué va" subtitulo={tituloCapitulo}>
          <div className="border border-white/8 bg-[#101012] p-5" style={{ clipPath: corte(16) }}>
            <p className="text-sm leading-relaxed text-zinc-400">{detalle.sinopsisEs}</p>
          </div>
        </Seccion>
      )}

      {/* ══ HOJA DE EPISODIOS ══ */}
      <HojaInferior
        abierta={hojaEpisodios}
        onCerrar={() => setHojaEpisodios(false)}
        titulo="Episodios"
        subtitulo={`${detalle.titulo} · ${eps.length} episodios · estás en el ${ep}`}
        icono={<IconoEpisodios tamano={22} />}
      >
        <div className="max-h-[60vh] space-y-5 overflow-y-auto pb-2">
          {(rangosTemporada ?? [null]).map((rango) => {
            const grupos = rango
              ? numeros.filter((n) => n >= rango.inicio && n <= rango.fin)
              : numeros;
            if (grupos.length === 0) return null;
            return (
              <div key={rango ? `t${rango.t}` : "todas"} className="space-y-2">
                {rango && (
                  <EtiquetaTecnica>
                    TEMPORADA {rango.t} · EPISODIOS {grupos.length}
                  </EtiquetaTecnica>
                )}
                <div className="grid grid-cols-6 gap-2 sm:grid-cols-8">
                  {grupos.map((n) => {
                    const visto = episodioVisto(usuario, slug, n) && n !== ep;
                    return (
                      <button
                        key={n}
                        type="button"
                        onClick={() => {
                          setHojaEpisodios(false);
                          if (n !== ep) navegar(`/ver/${encodeURIComponent(slug)}/${n}`);
                        }}
                        className={`flex h-11 items-center justify-center border text-sm font-black italic transition-all hover:-translate-y-0.5 ${
                          n === ep
                            ? "border-[#FF3D00] bg-[#FF3D00] text-[#1A0500]"
                            : visto
                              ? "border-emerald-600/50 bg-emerald-950/30 text-emerald-300/80"
                              : "border-white/10 bg-[#141418] text-zinc-300 hover:border-[#FF3D00]/60"
                        }`}
                        style={{ clipPath: corte(9) }}
                      >
                        {rango ? n - rango.inicio + 1 : n}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </HojaInferior>

      {/* ══ HOJA DE DESCARGAS DIRECTAS ══ */}
      <HojaInferior
        abierta={hojaDescargas}
        onCerrar={() => setHojaDescargas(false)}
        titulo="Descarga directa"
        subtitulo={`${detalle.titulo} · Episodio ${ep} · links reales del CDN`}
        icono={<IconoDescargar tamano={22} />}
      >
        {descargas.isLoading && (
          <div className="space-y-2.5 py-2">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-14 animate-pulse bg-[#141418]" style={{ clipPath: corte(10) }} />
            ))}
          </div>
        )}
        {descargas.isError && (
          <EstadoVacio
            titulo="No se pudieron resolver los enlaces"
            texto="Inténtalo de nuevo en unos segundos."
            accion={
              <BotonAng variante="superficie" onClick={() => void descargas.refetch()}>
                <IconoRefrescar tamano={14} /> Reintentar
              </BotonAng>
            }
          />
        )}
        {descargas.data && (
          <div className="space-y-4 pb-2">
            {descargas.data.enlaces.length === 0 && descargas.data.externos.length === 0 && (
              <EstadoVacio titulo="Sin enlaces por ahora" texto="La caza sigue buscando fuentes para este capítulo." />
            )}
            {descargas.data.enlaces.length > 0 && (
              <div className="space-y-2">
                {descargas.data.enlaces.map((enlace, i) => (
                  <EnlaceDirecto key={`${enlace.servidor}-${i}`} enlace={enlace} tituloAnime={detalle.titulo} ep={ep} />
                ))}
              </div>
            )}
            {descargas.data.externos.length > 0 && (
              <div className="space-y-2">
                <EtiquetaTecnica>HOSTS DE DESCARGA (MEGA, 1FICHIER…)</EtiquetaTecnica>
                {descargas.data.externos.map((enlace, i) => (
                  <EnlaceDirecto key={`ext-${i}`} enlace={enlace} tituloAnime={detalle.titulo} ep={ep} />
                ))}
              </div>
            )}
          </div>
        )}
      </HojaInferior>

      {/* ══ v18 · HOJA MEGA: EXPLORADOR DE LA JERARQUÍA COMPLETA ══
          MEGA [LATINO/SUB] → 11 ULTRA → 50 Normal → 80 Animax:
          88.000 servidores navegables. Elegir una hoja = reproducir
          su stream al instante; cambiar de idioma = el conmutador. */}
      <HojaMega
        abierta={hojaMega}
        onCerrar={() => setHojaMega(false)}
        slug={slug}
        ep={ep}
        tituloAnime={detalle?.titulo ?? ""}
        idiomaActivo={idiomaMega}
        onElegirIdioma={(idioma) => cambiarMega(idioma)}
        onElegirHoja={(hoja: HojaAnimax) => {
          setHojaMega(false);
          setHojaExterna({ ep, servidor: hoja.servidor });
          setSeleccion({ clave: claveDe(hoja.servidor), idx: 0 });
          setIntento((i) => i + 1);
          toast(`Reproduciendo ${hoja.nombre}`, {
            description: "Elegido a mano de la jerarquía ANIMAX-MEGA.",
          });
        }}
      />
    </div>
  );
}

/* ── Fila de enlace directo (copiar / abrir / descargar) ── */

function EnlaceDirecto({ enlace, tituloAnime, ep }: { enlace: EnlaceDescarga; tituloAnime: string; ep: number }) {
  const [copiado, setCopiado] = useState(false);
  const nombreArchivo = `${tituloAnime.replace(/[\\/:*?"<>|]+/g, " ")} - E${ep} [${enlace.idioma === "latino" ? "LATINO" : "SUB"}]`;
  return (
    <div
      className="flex items-center gap-3 border border-white/8 bg-[#101012] p-3"
      style={{ clipPath: corte(12) }}
    >
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <Sello tono={enlace.idioma === "latino" ? "senal" : "negro"}>
            {enlace.idioma === "latino" ? "LATINO" : "SUB"}
          </Sello>
          <Sello tono="borde">{enlace.calidad}</Sello>
          <Sello tono="borde">{enlace.tipo.toUpperCase()}</Sello>
        </div>
        <p className="mt-1.5 truncate font-mono text-[10px] text-zinc-500" title={enlace.urlDirecta ?? enlace.urlProxy}>
          {enlace.urlDirecta ?? enlace.urlProxy}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        <BotonCorte
          etiqueta="Copiar link directo"
          className="h-9 w-9"
          onClick={async () => {
            try {
              const url = enlace.urlDirecta ?? enlace.urlProxy;
              await navigator.clipboard.writeText(url.startsWith("/") ? `${location.origin}${url}` : url);
              setCopiado(true);
              toast.success("Link directo copiado");
              setTimeout(() => setCopiado(false), 1600);
            } catch {
              toast.error("No se pudo copiar");
            }
          }}
        >
          <span className={`text-[10px] font-black italic ${copiado ? "text-emerald-400" : ""}`}>
            {copiado ? "OK" : "URL"}
          </span>
        </BotonCorte>
        <BotonAng
          variante="senal"
          tam="sm"
          onClick={() => {
            const a = document.createElement("a");
            a.href = enlace.urlDescarga;
            a.download = `${nombreArchivo}.mp4`;
            a.rel = "noopener";
            a.click();
            toast("Descarga iniciada", {
              description: "MP4 directo · los HLS se convierten a MP4 al vuelo.",
            });
          }}
        >
          <IconoDescargar tamano={13} /> MP4
        </BotonAng>
        <BotonCorte
          etiqueta="Abrir en el reproductor del navegador"
          className="h-9 w-9"
          onClick={() => window.open(enlace.urlProxy, "_blank", "noopener")}
        >
          <IconoMas tamano={15} />
        </BotonCorte>
      </div>
    </div>
  );
}

/* ── Utilidades ── */

function fuerte<T>(lista: T[]): T[] {
  return lista.filter(Boolean);
}
