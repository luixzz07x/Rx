// Helpers de URLs del frontend ANIMAX

/** Envuelve una portada externa en el proxy de imágenes (evita el
 *  bloqueo anti-hotlinking de Cloudflare de las fuentes). */
export function urlImagen(portada: string | null | undefined): string {
  if (!portada) return "";
  if (!/^https?:\/\//i.test(portada)) return portada;
  return `/api/v1/imagen?url=${encodeURIComponent(portada)}`;
}

/** Placeholder SVG oscuro para tarjetas sin portada. */
export const PORTADA_PLACEHOLDER =
  "data:image/svg+xml;charset=utf-8," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="260" height="370" viewBox="0 0 260 370"><rect width="260" height="370" fill="#18181b"/><text x="50%" y="50%" fill="#3f3f46" font-family="sans-serif" font-size="16" text-anchor="middle">ANIMAX</text></svg>`
  );
