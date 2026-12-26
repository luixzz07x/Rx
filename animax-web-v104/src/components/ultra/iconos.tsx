"use client";

/* ============================================================
 * ANIMAX ULTRA · SISTEMA DE ICONOS PROPIO
 * ------------------------------------------------------------
 * Diseño 100% original ("lenguaje orbital"): trazos redondeados
 * de 2px sobre retícula de 24, remates circulares y un NODO
 * ORBITAL — un punto relleno que "orbita" el trazo principal —
 * como firma visual del set. Nada copiado de librerías.
 * ============================================================ */

import type { SVGProps } from "react";

export interface IconoProps extends SVGProps<SVGSVGElement> {
  /** Tamaño en px (por defecto 24). */
  tamano?: number;
  /** Grosor del trazo (por defecto 2). */
  grosor?: number;
}

function base({ tamano = 24, grosor = 2, ...resto }: IconoProps) {
  return {
    width: tamano,
    height: tamano,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: grosor,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
    ...resto,
  };
}

/** Nodo orbital: círculo relleno de r=2.2 — la firma del set. */
function Nodo({ cx, cy }: { cx: number; cy: number }) {
  return <circle cx={cx} cy={cy} r="2.2" fill="currentColor" stroke="none" />;
}

/* ── MARCA ─────────────────────────────────────────────── */

/** Logotipo ANIMAX: un anillo dorado con triángulo de play y
 *  nodo orbital a las 10 en punto. */
export function MarcaAnimax({ tamano = 28, ...p }: IconoProps) {
  // ANIMAX clásico: monograma "AX" itálico en caja inclinada naranja
  return (
    <svg
      {...base({ ...p, tamano, grosor: 2.4 })}
      stroke="none"
      aria-label="ANIMAX"
      viewBox="0 0 24 24"
    >
      <path
        d="M2.2 4.6 H19.4 L21.8 19.4 H4.6 Z"
        fill="currentColor"
        opacity="0.16"
      />
      <path
        d="M2.2 4.6 H19.4 L21.8 19.4 H4.6 Z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
      />
      <text
        x="11.4"
        y="16.1"
        textAnchor="middle"
        fontFamily="'Arial Black', Impact, sans-serif"
        fontStyle="italic"
        fontWeight="900"
        fontSize="8.4"
        fill="currentColor"
        letterSpacing="-0.6"
      >
        AX
      </text>
    </svg>
  );
}

/* ── NAVEGACIÓN ────────────────────────────────────────── */

export function IconoInicio(p: IconoProps) {
  return (
    <svg {...base(p)}>
      <path d="M4 11.2 L12 4.4 L20 11.2" />
      <path d="M6.4 10.2 V19.2 H17.6 V10.2" />
      <Nodo cx={12} cy={4.4} />
    </svg>
  );
}

/** Descubrir: rosa de los vientos circular con nodo. */
export function IconoDescubrir(p: IconoProps) {
  return (
    <svg {...base(p)}>
      <circle cx="12" cy="12" r="8.4" />
      <path d="M12 6.4 V12 L16.2 14.8" />
      <Nodo cx={16.2} cy={14.8} />
    </svg>
  );
}

export function IconoBuscar(p: IconoProps) {
  return (
    <svg {...base(p)}>
      <circle cx="10.8" cy="10.8" r="6.4" />
      <path d="M15.6 15.6 L20 20" />
      <Nodo cx={20} cy={20} />
    </svg>
  );
}

export function IconoMiLista(p: IconoProps) {
  return (
    <svg {...base(p)}>
      <path d="M12 19.4 C8 16.4 4 13.6 4 9.9 C4 7.4 6 5.4 8.5 5.4 C10 5.4 11.3 6.2 12 7.4 C12.7 6.2 14 5.4 15.5 5.4 C18 5.4 20 7.4 20 9.9 C20 13.6 16 16.4 12 19.4 Z" />
      <Nodo cx={12} cy={7.4} />
    </svg>
  );
}

