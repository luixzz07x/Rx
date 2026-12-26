"use client";

/* ============================================================
 * ANIMAX CLÁSICO · NÚCLEO VISUAL
 * ------------------------------------------------------------
 * Sistema de diseño del canal clásico:
 *   · Negro noche #060609 + carbón #101018
 *   · Amarillo ANIMAX #FFD400 (acento principal)
 *   · Rojo señal #FF3D5A (vivo/alertas)
 *   · Tipografía bold condensed, mayúsculas, tracking amplio
 * Todas las primitivas accesibles: focus-visible, aria, 44px táctil.
 * ============================================================ */

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

/* ── Tokens ── */
export const COLORES = {
  fondo: "#060609",
  panel: "#101018",
  panelAlto: "#16161f",
  acento: "#FFD400",
  acentoOscuro: "#8a6f00",
  vivo: "#FF3D5A",
  texto: "#f4f4f6",
  textoSuave: "#9d9daa",
  textoMuySuave: "#5f5f6b",
  verde: "#3ddc84",
} as const;

/** Scroll horizontal oculto (filas tipo Netflix). */
export const SCROLL_OCULTO = "[scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]{display:none}";

/* ── Botón base ── */
export function Boton({
  children,
  onClick,
  variante = "solido",
  tam = "md",
  className = "",
  etiqueta,
  deshabilitado,
  tipo = "button",
}: {
  children: ReactNode;
  onClick?: () => void;
  variante?: "solido" | "borde" | "fantasma" | "vivo";
  tam?: "sm" | "md" | "lg" | "icono";
  className?: string;
  etiqueta?: string;
  deshabilitado?: boolean;
  tipo?: "button" | "submit";
}) {
  const base =
    "inline-flex items-center justify-center gap-2 font-extrabold uppercase tracking-wide transition-all duration-150 select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFD400] focus-visible:ring-offset-2 focus-visible:ring-offset-[#060609] active:scale-[0.97] disabled:opacity-40 disabled:pointer-events-none";
  const tams = {
    sm: "h-9 px-3.5 text-[11px] rounded-lg",
    md: "h-11 px-5 text-xs rounded-xl",
    lg: "h-12 px-7 text-sm rounded-xl",
    icono: "h-10 w-10 rounded-full",
  } as const;
  const variantes = {
    solido:
      "bg-[#FFD400] text-[#141005] shadow-[0_2px_20px_-4px_rgba(255,212,0,0.5)] hover:bg-[#ffe14d] hover:shadow-[0_4px_28px_-4px_rgba(255,212,0,0.6)]",
    vivo: "bg-[#FF3D5A] text-white shadow-[0_2px_20px_-4px_rgba(255,61,90,0.5)] hover:bg-[#ff5c75]",
    borde:
      "border border-white/15 bg-white/[0.04] text-zinc-200 hover:border-[#FFD400]/60 hover:text-[#FFD400] hover:bg-[#FFD400]/[0.06]",
    fantasma: "text-zinc-400 hover:text-white hover:bg-white/[0.06]",
  } as const;
  return (
    <button
      type={tipo}
      onClick={onClick}
      aria-label={etiqueta}
      disabled={deshabilitado}
      className={`${base} ${tams[tam]} ${variantes[variante]} ${className}`}
    >
      {children}
    </button>
  );
}

