"use client";

/* ============================================================
 * ANIMAX CLÁSICO v11 · «LA SEÑAL» · NÚCLEO DE PIEZAS
 * ------------------------------------------------------------
 * Sistema de piezas reconstruido desde cero:
 * cortes en diagonal, paralelogramos, franjas de peligro,
 * itálica black. Nada de pastillas redondas: esto es TV pirata.
 * ============================================================ */

import { type ButtonHTMLAttributes, type ReactNode, useEffect, useRef } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { IconoX } from "./iconos";
import {
  ACENTO,
  BORDE,
  DEGRADADO_SENAL,
  FRANJAS_PELIGRO,
  PARALELOGRAMO,
  REJILLA_SENAL,
  SOMBRA_ACENTO,
  SOMBRA_TARJETA,
  SOBRE_ACENTO,
  TARJETA,
  TARJETA_HOVER,
  corte,
} from "./estilo";

export const SCROLL_SENAL =
  "scrollbar-width:thin;scrollbar-color:#FF3D00 #111;" as unknown as undefined;
export const SCROLL_OCULTO =
  "[-ms-overflow-style:none][scrollbar-width:none][&::-webkit-scrollbar]:hidden";

/* ── Botón paralelogramo (el botón ANIMAX) ─────────────── */

interface PropsBotonAng extends ButtonHTMLAttributes<HTMLButtonElement> {
  variante?: "senal" | "superficie" | "fantasma";
  tam?: "sm" | "md" | "lg";
}

export function BotonAng({
  variante = "superficie",
  tam = "md",
  className = "",
  children,
  ...resto
}: PropsBotonAng) {
  const base =
    "relative inline-flex select-none items-center justify-center gap-1.5 font-black uppercase italic tracking-tight transition-all duration-150 active:translate-y-px focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF3D00] disabled:pointer-events-none disabled:opacity-40";
  /* v17 · PEDIDO DE SOFIA («los botones del reproductor son muy
   * grandes»): tallas más compactas en toda la app. */
  const tams = {
    sm: "h-7 px-3 text-[10px]",
    md: "h-9 px-4 text-[11px]",
    lg: "h-10 px-5 text-xs",
  }[tam];
  const variantes = {
    senal:
      "text-[#1A0500] shadow-[0_10px_30px_-10px_rgba(255,61,0,0.7)] hover:brightness-110 hover:-translate-y-0.5",
    superficie: `border ${"border-white/10"} bg-[#101012] text-zinc-200 hover:bg-[#16161A] hover:border-[#FF3D00]/50 hover:text-white`,
    fantasma: "text-zinc-400 hover:text-[#FF3D00]",
  }[variante];
  const estilo =
    variante === "senal"
      ? { clipPath: PARALELOGRAMO, background: DEGRADADO_SENAL }
      : variante === "superficie"
        ? { clipPath: PARALELOGRAMO }
        : undefined;
  return (
    <button type="button" className={`${base} ${tams} ${variantes} ${className}`} style={estilo} {...resto}>
      {children}
    </button>
  );
}

/* ── Botón cuadrado con corte (iconos) ────────────────── */

export function BotonCorte({
  etiqueta,
  className = "",
  children,
  ...resto
}: ButtonHTMLAttributes<HTMLButtonElement> & { etiqueta?: string }) {
  return (
    <button
      type="button"
      aria-label={etiqueta}
      title={etiqueta}
      className={`group relative flex h-10 w-10 items-center justify-center bg-[#101012] text-zinc-300 transition-all duration-150 hover:bg-[#16161A] hover:text-[#FF3D00] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF3D00] active:translate-y-px ${className}`}
      style={{ clipPath: corte(10) }}
      {...resto}
    >
      {children}
    </button>
  );
}

/* ── Sello angular (idioma, estado) ───────────────────── */