/** Ajustes: "corona dentada" circular propia. */
export function IconoAjustes(p: IconoProps) {
  return (
    <svg {...base(p)}>
      <circle cx="12" cy="12" r="3.2" />
      <path d="M12 2.8 V5.2 M12 18.8 V21.2 M2.8 12 H5.2 M18.8 12 H21.2 M5.5 5.5 L7.2 7.2 M16.8 16.8 L18.5 18.5 M18.5 5.5 L16.8 7.2 M7.2 16.8 L5.5 18.5" />
      <Nodo cx={21.2} cy={12} />
    </svg>
  );
}

/* ── REPRODUCCIÓN ──────────────────────────────────────── */

export function IconoPlay(p: IconoProps) {
  return (
    <svg {...base(p)}>
      <path d="M8.4 5.6 L18.6 12 L8.4 18.4 Z" />
    </svg>
  );
}

export function IconoPausa(p: IconoProps) {
  return (
    <svg {...base(p)}>
      <path d="M9 5.8 V18.2" />
      <path d="M15 5.8 V18.2" />
      <Nodo cx={15} cy={5.8} />
    </svg>
  );
}

export function IconoSiguiente(p: IconoProps) {
  return (
    <svg {...base(p)}>
      <path d="M5.6 6 L14.4 12 L5.6 18 Z" />
      <path d="M18 5.8 V18.2" />
    </svg>
  );
}

export function IconoAnterior(p: IconoProps) {
  return (
    <svg {...base(p)}>
      <path d="M18.4 6 L9.6 12 L18.4 18 Z" />
      <path d="M6 5.8 V18.2" />
    </svg>
  );
}

/** Salto +10s: flecha orbital con contador. */
export function IconoSaltarAdelante(p: IconoProps) {
  return (
    <svg {...base(p)}>
      <path d="M6.4 9.2 C8 6.2 11.6 4.6 15.2 5.6 C18.4 6.5 20.6 9.4 20.6 12.6" />
      <path d="M20.6 12.6 L17.6 10.8 M20.6 12.6 L23 10.4" />
      <path d="M6.8 14.6 L13.2 14.6 M10 11.4 L6.8 14.6 L10 17.8" />
    </svg>
  );
}

export function IconoSaltarAtras(p: IconoProps) {
  return (
    <svg {...base(p)}>
      <path d="M17.6 9.2 C16 6.2 12.4 4.6 8.8 5.6 C5.6 6.5 3.4 9.4 3.4 12.6" />
      <path d="M3.4 12.6 L6.4 10.8 M3.4 12.6 L1 10.4" />
      <path d="M17.2 14.6 L10.8 14.6 M14 11.4 L17.2 14.6 L14 17.8" />
    </svg>
  );
}

/* ── REPRODUCTOR ───────────────────────────────────────── */

export function IconoVolumen(p: IconoProps) {
  return (
    <svg {...base(p)}>
      <path d="M4 9.6 H7.2 L12 5.2 V18.8 L7.2 14.4 H4 Z" />
      <path d="M15.4 9.4 C16.4 10.2 17 11 17 12 C17 13 16.4 13.8 15.4 14.6" />
      <Nodo cx={17} cy={12} />
    </svg>
  );
}

export function IconoVolumenOff(p: IconoProps) {
  return (
    <svg {...base(p)}>
      <path d="M4 9.6 H7.2 L12 5.2 V18.8 L7.2 14.4 H4 Z" />
      <path d="M15.6 9.6 L20.4 14.4 M20.4 9.6 L15.6 14.4" />
    </svg>
  );
}

export function IconoPantallaCompleta(p: IconoProps) {
  return (
    <svg {...base(p)}>
      <path d="M4 9 V4 H9" />
      <path d="M15 4 H20 V9" />
      <path d="M20 15 V20 H15" />
      <path d="M9 20 H4 V15" />
      <Nodo cx={4} cy={4} />
    </svg>
  );
}

