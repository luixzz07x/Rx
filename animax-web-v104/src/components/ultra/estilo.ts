// ─────────────────────────────────────────────────────────────
// ANIMAX CLÁSICO v11 · «LA SEÑAL» — design tokens
// ------------------------------------------------------------
// Reconstrucción TOTAL de la identidad visual (todo desde cero).
// El concepto: una SEÑAL de TV pirata que atraviesa la pantalla —
// negro absoluto, naranja-rojo incandescente, tipografía pesada
// en itálica, cortes en diagonal y franjas de peligro.
// Un solo archivo cambia TODA la paleta y los ángulos de la app.
// ─────────────────────────────────────────────────────────────

/** Naranja-rojo incandescente (la SEÑAL). */
export const ACENTO = "#FF3D00";
/** Naranja caliente (degradado alto). */
export const ACENTO_CLARO = "#FF7A1A";
/** Brasas (degradado bajo). */
export const ACENTO_OSCURO = "#C92400";
/** Texto sobre acento: negro humo. */
export const SOBRE_ACENTO = "#1A0500";
/** Fondo de la app: negro absoluto. */
export const FONDO = "#000000";
/** Superficies elevadas (nav, hojas). */
export const SUPERFICIE = "#0B0B0C";
/** Tarjetas. */
export const TARJETA = "#101012";
/** Tarjeta al pasar el ratón. */
export const TARJETA_HOVER = "#16161A";
/** Borde tenue. */
export const BORDE = "rgba(255,255,255,0.08)";
/** Borde con acento. */
export const BORDE_ACENTO = "rgba(255,61,0,0.45)";

/** Sombra de la SEÑAL (elemento principal de cada vista). */
export const SOMBRA_ACENTO = "0 0 44px -8px rgba(255,61,0,0.55)";
/** Sombra suave de tarjetas. */
export const SOMBRA_TARJETA = "0 16px 40px -20px rgba(0,0,0,0.9)";

/** Corte diagonal característico: esquina inferior-derecha
 *  «mordida» (px de mordida). Se usa con clip-path. */
export function corte(mordida = 14): string {
  return `polygon(0 0, 100% 0, 100% calc(100% - ${mordida}px), calc(100% - ${mordida}px) 100%, 0 100%)`;
}
/** Corte doble: mordida arriba-izquierda + abajo-derecha. */
export function corteDoble(mordida = 12): string {
  return `polygon(${mordida}px 0, 100% 0, 100% calc(100% - ${mordida}px), calc(100% - ${mordida}px) 100%, 0 100%, 0 ${mordida}px)`;
}
/** Paralelogramo completo (botones skew). */
export const PARALELOGRAMO = "polygon(10px 0, 100% 0, calc(100% - 10px) 100%, 0 100%)";

/** Franjas de peligro (hazard) en CSS puro. */
export const FRANJAS_PELIGRO =
  "repeating-linear-gradient(-45deg, rgba(255,61,0,0.22) 0 10px, transparent 10px 20px)";
/** Rejilla técnica de fondo (scanlines + diagonales). */
export const REJILLA_SENAL =
  "repeating-linear-gradient(-45deg, rgba(255,61,0,0.05) 0 2px, transparent 2px 26px)";
/** Degradado de la SEÑAL. */
export const DEGRADADO_SENAL = `linear-gradient(100deg, ${ACENTO_CLARO} 0%, ${ACENTO} 45%, ${ACENTO_OSCURO} 100%)`;

/** Tipografía display: itálica black apretada. */
export const DISPLAY = "italic 900";
