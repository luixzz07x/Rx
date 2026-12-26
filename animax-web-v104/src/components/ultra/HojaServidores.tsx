"use client";

/* ============================================================
 * ANIMAX ULTRA · HOJA DE IDIOMA (el MEGAPLUGIN, cara visible)
 * ------------------------------------------------------------
 * El usuario JAMÁS ve los servidores crudos (YourUpload,
 * Mp4Upload, StreamTape…) ni CUÁNTAS fuentes hay detrás:
 * el pool entero del UltraSearch — cientos o miles de fuentes —
 * se presenta como UN solo servidor por idioma:
 *
 *   · Servidor UltraSearch Latino   (doblaje español latino)
 *   · Servidor UltraSearch Sub      (japonés subtitulado)
 *
 * Detrás de cada tarjeta compiten TODAS las fuentes a la vez
 * (motor de carrera + failover automático): si una muere, el
 * usuario ni se entera — el respaldo ya está reproduciendo.
 * ============================================================ */

import { IconoIdioma, IconoServidor, IconoCheque, IconoChispa } from "./iconos";
import { HojaInferior, Sello } from "./nucleo";

export type IdiomaServidor = "latino" | "sub";

export interface OpcionIdioma {
  idioma: IdiomaServidor;
  /** Fuentes vivas ahora mismo en ese idioma (uso INTERNO: nunca
   *  se muestra al usuario — no se puede saber cuántas hay). */
  vivos: number;
  /** Latencia del mejor servidor del idioma (ms). */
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
  /* v17 · REGLA DE SOFIA: nunca «no disponible». Si el idioma no
   * tiene rutas vivas AHORA, el botón sigue activo: elegirlo lanza
   * la CAZA EN TODO INTERNET (el enjambre lo busca en ~200 domi-
   * nios). El usuario siempre tiene salida. */
  return (
    <button
      type="button"
      onClick={onElegir}
      aria-label={
        esLatino
          ? `Reproducir en español latino${disponible ? "" : " (se busca en todo Internet)"}`
          : `Reproducir subtitulado${disponible ? "" : " (se busca en todo Internet)"}`
      }
      className={`flex w-full items-center gap-4 rounded-2xl border p-4 text-left transition-all active:scale-[0.99] ${
        activo
          ? "border-[#FF4D00]/60 bg-[#FF4D00]/10"
          : "border-white/8 bg-[#16161C] hover:border-[#FF4D00]/35 hover:bg-[#191921]"
      }`}
    >
      <span
        className={`flex h-14 w-14 shrink-0 items-center justify-center rounded-full ${
          activo
            ? "bg-gradient-to-br from-[#FF7A1A] to-[#E03D00] text-[#200A00] shadow-[0_8px_28px_-8px_#FF4D00AA]"
            : esLatino
              ? "bg-[#FF4D00]/12 text-[#FF4D00]"
              : "bg-white/8 text-zinc-300"
        }`}
      >
        {esLatino ? <IconoIdioma tamano={26} /> : <IconoServidor tamano={24} />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-black text-white">
            Servidor UltraSearch {esLatino ? "Latino" : "Sub"}
          </span>
          {activo && <Sello tono="senal">En uso</Sello>}
        </span>
        <span className="mt-0.5 block text-[11px] font-medium text-zinc-500">
          {esLatino ? "Doblaje español latino" : "Japonés con subtítulos"}
          {disponible ? "" : " · el enjambre lo busca en toda la red"}
        </span>
      </span>
      {activo && (
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#FF4D00]/15 text-[#FF4D00]">
          <IconoCheque tamano={18} strokeWidth={2.6} />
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
  /** Opciones de idioma disponibles para este episodio. */
  opciones: OpcionIdioma[];
  /** Idioma que se está reproduciendo ahora. */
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
      icono={<IconoIdioma tamano={26} />}
    >
      <div className="space-y-6 pb-2">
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

        <p className="rounded-2xl border border-white/5 bg-[#121217] p-4 text-[11px] leading-relaxed text-zinc-500">
          <IconoChispa tamano={12} className="mr-1 inline text-[#FF4D00]" />
          <b className="text-zinc-300">UltraSearch</b> reúne cientos de fuentes en un solo
          servidor por idioma: todas compiten a la vez y la más rápida gana. Si una cae
          a mitad de episodio, el respaldo entra solo — <b className="text-zinc-300">tú
          no tienes que hacer nada</b>.
        </p>
      </div>
    </HojaInferior>
  );
}