export function IconoPantallaSalir(p: IconoProps) {
  return (
    <svg {...base(p)}>
      <path d="M9 4 V9 H4" />
      <path d="M20 9 V4 H15" />
      <path d="M15 20 V15 H20" />
      <path d="M4 15 V20 H9" />
      <Nodo cx={20} cy={20} />
    </svg>
  );
}

/** PiP propio: pantalla con "pastilla" flotante. */
export function IconoPiP(p: IconoProps) {
  return (
    <svg {...base(p)}>
      <rect x="3.2" y="5" width="17.6" height="14" rx="3" />
      <rect x="12" y="12" width="7.2" height="5.4" rx="2.2" fill="currentColor" stroke="none" />
    </svg>
  );
}

/** Velocidad: velocímetro circular. */
export function IconoVelocidad(p: IconoProps) {
  return (
    <svg {...base(p)}>
      <path d="M4.6 17.2 A 8.8 8.8 0 1 1 19.4 17.2" />
      <path d="M12 15.4 L16.2 9.8" />
      <Nodo cx={16.2} cy={9.8} />
    </svg>
  );
}

/** Calidad: montañas apiladas (niveles). */
export function IconoCalidad(p: IconoProps) {
  return (
    <svg {...base(p)}>
      <rect x="3.2" y="5" width="17.6" height="14" rx="3" />
      <path d="M7 16 L10.4 11.2 L13 14.2 L15.2 11.8 L17.6 16" />
      <Nodo cx={17.6} cy={16} />
    </svg>
  );
}

/** Episodios: pila numerada propia. */
export function IconoEpisodios(p: IconoProps) {
  return (
    <svg {...base(p)}>
      <path d="M5.2 7 H11 M5.2 12 H11 M5.2 17 H11" />
      <path d="M16.4 8.8 V15.2 M13.2 12 H19.6" />
      <Nodo cx={16.4} cy={8.8} />
    </svg>
  );
}

/** Servidor: pila de "discos" con nodos. */
export function IconoServidor(p: IconoProps) {
  return (
    <svg {...base(p)}>
      <rect x="4" y="4.2" width="16" height="5.4" rx="2.7" />
      <rect x="4" y="14.4" width="16" height="5.4" rx="2.7" />
      <Nodo cx={8} cy={6.9} />
      <Nodo cx={8} cy={17.1} />
    </svg>
  );
}

/** Turbulencia (wifi malo): ondas + rayo. */
export function IconoTurbulencia(p: IconoProps) {
  return (
    <svg {...base(p)}>
      <path d="M3.2 10.4 C5.4 8.2 8.4 7 12 7 C15.6 7 18.6 8.2 20.8 10.4" />
      <path d="M6.6 13.8 C8 12.4 9.8 11.6 12 11.6 C14.2 11.6 16 12.4 17.4 13.8" />
      <path d="M12.8 14.6 L10.6 18 H12.8 L11.8 20.8" />
      <Nodo cx={3.2} cy={10.4} />
    </svg>
  );
}

/** Salud de búfer: batería orbital. */
export function IconoBateria(p: IconoProps) {
  return (
    <svg {...base(p)}>
      <rect x="3" y="8" width="14.4" height="8" rx="3" />
      <path d="M20.4 10.6 V13.4" />
      <path d="M6.4 11 V13 M9.8 11 V13 M13.2 11 V13" />
    </svg>
  );
}

/** Descargar: flecha a bandeja circular. */
export function IconoDescargar(p: IconoProps) {
  return (
    <svg {...base(p)}>
      <path d="M12 4 V14" />
      <path d="M8 10.6 L12 14.6 L16 10.6" />
      <path d="M4.6 17.4 V19.4 H19.4 V17.4" />
      <Nodo cx={12} cy={4} />
    </svg>
  );
}