/* ── Etiqueta / sello ── */
export function Sello({
  children,
  tono = "neutro",
  className = "",
}: {
  children: ReactNode;
  tono?: "acento" | "neutro" | "vivo" | "latino" | "sub" | "verde";
  className?: string;
}) {
  const tonos = {
    acento: "bg-[#FFD400] text-[#141005]",
    neutro: "bg-white/10 text-zinc-300",
    vivo: "bg-[#FF3D5A] text-white",
    latino: "bg-[#FFD400]/15 text-[#FFD400] border border-[#FFD400]/30",
    sub: "bg-sky-400/10 text-sky-300 border border-sky-400/25",
    verde: "bg-emerald-400/10 text-emerald-300 border border-emerald-400/25",
  } as const;
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[9px] font-black uppercase tracking-[0.14em] leading-none ${tonos[tono]} ${className}`}
    >
      {children}
    </span>
  );
}

/* ── Sección con título estilo canal ── */
export function Seccion({
  titulo,
  children,
  accion,
  className = "",
}: {
  titulo: string;
  children: ReactNode;
  accion?: ReactNode;
  className?: string;
}) {
  return (
    <section className={className} aria-label={titulo}>
      <div className="mb-3 flex items-end justify-between gap-3 px-0.5">
        <h2 className="flex items-center gap-2.5 text-[13px] font-black uppercase tracking-[0.22em] text-white sm:text-sm">
          {/* Barra lateral estilo bumper del canal */}
          <span className="inline-block h-4 w-1 rounded-full bg-[#FFD400]" aria-hidden />
          {titulo}
        </h2>
        {accion}
      </div>
      {children}
    </section>
  );
}

/* ── Fila horizontal con scroll (móvil táctil) ── */
export function Fila({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <div className={`flex gap-3 overflow-x-auto pb-1 ${SCROLL_OCULTO} snap-x ${className}`}>
      {children}
    </div>
  );
}

/* ── Imagen con degradado de carga y fallback ── */
export function Imagen({
  src,
  alt,
  className = "",
  redonda = false,
  prioridad = false,
}: {
  src?: string;
  alt: string;
  className?: string;
  redonda?: boolean;
  prioridad?: boolean;
}) {
  const [cargada, setCargada] = useState(false);
  const [falla, setFalla] = useState(false);
  /* REINTENTO automático (1 vez, 1.5 s): las imágenes que fallan al
   * primer intento (ruta fría del proxy, ráfaga de red, wifi malo)
   * se re-piden solas — el <img> nativo JAMÁS reintenta por sí solo. */
  const [intento, setIntento] = useState(0);
  const alFallar = useCallback(() => {
    if (intento < 1) {
      // reintento único diferido: cambia la URL (cache-buster) y el
      // <img> re-pide la imagen con la conexión ya caliente.
      setTimeout(() => {
        setCargada(false);
        setIntento((i) => i + 1);
      }, 1500);
    } else {
      setFalla(true);
    }
  }, [intento]);
  const srcSeguro =
    src && /^https?:\/\//.test(src)
      ? `/api/v1/imagen?url=${encodeURIComponent(src)}${intento ? `&r=${intento}` : ""}`
      : src;
  // FIX race de imágenes cacheadas: si el <img> terminó de cargar
  // ANTES de que React registrara el onLoad, el estado "cargada"
  // queda false y la imagen permanece invisible (opacity-0). Se
  // re-prueba con el propio elemento tras cada montaje/reintento.
  const imgRef = useRef<HTMLImageElement | null>(null);
  useEffect(() => {
    const el = imgRef.current;
    if (el && el.complete && el.naturalWidth > 0) {
      // diferido: patrón lint-safe (nunca setState síncrono en efecto)
      const t = setTimeout(() => setCargada(true), 0);
      return () => clearTimeout(t);
    }
    return undefined;
  }, [intento]);

  return (
    <div
      className={`relative overflow-hidden bg-[#14141c] ${redonda ? "rounded-full" : "rounded-xl"} ${className}`}
    >
      {!falla && srcSeguro ? (
         
        <img
          ref={imgRef}
          src={srcSeguro}
          alt={alt}
          // FIX Chrome: lazy + scroll horizontal (filas tipo carrusel)
          // NUNCA dispara la carga de las cards fuera de pantalla.
          // eager + decode async carga la fila entera (~18 imgs) sin
          // bloquear el hilo principal.
          loading="eager"
          fetchPriority={prioridad ? "high" : "auto"}
          decoding="async"
          referrerPolicy="no-referrer"
          onLoad={() => setCargada(true)}
          onError={() => { void alFallar(); }}
          className={`h-full w-full object-cover transition-opacity duration-500 ${cargada ? "opacity-100" : "opacity-0"}`}
        />
      ) : (
        <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#14141c] to-[#1c1c26]">
          <span className="text-[10px] font-black uppercase tracking-[0.2em] text-zinc-600">
            ANIMAX
          </span>
        </div>
      )}
      {!cargada && !falla && (
        <div className="absolute inset-0 animate-pulse bg-gradient-to-br from-[#14141c] via-[#191922] to-[#14141c]" aria-hidden />
      )}
    </div>
  );
}

/* ── Esqueletos de carga ── */
export function Esqueleto({ className = "" }: { className?: string }) {
  return (
    <div
      className={`animate-pulse rounded-xl bg-gradient-to-br from-[#12121a] via-[#181822] to-[#12121a] ${className}`}
      aria-hidden
    />
  );
}

export function EsqueletoFila({ n = 8, alto = "h-[225px]" }: { n?: number; alto?: string }) {
  return (
    <div className={`flex gap-3 overflow-hidden ${SCROLL_OCULTO}`} aria-hidden>
      {Array.from({ length: n }).map((_, i) => (
        <Esqueleto key={i} className={`w-[150px] shrink-0 ${alto}`} />
      ))}
    </div>
  );
}

