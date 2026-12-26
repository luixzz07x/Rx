"use client";

/* ============================================================
 * ANIMAX CLÁSICO v11 · VISTA AJUSTES (desde cero)
 * Búfer del reproductor, idioma, RED DE INDEXADORES (88.000
 * por grupos), red viva de fuentes, datos y código fuente.
 * ============================================================ */

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { fetchIndexadores, type ResumenIndexadores } from "./api";
import { cambiarIdiomaPreferido, cambiarModoBuffer, borrarTodo, useUsuario, type ModoBuffer } from "./usuario";
import { BotonAng, EtiquetaTecnica, Sello, Tarjeta } from "./nucleo";
import { DEGRADADO_SENAL, FRANJAS_PELIGRO, REJILLA_SENAL, corte } from "./estilo";
import {
  IconoAjustes,
  IconoBateria,
  IconoChispa,
  IconoDescargar,
  IconoIdioma,
  IconoPapelera,
  IconoRefrescar,
  IconoReloj,
  IconoTurbulencia,
  IconoVivo,
  MarcaAnimax,
} from "./iconos";

const MODOS: { id: ModoBuffer; titulo: string; texto: string; Icono: typeof IconoAjustes }[] = [
  {
    id: "auto",
    titulo: "Automático",
    texto: "Detecta tu conexión: con wifi malo activa turbulencia solo",
    Icono: IconoAjustes,
  },
  {
    id: "normal",
    titulo: "Normal",
    texto: "Descarga por adelantado de 90 s — wifi bueno",
    Icono: IconoBateria,
  },
  {
    id: "turbulencia",
    titulo: "Turbulencia",
    texto: "Hasta 300 s por delante — para wifi malo: el video ya no corta jamás",
    Icono: IconoTurbulencia,
  },
];

const IDIOMAS: { id: "ambos" | "priorizar_latino" | "solo_latino"; etiqueta: string }[] = [
  { id: "ambos", etiqueta: "Todo" },
  { id: "priorizar_latino", etiqueta: "Latino primero" },
  { id: "solo_latino", etiqueta: "Solo latino" },
];

interface EstadoRedUI {
  catalogo: number;
  vivos: number;
  latinos: number;
  subs: number;
  descubiertos: number;
  lento: number;
  familias: number;
  barridos: number;
  sondadosTotal: number;
  topVivos: { dominio: string; nombre: string; idioma: string; latenciaMs: number; estado: string; descubiertoPor: string }[];
}

/* ── ENTREGA v1.0.1: estado de las descargas 1-click ── */
interface EstadoEntrega {
  apk: { ok: boolean; tamano: number };
  apkDebug: { ok: boolean; tamano: number };
  codigoAndroid: { ok: boolean; tamano: number };
  codigoWeb: { ok: boolean; tamano: number };
  version: string;
}