export function IconoCompartir(p: IconoProps) {
  return (
    <svg {...base(p)}>
      <circle cx="17.6" cy="6" r="2.8" />
      <circle cx="6.4" cy="12" r="2.8" />
      <circle cx="17.6" cy="18" r="2.8" />
      <path d="M9 10.6 L15 7.4 M9 13.4 L15 16.6" />
    </svg>
  );
}

/* ── ESTADOS Y ETIQUETAS ───────────────────────────────── */

export function IconoCheque(p: IconoProps) {
  return (
    <svg {...base(p)}>
      <path d="M4.8 12.6 L9.6 17.4 L19.2 7.2" />
      <Nodo cx={19.2} cy={7.2} />
    </svg>
  );
}

export function IconoX(p: IconoProps) {
  return (
    <svg {...base(p)}>
      <path d="M6 6 L18 18 M18 6 L6 18" />
    </svg>
  );
}

export function IconoChevronIzq(p: IconoProps) {
  return (
    <svg {...base(p)}>
      <path d="M14.6 5.4 L8 12 L14.6 18.6" />
      <Nodo cx={8} cy={12} />
    </svg>
  );
}

export function IconoChevronDer(p: IconoProps) {
  return (
    <svg {...base(p)}>
      <path d="M9.4 5.4 L16 12 L9.4 18.6" />
      <Nodo cx={16} cy={12} />
    </svg>
  );
}

export function IconoFlechaAtras(p: IconoProps) {
  return (
    <svg {...base(p)}>
      <path d="M20 12 H5" />
      <path d="M11 5.4 L4.4 12 L11 18.6" />
      <Nodo cx={20} cy={12} />
    </svg>
  );
}

export function IconoEstrella(p: IconoProps) {
  return (
    <svg {...base(p)}>
      <path d="M12 3.6 L14.5 8.6 L20 9.4 L16 13.3 L17 18.8 L12 16.2 L7 18.8 L8 13.3 L4 9.4 L9.5 8.6 Z" />
      <Nodo cx={20} cy={9.4} />
    </svg>
  );
}

export function IconoReloj(p: IconoProps) {
  return (
    <svg {...base(p)}>
      <circle cx="12" cy="12" r="8.4" />
      <path d="M12 7.4 V12 L15.4 14" />
      <Nodo cx={15.4} cy={14} />
    </svg>
  );
}

export function IconoPapelera(p: IconoProps) {
  return (
    <svg {...base(p)}>
      <path d="M4.6 7 H19.4" />
      <path d="M9.4 7 V5 H14.6 V7" />
      <path d="M6.4 7 L7.4 19.4 H16.6 L17.6 7" />
      <path d="M10.4 10.8 V15.6 M13.6 10.8 V15.6" />
    </svg>
  );
}

/** Chispa UltraSearch: destello de 4 puntas con nodo. */
export function IconoChispa(p: IconoProps) {
  return (
    <svg {...base(p)}>
      <path d="M12 3.2 C12.8 7.6 14.4 9.2 18.8 10 C14.4 12.8 12.8 14.4 12 18.8 C11.2 14.4 9.6 12.8 5.2 10 C9.6 9.2 11.2 7.6 12 3.2 Z" />
      <path d="M18.4 16.2 L19.6 18.6" />
      <Nodo cx={19.6} cy={18.6} />
    </svg>
  );
}

/** Fuego (tendencias): llama orbital. */
export function IconoFuego(p: IconoProps) {
  return (
    <svg {...base(p)}>
      <path d="M12 3.4 C12.4 6.4 10.8 8 9.2 9.6 C7.6 11.2 6.8 12.8 6.8 14.8 C6.8 18 9.2 20.6 12 20.6 C14.8 20.6 17.2 18 17.2 14.8 C17.2 12 15.6 10 14 8.2 C13.6 9.6 12.8 10.2 12 10.4" />
      <Nodo cx={12} cy={3.4} />
    </svg>
  );
}