/* ── Estados: vacío y error ── */
export function EstadoVacio({
  titulo,
  texto,
  accion,
  icono,
}: {
  titulo: string;
  texto?: string;
  accion?: ReactNode;
  icono?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-white/10 bg-white/[0.02] px-6 py-12 text-center">
      {icono && <div className="text-zinc-600">{icono}</div>}
      <p className="text-sm font-black uppercase tracking-[0.18em] text-zinc-300">{titulo}</p>
      {texto && <p className="max-w-sm text-xs leading-relaxed text-zinc-500">{texto}</p>}
      {accion}
    </div>
  );
}

export function EstadoError({
  titulo,
  texto,
  onReintentar,
}: {
  titulo: string;
  texto?: string;
  onReintentar?: () => void;
}) {
  return (
    <div
      role="alert"
      className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-[#FF3D5A]/20 bg-[#FF3D5A]/[0.04] px-6 py-12 text-center"
    >
      <p className="text-sm font-black uppercase tracking-[0.18em] text-[#FF3D5A]">{titulo}</p>
      {texto && <p className="max-w-sm text-xs leading-relaxed text-zinc-500">{texto}</p>}
      {onReintentar && (
        <Boton variante="borde" tam="sm" onClick={onReintentar}>
          Reintentar
        </Boton>
      )}
    </div>
  );
}

/* ── Spinner propio ── */
export function Giro({ tamano = 20, className = "" }: { tamano?: number; className?: string }) {
  return (
    <svg
      width={tamano}
      height={tamano}
      viewBox="0 0 24 24"
      className={`animate-spin ${className}`}
      aria-label="Cargando"
      role="status"
    >
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="3" strokeOpacity="0.2" fill="none" />
      <path d="M21 12 A9 9 0 0 0 12 3" stroke="currentColor" strokeWidth="3" strokeLinecap="round" fill="none" />
    </svg>
  );
}

/* ── Indicador en vivo (puntito que late) ── */
export function Latido({ tono = "verde" }: { tono?: "verde" | "acento" | "vivo" }) {
  const color = tono === "verde" ? "bg-emerald-400" : tono === "acento" ? "bg-[#FFD400]" : "bg-[#FF3D5A]";
  return (
    <span className="relative flex h-2 w-2" aria-hidden>
      <span className={`absolute inline-flex h-full w-full animate-ping rounded-full ${color} opacity-60`} />
      <span className={`relative inline-flex h-2 w-2 rounded-full ${color}`} />
    </span>
  );
}

/* ── Chip de categoría ── */
export function Chip({
  children,
  onClick,
  activo = false,
  icono,
}: {
  children: ReactNode;
  onClick?: () => void;
  activo?: boolean;
  icono?: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex h-10 shrink-0 items-center gap-2 rounded-full border px-4 text-[11px] font-black uppercase tracking-[0.14em] transition-all active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFD400] ${
        activo
          ? "border-[#FFD400] bg-[#FFD400] text-[#141005]"
          : "border-white/12 bg-white/[0.04] text-zinc-300 hover:border-white/30 hover:text-white"
      }`}
    >
      {icono}
      {children}
    </button>
  );
}

/* ── Desplazamiento automático de fila (flechas en desktop) ── */
export function FilaConFlechas({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [inicio, setInicio] = useState(true);
  const [fin, setFin] = useState(false);

  const medir = () => {
    const el = ref.current;
    if (!el) return;
    setInicio(el.scrollLeft < 8);
    setFin(el.scrollLeft + el.clientWidth >= el.scrollWidth - 8);
  };

  useEffect(() => {
    medir();
    const el = ref.current;
    if (!el) return;
    el.addEventListener("scroll", medir, { passive: true });
    window.addEventListener("resize", medir);
    return () => {
      el.removeEventListener("scroll", medir);
      window.removeEventListener("resize", medir);
    };
  }, [children]);

  const mover = (dir: 1 | -1) => {
    const el = ref.current;
    if (!el) return;
    el.scrollBy({ left: dir * Math.max(320, el.clientWidth * 0.8), behavior: "smooth" });
  };

  return (
    <div className="group/fila relative">
      <div ref={ref} className={`flex gap-3 overflow-x-auto pb-1 ${SCROLL_OCULTO} snap-x`}>
        {children}
      </div>
      {!inicio && (
        <button
          type="button"
          aria-label="Desplazar a la izquierda"
          onClick={() => mover(-1)}
          className="absolute left-0 top-1/2 z-10 hidden h-11 w-11 -translate-x-2 -translate-y-1/2 items-center justify-center rounded-full border border-white/10 bg-[#060609]/90 text-white opacity-0 backdrop-blur transition-all hover:border-[#FFD400]/50 hover:text-[#FFD400] group-hover/fila:opacity-100 sm:flex"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M15 5 L8 12 L15 19" />
          </svg>
        </button>
      )}
      {!fin && (
        <button
          type="button"
          aria-label="Desplazar a la derecha"
          onClick={() => mover(1)}
          className="absolute right-0 top-1/2 z-10 hidden h-11 w-11 -translate-y-1/2 translate-x-2 items-center justify-center rounded-full border border-white/10 bg-[#060609]/90 text-white opacity-0 backdrop-blur transition-all hover:border-[#FFD400]/50 hover:text-[#FFD400] group-hover/fila:opacity-100 sm:flex"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M9 5 L16 12 L9 19" />
          </svg>
        </button>
      )}
    </div>
  );
}

/* ── Botón circular pequeño (acciones de sección) ── */
export function BotonCircularX({
  children,
  onClick,
  etiqueta,
}: {
  children: ReactNode;
  onClick?: () => void;
  etiqueta?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={etiqueta}
      title={etiqueta}
      className="flex h-8 w-8 items-center justify-center rounded-full border border-white/10 text-zinc-500 transition-all hover:border-[#FF3D5A]/50 hover:text-[#FF3D5A] active:scale-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFD400]"
    >
      {children}
    </button>
  );
}

/* ── Cinta de texto estilo TV (marquee) ── */
export function CintaTV({ texto }: { texto: string }) {
  return (
    <div className="relative overflow-hidden border-y border-[#FFD400]/25 bg-[#FFD400]/[0.06] py-1.5" aria-hidden>
      <div className="flex whitespace-nowrap" style={{ animation: "cinta 22s linear infinite" }}>
        <span className="pr-8 text-[10px] font-black uppercase tracking-[0.3em] text-[#FFD400]/90">{texto}</span>
        <span className="pr-8 text-[10px] font-black uppercase tracking-[0.3em] text-[#FFD400]/90">{texto}</span>
        <span className="pr-8 text-[10px] font-black uppercase tracking-[0.3em] text-[#FFD400]/90">{texto}</span>
      </div>
    </div>
  );
}

/* ── Botón circular (acciones flotantes) ── */
export function BotonCircular({
  children,
  onClick,
  etiqueta,
  variante = "superficie",
}: {
  children: ReactNode;
  onClick?: () => void;
  etiqueta?: string;
  variante?: "superficie" | "acento";
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={etiqueta}
      title={etiqueta}
      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full border transition-all active:scale-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFD400] ${
        variante === "acento"
          ? "border-transparent bg-[#FFD400] text-[#141005] hover:bg-[#ffe14d]"
          : "border-white/10 bg-[#101018] text-zinc-300 hover:border-[#FFD400]/50 hover:text-[#FFD400]"
      }`}
    >
      {children}
    </button>
  );
}