function pesoMb(bytes: number): string {
  if (bytes <= 0) return "—";
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function TarjetaDescarga({
  titulo,
  descripcion,
  href,
  listo,
  cargado,
  tamano,
}: {
  titulo: string;
  descripcion: string;
  href: string;
  listo: boolean;
  cargado?: boolean;
  tamano: number;
}) {
  return (
    <a
      href={listo ? href : undefined}
      download={listo ? href.split("/").pop() : undefined}
      aria-disabled={!listo}
      className={`group block border p-4 transition-all ${listo ? "border-[#FF3D00]/40 bg-[#141416] hover:border-[#FF3D00] hover:bg-[#1A120E]" : "border-white/10 bg-[#101012] opacity-60"}`}
      style={{ clipPath: corte(10) }}
    >
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-black uppercase italic tracking-tight text-white">
            {titulo}
          </p>
          <p className="mt-0.5 text-[11px] leading-relaxed text-zinc-500">{descripcion}</p>
        </div>
        <span
          className="shrink-0 px-2.5 py-1 text-[10px] font-black uppercase italic tracking-widest"
          style={
            listo
              ? { background: DEGRADADO_SENAL, color: "#1A0500", clipPath: corte(6) }
              : { background: "#27272A", color: "#A1A1AA", clipPath: corte(6) }
          }
        >
          {listo
            ? `DESCARGAR · ${pesoMb(tamano)}`
            : cargado
              ? "BUSCANDO EN LA RED…"
              : "PREPARANDO…"}
        </span>
      </div>
    </a>
  );
}

function TituloSeccion({ Icono, children }: { Icono: typeof IconoAjustes; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3">
      <span className="text-[#FF3D00]">
        <Icono tamano={18} />
      </span>
      <h2 className="flex items-center gap-3 text-sm font-black uppercase italic tracking-widest text-white">
        {children}
      </h2>
      <span className="h-px flex-1 bg-gradient-to-r from-[#FF3D00]/40 to-transparent" aria-hidden />
    </div>
  );
}

export function VistaAjustes() {
  const usuario = useUsuario();

  /* ── RED DE INDEXADORES ── */
  const [indexadores, setIndexadores] = useState<ResumenIndexadores | null>(null);
  useEffect(() => {
    fetchIndexadores()
      .then(setIndexadores)
      .catch(() => undefined);
  }, []);

  /* ── ENTREGA v1.0.1 (descargas) ── */
  const [entrega, setEntrega] = useState<EstadoEntrega | null>(null);
  useEffect(() => {
    let vivo = true;
    const cargar = async () => {
      try {
        const r = await fetch("/api/v1/descargas/estado", { cache: "no-store" });
        const j = (await r.json()) as { ok?: boolean; data?: EstadoEntrega };
        if (vivo && j.ok && j.data) setEntrega(j.data);
      } catch {
        /* sin datos */
      }
    };
    void cargar();
    const t = setInterval(() => void cargar(), 20_000);
    return () => {
      vivo = false;
      clearInterval(t);
    };
  }, []);

  /* ── RED VIVA ── */
  const [red, setRed] = useState<EstadoRedUI | null>(null);
  const [barrando, setBarrando] = useState(false);

  const cargarRed = useCallback(async () => {
    try {
      const r = await fetch("/api/v1/red", { cache: "no-store" });
      const j = (await r.json()) as { ok?: boolean; data?: EstadoRedUI };
      if (j.ok && j.data) setRed(j.data);
    } catch {
      /* sin datos frescos */
    }
  }, []);

  useEffect(() => {
    void cargarRed();
    const t = setInterval(() => void cargarRed(), 30_000);
    return () => clearInterval(t);
  }, [cargarRed]);

  const barrir = useCallback(async () => {
    setBarrando(true);
    try {
      const r = await fetch("/api/v1/red", { method: "POST" });
      const j = (await r.json()) as { ok?: boolean; data?: EstadoRedUI; barrido?: { ok?: boolean; nuevosVivos?: number } };
      if (j.data) setRed(j.data);
      if (j.barrido?.ok) {
        toast.success(`Barrido: ${j.barrido.nuevosVivos ?? 0} dominio(s) nuevo(s) vivo(s)`);
      } else {
        toast("Barrido lanzado (el daemon sigue sondeando)");
      }
    } catch {
      toast.error("No se pudo contactar al descubridor");
    } finally {
      setBarrando(false);
    }
  }, []);

  return (
    <div className="space-y-9">
      <div>
        <h1
          className="text-2xl font-black uppercase italic tracking-tighter text-white sm:text-3xl"
          style={{ textShadow: "2.5px 2.5px 0 rgba(255,61,0,0.4)" }}
        >
          Ajustes
        </h1>
        <p className="mt-1 text-xs font-bold uppercase tracking-wider text-zinc-500">
          Todo se guarda en tu dispositivo /// sin cuentas
        </p>
      </div>

      {/* ── ENTREGA v1.0.1 · descargas 1-click ── */}
      <section className="space-y-3" aria-label="Descargas de la versión 1.0.1">
        <TituloSeccion Icono={IconoDescargar}>DESCARGAS · APP ANDROID v1.0.1</TituloSeccion>
        <p className="max-w-xl text-xs leading-relaxed text-zinc-500">
          La app Android nativa (Kotlin, navegador real con AdBlock Plus, reproductor ExoPlayer
          y Chromecast) y los códigos fuente completos. Un click y se descargan directo.
        </p>
        <div className="grid gap-2.5 sm:grid-cols-2">
          <TarjetaDescarga
            titulo="APK · ANIMAX v1.0.1"
            descripcion="Release firmado (48 MB). Navegador real, ANIMAX-MEGA, descargas y cast."
            href="/descargas/ANIMAX-v1.0.1.apk"
            listo={entrega ? entrega.apk.ok : true}
            cargado={!!entrega}
            tamano={entrega?.apk.tamano ?? 48295428}
          />
          <TarjetaDescarga
            titulo="APK debug v1.0.1"
            descripcion="Con símbolos de depuración (pesa más). Para pruebas internas."
            href="/descargas/ANIMAX-v1.0.1-debug.apk"
            listo={entrega ? entrega.apkDebug.ok : true}
            cargado={!!entrega}
            tamano={entrega?.apkDebug.tamano ?? 52258625}
          />
          <TarjetaDescarga
            titulo="Código fuente · app Android"
            descripcion="Proyecto Gradle + Kotlin completo, listo para abrir en Android Studio."
            href="/descargas/ANIMAX-ANDROID-v1.0.1-codigo-fuente.zip"
            listo={entrega ? entrega.codigoAndroid.ok : true}
            cargado={!!entrega}
            tamano={entrega?.codigoAndroid.tamano ?? 14977622}
          />
          <TarjetaDescarga
            titulo="Código fuente · app web (Render)"
            descripcion="Todo el motor ANIMAX + render.yaml: súbelo a Render gratis en 5 minutos."
            href="/descargas/ANIMAX-WEB-v1.0.2-render.zip"
            listo={entrega ? entrega.codigoWeb.ok : true}
            cargado={!!entrega}
            tamano={entrega?.codigoWeb.tamano ?? 4200000}
          />
        </div>
      </section>

      {/* ── Red de indexadores (88.000 por grupos) ── */}
      <section className="space-y-3" aria-label="Red de indexadores">
        <TituloSeccion Icono={IconoChispa}>RED DE INDEXADORES</TituloSeccion>
        <p className="max-w-xl text-xs leading-relaxed text-zinc-500">
          Cada página del árbol ANIMAX-MEGA tiene su propio indexador:{" "}
          <b className="text-[#FF3D00]">
            {(indexadores?.total ?? 88000).toLocaleString("es")} indexadores
          </b>{" "}
          organizados en grupos funcionales. Los 2 megas funcionan en el mismo anime y capítulo,
          cada uno con su red completa.
        </p>
        {indexadores ? (
          <>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {indexadores.grupos.map((g) => (
                <div
                  key={g.id}
                  className="border border-white/8 bg-[#141418] p-4 transition-colors hover:border-[#FF3D00]/40"
                  style={{ clipPath: corte(14) }}
                >
                  <p className="text-2xl font-black italic tabular-nums text-[#FF3D00]">
                    {g.indexadores.toLocaleString("es")}
                  </p>
                  <p className="mt-0.5 text-[11px] font-black uppercase italic tracking-wider text-white">
                    {g.nombre}
                  </p>
                  <p className="mt-1 text-[10px] leading-snug text-zinc-500">{g.funcion}</p>
                </div>
              ))}
            </div>
            <div
              className="flex flex-wrap items-center gap-x-4 gap-y-2 border border-[#FF3D00]/25 bg-[#FF3D00]/5 p-4"
              style={{ clipPath: corte(14) }}
            >
              <EtiquetaTecnica>ESTRUCTURA ///</EtiquetaTecnica>
              <span className="text-[11px] font-bold text-zinc-400">
                2 MEGA × {indexadores.estructura.ultrasPorMega} ULTRA ×{" "}
                {indexadores.estructura.normalesPorUltra} Normal ×{" "}
                {indexadores.estructura.hojasPorNormal} Animax ={" "}
                {indexadores.total.toLocaleString("es")} páginas indexadas
              </span>
            </div>
          </>
        ) : (
          <div className="border border-white/8 bg-[#141418] p-5 text-xs text-zinc-500" style={{ clipPath: corte(14) }}>
            Contando los indexadores de la red…
          </div>
        )}
      </section>

      {/* ── Modo de búfer ── */}
      <section className="space-y-3" aria-label="Modo de búfer del reproductor">
        <TituloSeccion Icono={IconoReloj}>BÚFER DEL REPRODUCTOR</TituloSeccion>
        <p className="max-w-xl text-xs leading-relaxed text-zinc-500">
          La <b className="text-zinc-300">descarga por adelantado</b>: el video viaja 90-300 s por
          delante de lo que ves. Si la señal se congela, el reproductor se recupera solo antes de
          que lo notes.
        </p>
        <div className="grid gap-3 sm:grid-cols-3">
          {MODOS.map(({ id, titulo, texto, Icono }) => {
            const activo = usuario.modoBuffer === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  cambiarModoBuffer(id);
                  toast.success(`Búfer: ${titulo}`);
                }}
                aria-pressed={activo}
                className={`border p-5 text-left transition-all active:translate-y-px ${
                  activo
                    ? "border-[#FF3D00]/70 bg-gradient-to-b from-[#FF3D00]/15 to-transparent"
                    : "border-white/8 bg-[#141418] hover:border-[#FF3D00]/40"
                }`}
                style={{ clipPath: corte(16) }}
              >
                <span
                  className={`flex h-11 w-11 items-center justify-center ${
                    activo ? "text-[#1A0500]" : "text-[#FF3D00]"
                  }`}
                  style={activo ? { background: DEGRADADO_SENAL, clipPath: corte(11) } : { background: REJILLA_SENAL, clipPath: corte(11) }}
                >
                  <Icono tamano={20} />
                </span>
                <p className="mt-3 text-sm font-black uppercase italic tracking-wide text-white">{titulo}</p>
                <p className="mt-1 text-[11px] leading-relaxed text-zinc-500">{texto}</p>
              </button>
            );
          })}
        </div>
      </section>

      {/* ── Idioma preferido ── */}
      <section className="space-y-3" aria-label="Idioma preferido">
        <TituloSeccion Icono={IconoIdioma}>IDIOMA</TituloSeccion>
        <div className="flex flex-wrap gap-2">
          {IDIOMAS.map((op) => {
            const activo = usuario.idiomaPreferido === op.id;
            return (
              <button
                key={op.id}
                type="button"
                onClick={() => cambiarIdiomaPreferido(op.id)}
                aria-pressed={activo}
                className={`min-h-11 border px-6 text-xs font-black uppercase italic tracking-wider transition-all ${
                  activo
                    ? "border-[#FF3D00]/70 text-[#1A0500]"
                    : "border-white/10 bg-[#101012] text-zinc-400 hover:text-[#FF3D00]"
                }`}
                style={activo ? { background: DEGRADADO_SENAL, clipPath: corte(11) } : { clipPath: corte(11) }}
              >
                {op.etiqueta}
              </button>
            );
          })}
        </div>
      </section>

      {/* ── Red viva ── */}
      <section className="space-y-3" aria-label="Red viva de fuentes">
        <TituloSeccion Icono={IconoVivo}>RED DE FUENTES /// AUTO-DESCUBRIMIENTO</TituloSeccion>
        <p className="max-w-xl text-xs leading-relaxed text-zinc-500">
          El <b className="text-zinc-300">descubridor</b> barre sin parar{" "}
          <b className="text-zinc-300">{red?.catalogo ?? 2000}+</b> dominios candidatos: cuando
          aparezca un dominio nuevo mañana, ANIMAX lo detecta y lo suma solo.
        </p>

        {red ? (
          <>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                { valor: red.vivos, etiqueta: "Vivos ahora", detalle: `${red.lento} lentos` },
                { valor: red.latinos, etiqueta: "Con doblaje", detalle: "fuentes latinas" },
                { valor: red.subs, etiqueta: "Subtituladas", detalle: "fuentes sub" },
                { valor: red.descubiertos, etiqueta: "Descubiertos", detalle: "por enlaces" },
              ].map((m) => (
                <div key={m.etiqueta} className="border border-white/8 bg-[#141418] p-4" style={{ clipPath: corte(12) }}>
                  <p className="text-2xl font-black italic tabular-nums text-[#FF3D00]">{m.valor}</p>
                  <p className="mt-0.5 text-[11px] font-black uppercase italic tracking-wider text-white">{m.etiqueta}</p>
                  <p className="text-[10px] text-zinc-600">{m.detalle}</p>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <BotonAng variante="senal" onClick={() => void barrir()} className={barrando ? "opacity-60" : ""}>
                <IconoRefrescar tamano={14} className={barrando ? "animate-spin" : ""} />
                {barrando ? "BARRIENDO…" : "BARRER LA RED AHORA"}
              </BotonAng>
              <p className="text-[10px] font-bold uppercase tracking-wider text-zinc-600">
                {red.barridos} barridos · {red.sondadosTotal} sondeados · {red.familias} familias
              </p>
            </div>

            {red.topVivos.length > 0 && (
              <div className="overflow-hidden border border-white/8 bg-[#141418]" style={{ clipPath: corte(16) }}>
                <p
                  className="border-b border-white/5 px-5 py-3 text-[10px] font-black uppercase tracking-[0.2em] text-zinc-500"
                  style={{ background: FRANJAS_PELIGRO }}
                >
                  Dominios más rápidos conectados ahora
                </p>
                <ul className="max-h-72 overflow-y-auto p-2 [scrollbar-width:thin]">
                  {red.topVivos.map((v) => (
                    <li
                      key={v.dominio}
                      className="flex items-center justify-between gap-3 px-3 py-2.5 transition-colors hover:bg-white/[0.03]"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-xs font-black italic text-white">{v.nombre}</p>
                        <p className="text-[10px] text-zinc-600">{v.dominio}</p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <Sello tono={v.idioma === "latino" ? "senal" : "borde"}>{v.idioma}</Sello>
                        <span
                          className={`text-[10px] font-bold tabular-nums ${
                            v.estado === "vivo" ? "text-emerald-400" : "text-amber-400"
                          }`}
                        >
                          {v.latenciaMs} ms
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        ) : (
          <div className="border border-white/8 bg-[#141418] p-5 text-xs text-zinc-500" style={{ clipPath: corte(14) }}>
            Conectando con el descubridor de red…
          </div>
        )}
      </section>

      {/* ── Datos ── */}
      <section className="space-y-3" aria-label="Datos locales">
        <TituloSeccion Icono={IconoPapelera}>DATOS</TituloSeccion>
        <p className="text-xs leading-relaxed text-zinc-500">
          {Object.keys(usuario.favoritos).length} favoritos ·{" "}
          {Object.keys(usuario.progreso).length} en progreso ·{" "}
          {Object.keys(usuario.vistos).length} episodios vistos
        </p>
        <BotonAng
          variante="superficie"
          onClick={() => {
            if (window.confirm("¿Borrar tus favoritos, progreso y vistos? No se puede deshacer.")) {
              borrarTodo();
              toast("Datos borrados");
            }
          }}
        >
          BORRAR TODOS MIS DATOS
        </BotonAng>
      </section>

      {/* ── Código fuente ── */}
      <Tarjeta className="p-5" hover={false}>
        <div className="flex items-start gap-4">
          <span
            className="flex h-12 w-12 shrink-0 items-center justify-center text-[#FF3D00]"
            style={{ background: REJILLA_SENAL, clipPath: corte(12) }}
          >
            <IconoDescargar tamano={22} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-black uppercase italic tracking-wide text-white">
              Código fuente completo
            </p>
            <p className="mt-1.5 text-xs leading-relaxed text-zinc-500">
              Web + API + UltraSearch + Animax Reproductor v2 + proyecto Android (APK), todo en un
              ZIP con instrucciones de instalación.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <a
                href="/ANIMAX-codigo-completo.zip"
                download="ANIMAX-codigo-completo.zip"
                className="inline-flex min-h-11 items-center gap-2 px-6 text-xs font-black uppercase italic tracking-wider text-[#1A0500] transition-transform active:translate-y-px"
                style={{ background: DEGRADADO_SENAL, clipPath: corte(11) }}
              >
                <IconoDescargar tamano={14} /> DESCARGAR ZIP
              </a>
              <a
                href="/LEEME-CODIGO.md"
                target="_blank"
                rel="noopener"
                className="inline-flex min-h-11 items-center gap-2 border border-white/10 bg-[#101012] px-6 text-xs font-black uppercase italic tracking-wider text-zinc-400 transition-colors hover:text-[#FF3D00]"
                style={{ clipPath: corte(11) }}
              >
                LEER INSTRUCCIONES
              </a>
            </div>
          </div>
        </div>
      </Tarjeta>

      {/* ── Acerca de ── */}
      <footer
        className="flex flex-col items-center gap-3 border border-white/5 bg-[#101012] px-6 py-8 text-center"
        style={{ clipPath: corte(22) }}
      >
        <span className="text-[#FF3D00]">
          <MarcaAnimax tamano={44} />
        </span>
        <div>
          <p className="text-lg font-black italic tracking-tighter text-white">ANIMAX</p>
          <p className="mt-0.5 text-[10px] font-black uppercase italic tracking-[0.4em] text-[#FF3D00]">
            la señal
          </p>
        </div>
        <p className="max-w-sm text-[11px] leading-relaxed text-zinc-600">
          Reproductor propio, iconos propios, diseño propio. Instálala como app desde el menú de tu
          navegador (PWA) o compila la versión Android con el paquete{" "}
          <b className="text-zinc-400">apk-animax</b>.
        </p>
      </footer>
    </div>
  );
}
