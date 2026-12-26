"use client";

/* ============================================================
 * ANIMAX CLÁSICO · HOJA DE IDIOMA (el megaplugin, cara visible)
 * El pool entero del UltraSearch se presenta como UN servidor
 * por idioma: Latino o Sub. Detrás compiten cientos de fuentes.
 * ============================================================ */

import { IconoIdioma, IconoServidor, IconoCheque, IconoChispa } from "./iconos";
import { HojaInferior, Sello } from "./nucleo";

export type IdiomaServidor = "latino" | "sub";

export interface OpcionIdioma {
  idioma: IdiomaServidor;
  vivos: number;
  ms?: number;
}

export function etiquetaUltraSearch(idioma: string | undefined): string {
  return idioma === "latino" ? "Servidor UltraSearch Latino" : "Servidor UltraSearch Sub";
}

function TarjetaIdioma({
  opcion,
  activo,
  disponible,
  onElegir,
}: {
  opcion: OpcionIdioma;
  activo: boolean;
  disponible: boolean;
  onElegir: () => void;
}) {
  const esLatino = opcion.idioma === "latino";
  return (
    <button
      type="button"
      onClick={disponible ? onElegir : undefined}
      disabled={!disponible}
      aria-label={
        esLatino
          ? `Reproducir en español latino${disponible ? "" : " (no disponible ahora)"}`
          : `Reproducir subtitulado${disponible ? "" : " (no disponible ahora)"}`
      }
      className={`flex w-full items-center gap-4 rounded-2xl border p-4 text-left transition-all active:scale-[0.99] ${
        activo
          ? "border-[#FFD400]/70 bg-[#FFD400]/[0.08]"
          : disponible
            ? "border-white/[0.08] bg-[#101018] hover:border-[#FFD400]/40 hover:bg-[#14141c]"
            : "border-white/5 bg-[#101018] opacity-50"
      }`}
    >
      <span
        className={`flex h-14 w-14 shrink-0 items-center justify-center rounded-full ${
          activo
            ? "bg-[#FFD400] text-[#141005] shadow-[0_8px_28px_-8px_rgba(255,212,0,0.7)]"
            : esLatino
              ? "bg-[#FFD400]/12 text-[#FFD400]"
              : "bg-white/8 text-zinc-300"
        }`}
      >
        {esLatino ? <IconoIdioma tamano={26} /> : <IconoServidor tamano={24} />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-black uppercase tracking-wide text-white">
            UltraSearch {esLatino ? "Latino" : "Sub"}
          </span>
          {activo && <Sello tono="acento">En uso</Sello>}
        </span>
        <span className="mt-0.5 block text-[11px] font-medium text-zinc-500">
          {esLatino ? "Doblaje español latino" : "Japonés con subtítulos"}
          {disponible ? "" : " · no disponible ahora mismo"}
        </span>
      </span>
      {activo && (
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#FFD400]/15 text-[#FFD400]">
          <IconoCheque tamano={18} />
        </span>
      )}
    </button>
  );
}

export function HojaServidores({
  abierta,
  onCerrar,
  opciones,
  idiomaActivo,
  onElegir,
  episodio,
  tituloAnime,
}: {
  abierta: boolean;
  onCerrar: () => void;
  opciones: OpcionIdioma[];
  idiomaActivo: IdiomaServidor | null;
  onElegir: (idioma: IdiomaServidor) => void;
  episodio: number;
  tituloAnime: string;
}) {
  return (
    <HojaInferior
      abierta={abierta}
      onCerrar={onCerrar}
      titulo="Idioma del servidor"
      subtitulo={`${tituloAnime} · Episodio ${episodio}`}
      icono={<IconoIdioma tamano={24} />}
    >
      <div className="space-y-5 pb-2">
        <section className="space-y-2.5" aria-label="Idiomas disponibles">
          {opciones.map((o) => (
            <TarjetaIdioma
              key={o.idioma}
              opcion={o}
              activo={idiomaActivo === o.idioma}
              disponible={o.vivos > 0}
              onElegir={() => onElegir(o.idioma)}
            />
          ))}
        </section>

        <p className="rounded-2xl border border-white/[0.06] bg-[#101018] p-4 text-[11px] leading-relaxed text-zinc-500">
          <IconoChispa tamano={12} className="mr-1 inline text-[#FFD400]" />
          <b className="text-zinc-300">UltraSearch</b> reúne cientos de fuentes en un solo
          servidor por idioma: todas compiten a la vez y la más rápida gana. Si una cae a mitad
          de episodio, el respaldo entra solo — <b className="text-zinc-300">tú no tienes que
          hacer nada</b>.
        </p>
      </div>
    </HojaInferior>
  );
}
