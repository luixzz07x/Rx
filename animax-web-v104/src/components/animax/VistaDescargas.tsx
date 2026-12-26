"use client";

import { useEffect, useState } from "react";
import { CloudUpload, Download, FileCode2, PackageOpen } from "lucide-react";

/* ============================================================
 * VISTA DESCARGAS — el código de ANIMAX desde la propia app.
 * Archivos servidos estáticamente desde /public/downloads.
 * ============================================================ */

interface ArchivoDescarga {
  /** Ruta estática dentro de la web (misma origen) */
  ruta: string;
  /** Nombre visible del archivo */
  nombre: string;
  descripcion: string;
  detalle: string;
  icono: "web" | "render";
}

const ARCHIVOS: ArchivoDescarga[] = [
  {
    ruta: "/downloads/ANIMAX-WEB-COMPLETO.zip",
    nombre: "ANIMAX-WEB-COMPLETO.zip",
    descripcion:
      "Código completo de la web + API v1: búsqueda con IA, tu lista, reproductor universal, descarga de episodios, PWA y el catálogo ya calentado.",
    detalle: "Next.js 16 · API v1",
    icono: "web",
  },
  {
    ruta: "/downloads/ANIMAX-WEB-RENDER.zip",
    nombre: "ANIMAX-WEB-RENDER.zip",
    descripcion:
      "El mismo proyecto listo para desplegar: render.yaml + guía paso a paso para Render.com (gratis) o cualquier VPS con Node 20+.",
    detalle: "Render/VPS · render.yaml",
    icono: "render",
  },
];

/** Rutas estables a nivel de módulo (evita re-efectos). */
const RUTAS = ARCHIVOS.map((a) => a.ruta);

function IconoArchivo({ tipo }: { tipo: ArchivoDescarga["icono"] }) {
  const clase = "h-6 w-6";
  switch (tipo) {
    case "web":
      return <FileCode2 className={clase} aria-hidden="true" />;
    case "render":
      return <CloudUpload className={clase} aria-hidden="true" />;
  }
}

function formatearTamano(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  }
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** Consulta el tamaño real del archivo estático con un HEAD. */
function useTamanos(rutas: string[]): Record<string, number | null> {
  const [tamanos, setTamanos] = useState<Record<string, number | null>>({});
  useEffect(() => {
    let vivo = true;
    void (async () => {
      for (const ruta of rutas) {
        try {
          const res = await fetch(ruta, { method: "HEAD" });
          const len = res.headers.get("content-length");
          if (!vivo) return;
          setTamanos((prev) => ({
            ...prev,
            [ruta]: res.ok && len ? parseInt(len, 10) : null,
          }));
        } catch {
          if (!vivo) return;
          setTamanos((prev) => ({ ...prev, [ruta]: null }));
        }
      }
    })();
    return () => {
      vivo = false;
    };
  }, [rutas]);
  return tamanos;
}

export function VistaDescargas() {
  const tamanos = useTamanos(RUTAS);

  return (
    <div className="space-y-8">
      <div className="space-y-2">
        <h1 className="text-2xl font-black tracking-tight text-zinc-100 sm:text-3xl">
          Descargas
        </h1>
        <p className="max-w-2xl text-sm text-zinc-400">
          Llévate todo ANIMAX contigo: la web completa con tu lista, continuar viendo, búsqueda con
          IA, descarga de episodios y reproductor universal. Todo se descarga desde esta misma web,
          sin carpetas externas.
        </p>
      </div>

      <section aria-label="Archivos descargables" className="grid gap-4 sm:grid-cols-2">
        {ARCHIVOS.map((a) => {
          const tam = tamanos[a.ruta];
          const disponible = typeof tam === "number" && tam > 0;
          return (
            <article
              key={a.ruta}
              className="flex flex-col justify-between gap-4 rounded-xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-6"
            >
              <div className="flex items-start gap-3">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-red-950/60 text-red-400">
                  {IconoArchivo({ tipo: a.icono })}
                </span>
                <div className="min-w-0 space-y-1">
                  <p className="break-all text-sm font-bold text-zinc-100">{a.nombre}</p>
                  <p className="text-xs leading-relaxed text-zinc-400">{a.descripcion}</p>
                  <p className="text-[11px] font-mono text-zinc-500">
                    {disponible
                      ? `${formatearTamano(tam as number)} · ${a.detalle}`
                      : "Comprobando tamaño…"}
                  </p>
                </div>
              </div>
              {disponible ? (
                <a
                  href={a.ruta}
                  download
                  className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-red-600 text-sm font-bold text-white shadow-lg shadow-red-950/50 transition-all hover:scale-[1.01] hover:bg-red-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-500 active:scale-95"
                >
                  <Download className="h-4 w-4" aria-hidden="true" />
                  Descargar
                </a>
              ) : (
                <span className="inline-flex h-11 items-center justify-center gap-2 rounded-lg border border-dashed border-zinc-700 bg-zinc-900 text-sm font-medium text-zinc-500">
                  No disponible todavía
                </span>
              )}
            </article>
          );
        })}
      </section>

      <section aria-label="Cómo usar las descargas" className="space-y-2">
        <h2 className="flex items-center gap-2 text-lg font-bold tracking-tight text-zinc-100 sm:text-xl">
          <PackageOpen className="h-4 w-4 text-red-500" aria-hidden="true" />
          Cómo usar estas descargas
        </h2>
        <ul className="max-w-2xl list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-zinc-400">
          <li>
            <strong className="text-zinc-200">Web completa:</strong> descomprime, ejecuta{" "}
            <code className="rounded bg-zinc-800 px-1">bun install</code> (o{" "}
            <code className="rounded bg-zinc-800 px-1">npm install</code>),{" "}
            <code className="rounded bg-zinc-800 px-1">bun run db:push</code> y{" "}
            <code className="rounded bg-zinc-800 px-1">bun run dev</code>. La base de datos ya viene
            con el catálogo calentado. Para la descarga de episodios HLS instala{" "}
            <code className="rounded bg-zinc-800 px-1">ffmpeg</code>.
          </li>
          <li>
            <strong className="text-zinc-200">Render/VPS:</strong> el ZIP trae{" "}
            <code className="rounded bg-zinc-800 px-1">render.yaml</code> (Render lo detecta solo,
            plan gratis) y un README con los pasos. También corre en cualquier VPS con Node 20+.
          </li>
          <li>
            <strong className="text-zinc-200">API para tu app:</strong> todos los endpoints{" "}
            <code className="rounded bg-zinc-800 px-1">/api/v1/*</code> están documentados en el
            README del ZIP: últimos, búsqueda (normal y con IA), detalle, servidores, streaming,
            descarga, catálogos, géneros, destacados y universos.
          </li>
        </ul>
      </section>
    </div>
  );
}
