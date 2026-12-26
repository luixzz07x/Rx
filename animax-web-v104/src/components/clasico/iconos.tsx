"use client";

/* ============================================================
 * ANIMAX CLÁSICO · ICONOS
 * Set propio de SVG stroke, coherente en 24px, strokeWidth 2.
 * Cero dependencias externas: cada icono es un componente.
 * ============================================================ */

import type { SVGProps } from "react";

type PropsIcono = SVGProps<SVGSVGElement> & { tamano?: number };

function base({ tamano = 24, ...resto }: PropsIcono, hijos: React.ReactNode) {
  return (
    <svg
      width={tamano}
      height={tamano}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...resto}
    >
      {hijos}
    </svg>
  );
}

/* ── Marca ── */
export function LogoAnimax({ tamano = 28, rayo = false }: { tamano?: number; rayo?: boolean }) {
  // Wordmark tipográfico: SIEMPRE legible a cualquier tamaño.
  // ANIMA en blanco + X en amarillo ANIMAX. El rayo rojo clásico es
  // opcional (solo donde hay espacio: footer, splash).
  const px = Math.round(tamano * 0.62);
  return (
    <span className="inline-flex items-center gap-[0.14em] select-none" aria-label="ANIMAX">
      <span
        className="font-black italic tracking-[-0.06em] leading-none text-white"
        style={{ fontSize: px }}
      >
        ANIMA<span className="text-[#FFD400]">X</span>
      </span>
      {rayo && (
        <svg
          width={px * 0.5}
          height={px * 1.2}
          viewBox="0 0 26 58"
          fill="none"
          aria-hidden="true"
          className="-mt-[0.08em]"
        >
          <path
            d="M24 4 L10 28 L18 28 L4 54"
            stroke="#FF3D5A"
            strokeWidth={6}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      )}
    </span>
  );
}

/* ── Navegación ── */
export const IconoInicio = (p: PropsIcono) =>
  base(p, <path d="M4 11 L12 4 L20 11 M6 10 V20 H18 V10" />);
export const IconoDescubrir = (p: PropsIcono) =>
  base(p, <><circle cx="12" cy="12" r="9" /><path d="M12 3 C15 7 15 17 12 21 M3.5 9 H20.5 M3.5 15 H20.5" /></>);
export const IconoBuscar = (p: PropsIcono) =>
  base(p, <><circle cx="11" cy="11" r="7" /><path d="M20 20 L16.5 16.5" /></>);
export const IconoMiLista = (p: PropsIcono) =>
  base(p, <path d="M6 4 H18 V21 L12 17 L6 21 Z" />);
export const IconoAjustes = (p: PropsIcono) =>
  base(p, <><circle cx="12" cy="12" r="3.2" /><path d="M12 2.5 V6 M12 18 V21.5 M2.5 12 H6 M18 12 H21.5 M5 5 L7.4 7.4 M16.6 16.6 L19 19 M19 5 L16.6 7.4 M7.4 16.6 L5 19" /></>);

/* ── Media ── */
export const IconoPlay = (p: PropsIcono) =>
  base(p, <path d="M7 4.5 L19.5 12 L7 19.5 Z" fill="currentColor" strokeWidth={1} strokeLinejoin="round" />);
export const IconoPausa = (p: PropsIcono) =>
  base(p, <><path d="M8 5 V19" strokeWidth={3} /><path d="M16 5 V19" strokeWidth={3} /></>);
export const IconoSiguiente = (p: PropsIcono) =>
  base(p, <><path d="M5 5 L14 12 L5 19 Z" fill="currentColor" strokeWidth={1} /><path d="M18 5 V19" strokeWidth={3} strokeLinecap="round" /></>);
export const IconoAnterior = (p: PropsIcono) =>
  base(p, <><path d="M19 5 L10 12 L19 19 Z" fill="currentColor" strokeWidth={1} /><path d="M6 5 V19" strokeWidth={3} strokeLinecap="round" /></>);
export const IconoSaltarAdelante = (p: PropsIcono) =>
  base(p, <><path d="M4 12 A8 8 0 1 1 12 20" /><path d="M12 20 L9 17 M12 20 L15 17" /><path d="M12 8 V12 L15 14" /></>);
export const IconoSaltarAtras = (p: PropsIcono) =>
  base(p, <><path d="M20 12 A8 8 0 1 0 12 20" /><path d="M12 20 L9 17 M12 20 L15 17" /><path d="M12 8 V12 L9 14" /></>);