/* ── Hoja inferior (bottom sheet móvil / diálogo desktop) ── */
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
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCerrar();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [abierta, onCerrar]);

  if (!abierta) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center">
      <button
        type="button"
        aria-label="Cerrar"
        onClick={onCerrar}
        className="absolute inset-0 bg-black/70 backdrop-blur-sm"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={titulo}
        className="relative max-h-[82vh] w-full overflow-hidden rounded-t-3xl border border-white/10 bg-[#0c0c12] shadow-2xl sm:max-w-lg sm:rounded-3xl"
        style={{ paddingBottom: "max(0.5rem, env(safe-area-inset-bottom))" }}
      >
        {/* Asa de arrastre (móvil) */}
        <div className="flex justify-center pt-2.5 sm:hidden" aria-hidden>
          <span className="h-1 w-10 rounded-full bg-white/20" />
        </div>
        <div className="flex items-start gap-3 px-5 pt-3 pb-3">
          {icono && (
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#FFD400]/12 text-[#FFD400]">
              {icono}
            </span>
          )}
          <div className="min-w-0 flex-1">
            <p className="text-sm font-black uppercase tracking-[0.14em] text-white">{titulo}</p>
            {subtitulo && <p className="mt-0.5 truncate text-[11px] text-zinc-500">{subtitulo}</p>}
          </div>
          <button
            type="button"
            onClick={onCerrar}
            aria-label="Cerrar hoja"
            className="flex h-8 w-8 items-center justify-center rounded-full text-zinc-500 transition-colors hover:bg-white/10 hover:text-white"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden>
              <path d="M6 6 L18 18 M18 6 L6 18" />
            </svg>
          </button>
        </div>
        <div className="max-h-[64vh] overflow-y-auto px-5 pb-4">{children}</div>
      </div>
    </div>
  );
}