export function IconoRefrescar(p: IconoProps) {
  return (
    <svg {...base(p)}>
      <path d="M19.4 12 A7.4 7.4 0 1 1 16.8 6.6" />
      <path d="M17.2 3.6 L17.2 7 L13.8 7" />
      <Nodo cx={19.4} cy={12} />
    </svg>
  );
}

export function IconoAlerta(p: IconoProps) {
  return (
    <svg {...base(p)}>
      <path d="M12 4 L21 19.4 H3 Z" />
      <path d="M12 10 V14.4" />
      <Nodo cx={12} cy={17} />
    </svg>
  );
}

export function IconoInfo(p: IconoProps) {
  return (
    <svg {...base(p)}>
      <circle cx="12" cy="12" r="8.4" />
      <path d="M12 11 V16.4" />
      <Nodo cx={12} cy={8} />
    </svg>
  );
}

/* ── CATEGORÍAS ────────────────────────────────────────── */

/** Serie: monitor con play. */
export function IconoSerie(p: IconoProps) {
  return (
    <svg {...base(p)}>
      <rect x="3.2" y="4.6" width="17.6" height="12" rx="3" />
      <path d="M9.6 8.4 L14.8 10.6 L9.6 12.8 Z" fill="currentColor" stroke="none" />
      <path d="M8 20 H16" />
    </svg>
  );
}

/** Película: claqueta circular. */
export function IconoPelicula(p: IconoProps) {
  return (
    <svg {...base(p)}>
      <rect x="3.2" y="5" width="17.6" height="14" rx="3" />
      <path d="M3.2 9 H20.8" />
      <path d="M7.4 5 V9 M11.8 5 V9 M16.2 5 V9" />
      <Nodo cx={16.2} cy={7} />
    </svg>
  );
}

/** Vivo: corazón con anillos (señal). */
export function IconoVivo(p: IconoProps) {
  return (
    <svg {...base(p)}>
      <path d="M12 19.8 C8.6 17 5.6 14.4 5.6 11.2 C5.6 9 7.4 7.2 9.6 7.2 C10.8 7.2 11.6 7.8 12 8.6 C12.4 7.8 13.2 7.2 14.4 7.2 C16.6 7.2 18.4 9 18.4 11.2 C18.4 14.4 15.4 17 12 19.8 Z" />
      <path d="M3.2 5.6 C5.2 3.6 8 2.4 11 2.4" />
      <Nodo cx={3.2} cy={5.6} />
    </svg>
  );
}

/** Idioma/doblaje: globo con órbita. */
export function IconoIdioma(p: IconoProps) {
  return (
    <svg {...base(p)}>
      <circle cx="12" cy="12" r="8.4" />
      <path d="M3.8 12 H20.2" />
      <path d="M12 3.6 C14.4 6 15.6 9 15.6 12 C15.6 15 14.4 18 12 20.4 C9.6 18 8.4 15 8.4 12 C8.4 9 9.6 6 12 3.6 Z" />
      <Nodo cx={20.2} cy={12} />
    </svg>
  );
}

export function IconoMas(p: IconoProps) {
  return (
    <svg {...base(p)}>
      <circle cx="5" cy="12" r="1.6" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none" />
      <circle cx="19" cy="12" r="1.6" fill="currentColor" stroke="none" />
    </svg>
  );
}

/** Navegador web: globo con meridiano y nodo-señal. */
export function IconoNavegador(p: IconoProps) {
  return (
    <svg {...base(p)}>
      <circle cx="12" cy={12} r="8.6" />
      <path d="M3.4 12 H20.6" />
      <path d="M12 3.4 C15 6.4 16.2 9.2 16.2 12 C16.2 14.8 15 17.6 12 20.6 C9 17.6 7.8 14.8 7.8 12 C7.8 9.2 9 6.4 12 3.4 Z" />
      <Nodo cx={12} cy={12} />
    </svg>
  );
}
