"use client";

import { useState, type ImgHTMLAttributes } from "react";
import { urlImagen, PORTADA_PLACEHOLDER } from "./imagenes";

interface Props extends Omit<ImgHTMLAttributes<HTMLImageElement>, "src" | "alt"> {
  /** URL de la portada (directa o externa; se envuelve en el proxy). */
  src: string | null | undefined;
  alt: string;
  /** false = NO envolver en el proxy (para URLs ya locales). */
  proxy?: boolean;
}

/** <img> de portada con FALLBACK: si la imagen externa falla (hotlink
 *  bloqueado, 404, CDN caído) cambia sola al placeholder ANIMAX en vez
 *  de dejar la clásica imagen rota del navegador. */
export function ImgPortada({ src, alt, className, proxy = true, ...resto }: Props) {
  const inicial = (proxy ? urlImagen(src) : (src ?? "")) || PORTADA_PLACEHOLDER;
  const [url, setUrl] = useState(inicial);
  // Si la misma tarjeta se reutiliza con otra portada, re-sincroniza
  // sin efectos (patrón de ajuste de estado durante el render).
  const [montadaCon, setMontadaCon] = useState(inicial);
  if (montadaCon !== inicial) {
    setMontadaCon(inicial);
    setUrl(inicial);
  }
  return (
    <img
      {...resto}
      src={url}
      alt={alt}
      className={className}
      onError={() => {
        setUrl((actual) =>
          actual === PORTADA_PLACEHOLDER ? actual : PORTADA_PLACEHOLDER
        );
      }}
    />
  );
}