export function Sello({
  children,
  tono = "senal",
  className = "",
}: {
  children: ReactNode;
  tono?: "senal" | "negro" | "borde" | "verde" | "rojo";
  className?: string;
}) {
  const tonos = {
    senal: "bg-[#FF3D00] text-[#1A0500]",
    negro: "bg-black/85 text-[#FF8A4D] border border-[#FF3D00]/40",
    borde: "border border-white/15 text-zinc-300 bg-black/50",
    verde: "bg-emerald-500/90 text-black",
    rojo: "bg-red-600 text-white",
  }[tono];
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 text-[10px] font-black uppercase italic tracking-wider ${tonos} ${className}`}
      style={{ clipPath: corte(7) }}
    >
      {children}
    </span>
  );
}

/* ── Tarjeta con corte + rejilla ──────────────────────── */

export function Tarjeta({
  children,
  className = "",
  hover = true,
  onClick,
}: {
  children: ReactNode;
  className?: string;
  hover?: boolean;
  onClick?: () => void;
}) {
  return (
    <div
      onClick={onClick}
      className={`relative border ${"border-white/8"} bg-[#101012] transition-colors duration-200 ${
        hover ? "hover:border-[#FF3D00]/50 hover:bg-[#141418]" : ""
      } ${className}`}
      style={{ clipPath: corte(16), boxShadow: SOMBRA_TARJETA }}
      role={onClick ? "button" : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={
        onClick
          ? (e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onClick();
              }
            }
          : undefined
      }
    >
      {children}
    </div>
  );
}

/* ── Cabecera de sección con franjas ──────────────────── */

export function Seccion({
  titulo,
  subtitulo,
  accion,
  children,
  className = "",
}: {
  titulo: string;
  subtitulo?: string;
  accion?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`space-y-3 ${className}`}>
      <div className="flex items-end justify-between gap-3">
        <div className="flex items-center gap-3">
          {/* franja de peligro lateral */}
          <span
            aria-hidden
            className="h-7 w-2.5 shrink-0 -skew-x-12"
            style={{ background: FRANJAS_PELIGRO, borderLeft: "3px solid #FF3D00" }}
          />
          <div>
            <h2
              className="text-lg font-black uppercase italic leading-none tracking-tight text-white sm:text-xl"
              style={{ textShadow: "1.5px 1.5px 0 rgba(255,61,0,0.35)" }}
            >
              {titulo}
            </h2>
            {subtitulo && (
              <p className="mt-1 text-[11px] font-semibold uppercase tracking-widest text-zinc-500">
                {subtitulo}
              </p>
            )}
          </div>
        </div>
        {accion}
      </div>
      {children}
    </section>
  );
}

/* ── Fila horizontal con scroll ───────────────────────── */

export function FilaLocal({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={`flex gap-2.5 overflow-x-auto pb-2 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${className}`}
    >
      {children}
    </div>
  );
}

/* ── Imagen con fade y esqueleto ──────────────────────── */

export function Imagen({
  src,
  alt,
  className = "",
  cargando = "skeleton",
}: {
  src?: string;
  alt: string;
  className?: string;
  cargando?: "skeleton" | "transparent";
}) {
  const ref = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const img = ref.current;
    if (img && img.complete && img.naturalWidth === 0) {
      img.style.opacity = "0";
    }
  }, [src]);
  if (!src) {
    return (
      <div
        className={`${className} ${cargando === "skeleton" ? "animate-pulse bg-[#141418]" : ""}`}
        style={{ background: REJILLA_SENAL }}
        aria-label={alt}
        role="img"
      />
    );
  }
  return (
     
    <img
      ref={ref}
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      className={`${className} object-cover transition-opacity duration-500`}
      onError={(e) => {
        (e.currentTarget as HTMLImageElement).style.opacity = "0";
      }}
      onLoad={(e) => {
        (e.currentTarget as HTMLImageElement).style.opacity = "1";
      }}
      style={{ opacity: 0 }}
    />
  );
}

/* ── Esqueletos de carga ──────────────────────────────── */

export function EsqueletoPelicula() {
  return (
    <div className="w-[132px] shrink-0 space-y-2 sm:w-[156px]">
      <div className="aspect-[2/3] animate-pulse bg-[#141418]" style={{ clipPath: corte(14) }} />
      <div className="h-3 w-4/5 animate-pulse bg-[#141418]" />
    </div>
  );
}

export function EsqueletoFila({ n = 6 }: { n?: number }) {
  return (
    <div className="flex gap-3 overflow-hidden">
      {Array.from({ length: n }).map((_, i) => (
        <EsqueletoPelicula key={i} />
      ))}
    </div>
  );
}

export function EsqueletoLineas({ n = 3 }: { n?: number }) {
  return (
    <div className="space-y-2.5">
      {Array.from({ length: n }).map((_, i) => (
        <div
          key={i}
          className="h-4 animate-pulse bg-[#141418]"
          style={{ clipPath: corte(8), width: `${92 - i * 18}%` }}
        />
      ))}
    </div>
  );
}

/* ── Estado vacío / error ─────────────────────────────── */

export function EstadoVacio({
  icono,
  titulo,
  texto,
  accion,
}: {
  icono?: ReactNode;
  titulo: string;
  texto?: string;
  accion?: ReactNode;
}) {
  return (
    <div
      className="flex flex-col items-center justify-center gap-4 border border-white/8 bg-[#0B0B0C] px-6 py-14 text-center"
      style={{ clipPath: corte(22) }}
    >
      {icono && (
        <span
          className="flex h-16 w-16 items-center justify-center text-[#FF3D00]"
          style={{ background: REJILLA_SENAL, clipPath: corte(18) }}
        >
          {icono}
        </span>
      )}
      <div className="max-w-sm space-y-1.5">
        <p className="text-base font-black uppercase italic tracking-tight text-white">{titulo}</p>
        {texto && <p className="text-xs font-medium leading-relaxed text-zinc-500">{texto}</p>}
      </div>
      {accion}
    </div>
  );
}

/* ── Barra de progreso con corte ──────────────────────── */

export function BarraSenal({ valor, className = "" }: { valor: number; className?: string }) {
  const v = Math.max(0, Math.min(1, valor));
  return (
    <div className={`h-1.5 w-full overflow-hidden bg-white/8 ${className}`} style={{ clipPath: corte(6) }}>
      <div
        className="h-full transition-[width] duration-300"
        style={{ width: `${v * 100}%`, background: DEGRADADO_SENAL }}
      />
    </div>
  );
}

/* ── Hoja inferior (sheets) ───────────────────────────── */

export function HojaInferior({
  abierta,
  onCerrar,
  titulo,
  subtitulo,
  icono,
  children,
}: {
  abierta: boolean;
  onCerrar: () => void;
  titulo: string;
  subtitulo?: string;
  icono?: ReactNode;
  children: ReactNode;
}) {
  useEffect(() => {
    if (!abierta) return;
    const alEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCerrar();
    };
    window.addEventListener("keydown", alEscape);
    return () => window.removeEventListener("keydown", alEscape);
  }, [abierta, onCerrar]);

  return (
    <AnimatePresence>
      {abierta && (
        <>
          <motion.div
            key="velo"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="fixed inset-0 z-50 bg-black/75 backdrop-blur-[2px]"
            onClick={onCerrar}
            aria-hidden
          />
          <motion.div
            key="hoja"
            role="dialog"
            aria-modal="true"
            aria-label={titulo}
            initial={{ y: "100%" }}
            animate={{ y: 0 }}
            exit={{ y: "100%" }}
            transition={{ type: "spring", damping: 32, stiffness: 360 }}
            className="fixed inset-x-0 bottom-0 z-50 mx-auto w-full max-w-2xl border-t-2 border-[#FF3D00] bg-[#0B0B0C] shadow-[0_-20px_60px_-20px_rgba(255,61,0,0.35)]"
            style={{ paddingBottom: "max(1rem, env(safe-area-inset-bottom))" }}
            drag="y"
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0, bottom: 0.6 }}
            onDragEnd={(_, info) => {
              if (info.offset.y > 110 || info.velocity.y > 550) onCerrar();
            }}
          >
            {/* asa */}
            <div className="flex justify-center pt-2.5" aria-hidden>
              <span className="h-1 w-12 -skew-x-12 bg-white/20" />
            </div>
            <div className="flex items-center gap-3 px-5 pb-3 pt-3">
              {icono && (
                <span className="text-[#FF3D00]" aria-hidden>
                  {icono}
                </span>
              )}
              <div className="min-w-0 flex-1">
                <h3 className="truncate text-base font-black uppercase italic tracking-tight text-white">
                  {titulo}
                </h3>
                {subtitulo && (
                  <p className="truncate text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                    {subtitulo}
                  </p>
                )}
              </div>
              <BotonCorte etiqueta="Cerrar" onClick={onCerrar} className="h-9 w-9">
                <IconoX tamano={16} />
              </BotonCorte>
            </div>
            {/* franja de peligro */}
            <div className="h-1 w-full" style={{ background: FRANJAS_PELIGRO }} aria-hidden />
            <div className="max-h-[62vh] overflow-y-auto px-5 py-4">{children}</div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}

/* ── Anillo de puntuación ─────────────────────────────── */

export function AnilloSenal({ valor }: { valor: number }) {
  const v = Math.max(0, Math.min(100, valor));
  const angulo = Math.round((v / 100) * 360);
  return (
    <div
      className="relative flex h-11 w-11 items-center justify-center"
      style={{
        background: `conic-gradient(#FF3D00 ${angulo}deg, rgba(255,255,255,0.08) ${angulo}deg)`,
        clipPath: corte(12),
      }}
      aria-label={`Puntuación ${v} de 100`}
    >
      <span className="flex h-[34px] w-[34px] items-center justify-center bg-black text-xs font-black italic text-white">
        {Math.round(v)}
      </span>
    </div>
  );
}

/* ── Etiqueta técnica (mono) ──────────────────────────── */

export function EtiquetaTecnica({ children }: { children: ReactNode }) {
  return (
    <span className="font-mono text-[10px] font-bold uppercase tracking-[0.18em] text-[#FF8A4D]">
      {children}
    </span>
  );
}

/** Sombra de acento exportada para piezas externas. */
export const SOMBRA = SOMBRA_ACENTO;
/** Colores base para piezas externas. */
export const COLORES = { ACENTO, SOBRE_ACENTO, TARJETA, TARJETA_HOVER, BORDE };
