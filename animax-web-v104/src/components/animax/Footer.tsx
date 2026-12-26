"use client";

import { useEffect, useState } from "react";
import { ES_DEV, navegar } from "./api";

/* ============================================================
 * FOOTER — siempre pegado abajo (mt-auto en el layout raíz).
 * Incluye el panel de DESCARGAS directas (código web completo y
 * despliegue Render/VPS): todo se sirve desde esta misma web.
 * Muestra además el ESTADO EN VIVO de las fuentes: activas,
 * en espera (se activan solas al ser alcanzables) y caídas.
 * ============================================================ */

const ENLACES: { etiqueta: string; hash: string }[] = [
  { etiqueta: "Inicio", hash: "/" },
  { etiqueta: "Latino", hash: "/latino" },
  { etiqueta: "Subtitulado", hash: "/sub" },
  { etiqueta: "Películas", hash: "/peliculas" },
  { etiqueta: "Últimos episodios", hash: "/ultimos" },
  { etiqueta: "Descargas", hash: "/descargas" },
];

interface SaludResumen {
  ok: number;
  espera: number;
  caidas: number;
  nombresOk: string[];
}

/** Indicador en vivo de fuentes (se carga una vez al montar). */
function EstadoFuentes() {
  const [salud, setSalud] = useState<SaludResumen | null>(null);
  useEffect(() => {
    let vivo = true;
    fetch("/api/v1/salud")
      .then((r) => r.json())
      .then((d) => {
        if (!vivo || !d?.ok) return;
        const fuentes: { fuente: string; estado: string }[] = d.data?.fuentes ?? [];
        setSalud({
          ok: fuentes.filter((f) => f.estado === "ok" || f.estado === "lenta").length,
          espera: fuentes.filter((f) => f.estado === "espera").length,
          caidas: fuentes.filter((f) => f.estado === "caida").length,
          nombresOk: fuentes.filter((f) => f.estado === "ok" || f.estado === "lenta").map((f) => f.fuente),
        });
      })
      .catch(() => {});
    return () => {
      vivo = false;
    };
  }, []);

  if (!salud) return null;
  return (
    <p className="text-center text-[11px] leading-relaxed text-zinc-500 sm:text-left">
      <span className="font-mono text-emerald-500">{salud.ok} fuentes activas</span>
      {" · "}
      <span className="font-mono text-amber-500">
        {salud.espera} en espera{salud.espera > 0 ? " (se activan solas)" : ""}
      </span>
      {salud.caidas > 0 && (
        <>
          {" · "}
          <span className="font-mono text-red-500">{salud.caidas} caídas</span>
        </>
      )}
      {salud.nombresOk.length > 0 && (
        <span
          className="mx-auto mt-1 block max-w-[280px] truncate text-zinc-600 sm:mx-0 sm:max-w-md"
          title={salud.nombresOk.join(", ")}
        >
          {salud.nombresOk.join(" · ")}
        </span>
      )}
    </p>
  );
}

export function Footer() {
  return (
    <footer className="mt-auto border-t border-zinc-800 bg-zinc-950 pb-[env(safe-area-inset-bottom)]">
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        <div className="flex flex-col items-center gap-6 sm:flex-row sm:justify-between">
          <div className="text-center sm:text-left">
            <p className="text-sm font-black tracking-widest text-red-600">ANIMAX</p>
            <p className="mt-1 max-w-md text-xs leading-relaxed text-zinc-500">
              Agregador privado · hecho con ♥ para ver anime sin publicidad
            </p>
            <div className="mt-2">
              <EstadoFuentes />
            </div>
          </div>
          <nav aria-label="Enlaces del pie de página">
            <ul className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2">
              {ENLACES.map((enlace) => (
                <li key={enlace.hash}>
                  <a
                    href={`#${enlace.hash}`}
                    onClick={(e) => {
                      e.preventDefault();
                      navegar(enlace.hash);
                    }}
                    className="inline-flex h-11 items-center whitespace-nowrap text-xs font-medium text-zinc-400 transition-colors hover:text-red-400"
                  >
                    {enlace.etiqueta}
                  </a>
                </li>
              ))}
              <li aria-hidden="true" className="hidden h-4 w-px bg-zinc-800 sm:block" />
              <li className="text-xs font-mono text-zinc-600">API v1</li>
            </ul>
          </nav>
        </div>

        {/* ── Panel de descargas directas — SOLO en desarrollo:
            en producción el código fuente no se sirve al público ── */}
        {ES_DEV && (
          <section
            aria-label="Descargas del proyecto"
            className="mt-8 rounded-xl border border-zinc-800 bg-zinc-900/40 p-4 sm:p-5"
          >
            <p className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
              Descargas directas · todo ANIMAX en tu bolsillo
            </p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <a
                href="/downloads/ANIMAX-WEB-COMPLETO.zip"
                download
                className="group inline-flex h-11 items-center justify-between gap-3 rounded-lg border border-zinc-700 bg-zinc-900 px-4 text-sm font-medium text-zinc-200 transition-all hover:border-red-700 hover:bg-red-950/40 hover:text-red-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-red-500"
              >
                <span>Código web completo (.zip)</span>
                <span className="text-xs text-zinc-500 group-hover:text-red-400">
                  Next.js 16 · API v1
                </span>
              </a>
              <a
                href="/downloads/ANIMAX-WEB-RENDER.zip"
                download
                className="group inline-flex h-11 items-center justify-between gap-3 rounded-lg border border-zinc-700 bg-zinc-900 px-4 text-sm font-medium text-zinc-200 transition-all hover:border-red-700 hover:bg-red-950/40 hover:text-red-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-red-500"
              >
                <span>Despliegue Render/VPS (.zip)</span>
                <span className="text-xs text-zinc-500 group-hover:text-red-400">
                  render.yaml + guía
                </span>
              </a>
            </div>
            <p className="mt-3 text-[11px] leading-relaxed text-zinc-600">
              Web completa con tu lista, continuar viendo, búsqueda con IA, descarga de episodios y
              reproductor universal. El ZIP de Render trae render.yaml para desplegar gratis en
              Render.com o cualquier VPS con Node 20+.
            </p>
          </section>
        )}
      </div>
    </footer>
  );
}