export const IconoVolumen = (p: PropsIcono) =>
  base(p, <><path d="M4 9.5 H8 L13 5 V19 L8 14.5 H4 Z" fill="currentColor" strokeWidth={1} /><path d="M16.5 9 A4.5 4.5 0 0 1 16.5 15" /><path d="M19 6.5 A8 8 0 0 1 19 17.5" /></>);
export const IconoVolumenOff = (p: PropsIcono) =>
  base(p, <><path d="M4 9.5 H8 L13 5 V19 L8 14.5 H4 Z" fill="currentColor" strokeWidth={1} /><path d="M16.5 9.5 L21 14 M21 9.5 L16.5 14" /></>);
export const IconoPantallaCompleta = (p: PropsIcono) =>
  base(p, <path d="M4 9 V4 H9 M15 4 H20 V9 M20 15 V20 H15 M9 20 H4 V15" />);
export const IconoPantallaSalir = (p: PropsIcono) =>
  base(p, <path d="M9 4 V9 H4 M20 9 H15 V4 M15 20 V15 H20 M4 15 H9 V20" />);
export const IconoPiP = (p: PropsIcono) =>
  base(p, <><rect x="3" y="5" width="18" height="14" rx="2" /><rect x="12.5" y="11.5" width="7" height="6" rx="1" fill="currentColor" strokeWidth={1} /></>);
export const IconoEpisodios = (p: PropsIcono) =>
  base(p, <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M3 9 H21 M8 4 V9" /></>);
export const IconoVelocidad = (p: PropsIcono) =>
  base(p, <><path d="M12 20 A8 8 0 1 1 20 12" /><path d="M12 12 L16 9" /><path d="M12 4 V2" /><path d="M4.5 6.5 L3.2 5.2" /></>);
export const IconoCalidad = (p: PropsIcono) =>
  base(p, <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M7 15 L9.5 9 L12 15 M7.5 13.5 H11.5" /><path d="M14 9 V15 H16" /><path d="M18 9 V15" /></>);
export const IconoDescargar = (p: PropsIcono) =>
  base(p, <path d="M12 4 V14 M8 11 L12 15 L16 11 M5 19.5 H19" />);

/* ── Estados ── */
export const IconoCorazon = (p: PropsIcono) =>
  base(p, <path d="M12 20 C6 15.5 3.5 12.5 3.5 9.2 C3.5 6.5 5.6 4.5 8.2 4.5 C9.8 4.5 11.2 5.3 12 6.6 C12.8 5.3 14.2 4.5 15.8 4.5 C18.4 4.5 20.5 6.5 20.5 9.2 C20.5 12.5 18 15.5 12 20 Z" />);
export const IconoCorazonLleno = (p: PropsIcono) =>
  base(p, <path d="M12 20 C6 15.5 3.5 12.5 3.5 9.2 C3.5 6.5 5.6 4.5 8.2 4.5 C9.8 4.5 11.2 5.3 12 6.6 C12.8 5.3 14.2 4.5 15.8 4.5 C18.4 4.5 20.5 6.5 20.5 9.2 C20.5 12.5 18 15.5 12 20 Z" fill="currentColor" />);
export const IconoVisto = (p: PropsIcono) =>
  base(p, <path d="M4.5 12.5 L9.5 17.5 L19.5 6.5" strokeWidth={3} />);
export const IconoCerrar = (p: PropsIcono) =>
  base(p, <path d="M6 6 L18 18 M18 6 L6 18" />);
export const IconoVolver = (p: PropsIcono) =>
  base(p, <path d="M19 12 H5 M11 6 L5 12 L11 18" />);
export const IconoChevronDer = (p: PropsIcono) =>
  base(p, <path d="M9 5 L16 12 L9 19" />);
export const IconoCompartir = (p: PropsIcono) =>
  base(p, <><circle cx="6" cy="12" r="2.5" /><circle cx="17.5" cy="5.5" r="2.5" /><circle cx="17.5" cy="18.5" r="2.5" /><path d="M8.3 10.8 L15.2 6.7 M8.3 13.2 L15.2 17.3" /></>);
export const IconoBateria = (p: PropsIcono) =>
  base(p, <><rect x="2.5" y="8" width="16" height="8" rx="1.5" /><path d="M21.5 11 V13" strokeWidth={3} /><path d="M5.5 10.5 V13.5 M8.5 10.5 V13.5 M11.5 10.5 V13.5" /></>);
export const IconoTurbulencia = (p: PropsIcono) =>
  base(p, <path d="M3 7 H13 M3 12 H17 M3 17 H10 M16 15 L21 12 L16 9" />);
export const IconoReloj = (p: PropsIcono) =>
  base(p, <><circle cx="12" cy="12" r="8.5" /><path d="M12 7 V12 L15.5 14" /></>);
export const IconoFuego = (p: PropsIcono) =>
  base(p, <path d="M12 3 C13 6 16 7 16 11 C16 13 15 14.5 15 14.5 C15 14.5 17 13 17.5 10.5 C19 12.5 19.5 14 19.5 15.5 C19.5 19 16.2 21.5 12 21.5 C7.8 21.5 4.5 19 4.5 15.5 C4.5 12 7 10 8 7.5 C8.5 9 9.5 10 10.5 10.5 C10.5 8 11 5 12 3 Z" />);
export const IconoGlobo = (p: PropsIcono) =>
  base(p, <><circle cx="12" cy="12" r="8.5" /><path d="M3.5 12 H20.5" /><path d="M12 3.5 C15 7.5 15 16.5 12 20.5 C9 16.5 9 7.5 12 3.5 Z" /></>);
export const IconoPelicula = (p: PropsIcono) =>
  base(p, <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 9.5 H7 M3 14.5 H7 M17 9.5 H21 M17 14.5 H21" /><path d="M7 5 V19 M17 5 V19" /></>);
export const IconoEstrella = (p: PropsIcono) =>
  base(p, <path d="M12 3.5 L14.6 8.8 L20.5 9.6 L16.2 13.7 L17.3 19.5 L12 16.7 L6.7 19.5 L7.8 13.7 L3.5 9.6 L9.4 8.8 Z" fill="currentColor" strokeWidth={1} />);
export const IconoAlerta = (p: PropsIcono) =>
  base(p, <><path d="M12 4 L21.5 20 H2.5 Z" /><path d="M12 10 V14" /><circle cx="12" cy="17" r="0.6" fill="currentColor" /></>);
export const IconoServidores = (p: PropsIcono) =>
  base(p, <><rect x="3.5" y="4" width="17" height="6" rx="1.5" /><rect x="3.5" y="14" width="17" height="6" rx="1.5" /><path d="M7 7 H7.01 M7 17 H7.01" strokeWidth={3} /></>);
export const IconoMusica = (p: PropsIcono) =>
  base(p, <><circle cx="6.5" cy="17.5" r="3" /><circle cx="17.5" cy="15.5" r="3" /><path d="M9.5 17.5 V6 L20.5 4 V15.5" /></>);
export const IconoLupaUltra = (p: PropsIcono) =>
  base(p, <><circle cx="11" cy="11" r="7" /><path d="M20 20 L16.5 16.5" /><path d="M8 11.5 L10 13.5 L14 9" stroke="#FFD400" /></>);

/* Alias usados por el Reproductor */
export const IconoChevronIzq = (p: PropsIcono) =>
  base(p, <path d="M15 5 L8 12 L15 19" />);
export const IconoIdioma = (p: PropsIcono) =>
  base(p, <path d="M12 3 C7 3 4 7.5 4 12 C4 16.5 7 21 12 21 C17 21 20 16.5 20 12 C20 7.5 17 3 12 3 M4.5 9.5 C7.5 11 16.5 11 19.5 9.5 M4.5 14.5 C7.5 13 16.5 13 19.5 14.5 M12 3.5 C14.5 7 14.5 17 12 20.5 M12 3.5 C9.5 7 9.5 17 12 20.5" />);
export const IconoCheque = (p: PropsIcono) =>
  base(p, <path d="M4.5 12.5 L9.5 17.5 L19.5 6.5" strokeWidth={2.6} />);
export const IconoChispa = (p: PropsIcono) =>
  base(p, <path d="M12 2.5 L13.8 8.2 L19.5 10 L13.8 11.8 L12 17.5 L10.2 11.8 L4.5 10 L10.2 8.2 Z M18.5 15.5 L19.3 17.7 L21.5 18.5 L19.3 19.3 L18.5 21.5 L17.7 19.3 L15.5 18.5 L17.7 17.7 Z" />);
export const IconoFlechaAtras = (p: PropsIcono) =>
  base(p, <path d="M19 12 H5 M11 6 L5 12 L11 18" />);
export const IconoRefrescar = (p: PropsIcono) =>
  base(p, <><path d="M20 12 A8 8 0 1 1 17.7 6.3" /><path d="M20 4 V8.5 H15.5" /></>);
export const IconoMusicaNota = IconoMusica;

export const IconoServidor = (p: PropsIcono) =>
  base(p, <><rect x="3.5" y="4" width="17" height="6" rx="1.5" /><rect x="3.5" y="14" width="17" height="6" rx="1.5" /><path d="M7 7 H7.01 M7 17 H7.01" strokeWidth={3} /></>);
