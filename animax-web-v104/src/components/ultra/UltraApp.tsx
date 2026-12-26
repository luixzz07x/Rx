"use client";

/* ============================================================
 * ANIMAX CLÁSICO v11 · «LA SEÑAL» · CARCASA
 * ------------------------------------------------------------
 * SPA con hash-router en la ruta / — reconstruida desde cero:
 * cabecera con marca diagonal + conmutador solo-latino, navegación
 * inferior angular, pie pegado al fondo con la frase de la casa.
 * ============================================================ */

import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Toaster } from "@/components/ui/sonner";
import {
  IconoAjustes,
  IconoBuscar,
  IconoDescubrir,
  IconoInicio,
  IconoMiLista,
  IconoNavegador,
  MarcaAnimax,
} from "./iconos";
import { navegar, parsearHash, precalentarProxyRapido, QueryProvider, type Ruta } from "./api";
import { cambiarIdiomaPreferido, useUsuario } from "./usuario";
import { VistaInicio } from "./VistaInicio";
import { VistaBuscar } from "./VistaBuscar";
import { VistaDetalle } from "./VistaDetalle";
import { VistaReproductor } from "./VistaReproductor";
import { VistaDescubrir } from "./VistaDescubrir";
import { VistaMiLista } from "./VistaMiLista";
import { VistaAjustes } from "./VistaAjustes";
import { VistaNavegador } from "./VistaNavegador";
import { DEGRADADO_SENAL, FRANJAS_PELIGRO, REJILLA_SENAL, corte } from "./estilo";

function useRutaHash(): Ruta {
  const [ruta, setRuta] = useState<Ruta>({ vista: "inicio" });
  useEffect(() => {
    const alCambiar = () => setRuta(parsearHash(window.location.hash));
    alCambiar();
    window.addEventListener("hashchange", alCambiar);
    return () => window.removeEventListener("hashchange", alCambiar);
  }, []);
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
  }, [ruta]);
  return ruta;
}

function esInmersiva(ruta: Ruta): boolean {
  return ruta.vista === "ver" || ruta.vista === "navegador";
}

const PESTANAS = [
  { id: "inicio", etiqueta: "INICIO", Icono: IconoInicio, activa: (r: Ruta) => r.vista === "inicio" },
  {
    id: "descubrir",
    etiqueta: "DESCUBRIR",
    Icono: IconoDescubrir,
    activa: (r: Ruta) => r.vista === "descubrir" || r.vista === "genero",
  },
  { id: "buscar", etiqueta: "BUSCAR", Icono: IconoBuscar, activa: (r: Ruta) => r.vista === "buscar" },
  { id: "milista", etiqueta: "MI LISTA", Icono: IconoMiLista, activa: (r: Ruta) => r.vista === "milista" },
  { id: "ajustes", etiqueta: "AJUSTES", Icono: IconoAjustes, activa: (r: Ruta) => r.vista === "ajustes" },
] as const;

/* ── Navegación inferior angular ── */

function BarraNavegacion({ ruta }: { ruta: Ruta }) {
  return (
    <nav
      aria-label="Navegación principal"
      className="fixed inset-x-2 bottom-2 z-40 mx-auto flex max-w-xl items-stretch border border-white/10 bg-[#0B0B0C]/95 p-1 shadow-[0_14px_50px_-12px_#000] backdrop-blur-xl sm:inset-x-4 sm:bottom-3"
      style={{
        clipPath: corte(18),
        paddingBottom: "max(0.25rem, env(safe-area-inset-bottom))",
      }}
    >
      {PESTANAS.map(({ id, etiqueta, Icono, activa }) => {
        const activo = activa(ruta);
        return (
          <button
            key={id}
            type="button"
            onClick={() => navegar(`/${id === "inicio" ? "" : id}`)}
            aria-label={etiqueta}
            aria-current={activo ? "page" : undefined}
            className={`relative flex min-h-11 flex-1 flex-col items-center justify-center gap-0.5 px-1 py-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF3D00] ${
              activo ? "text-[#1A0500]" : "text-zinc-500 hover:text-zinc-200"
            }`}
          >
            {activo && (
              <motion.span
                layoutId="pestana-nav"
                className="absolute inset-0"
                style={{ background: DEGRADADO_SENAL, clipPath: corte(12) }}
                transition={{ type: "spring", damping: 28, stiffness: 380 }}
              />
            )}
            <Icono tamano={19} className="relative z-10" />
            <span className="relative z-10 hidden text-[8px] font-black uppercase italic tracking-widest sm:block">
              {etiqueta}
            </span>
          </button>
        );
      })}
    </nav>
  );
}

/* ── Cabecera con la marca ── */

function Cabecera({ ruta }: { ruta: Ruta }) {
  const usuario = useUsuario();
  const soloLatino = usuario.idiomaPreferido === "solo_latino";
  return (
    <header className="sticky top-0 z-30 border-b border-white/8 bg-black/88 backdrop-blur-xl">
      {/* franja de peligro superior: la SEÑAL */}
      <div className="h-[3px] w-full" style={{ background: FRANJAS_PELIGRO }} aria-hidden />
      <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
        <button
          type="button"
          onClick={() => navegar("/")}
          className="group flex items-center gap-2.5 rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF3D00] pr-2"
          aria-label="ANIMAX · ir al inicio"
        >
          <span className="text-[#FF3D00] transition-transform duration-200 group-hover:-skew-x-12 group-hover:scale-110">
            <MarcaAnimax tamano={28} />
          </span>
          <span className="flex flex-col items-start leading-none">
            <span
              className="text-[24px] font-black italic leading-none tracking-tighter text-white"
              style={{ textShadow: "2.5px 2.5px 0 rgba(255,61,0,0.55)" }}
            >
              ANIMAX
            </span>
            <span className="text-[8px] font-black uppercase italic tracking-[0.5em] text-[#FF8A4D]">
              la señal
            </span>
          </span>
        </button>

        <div className="flex items-center gap-2">
          {/* MODO NAVEGADOR WEB: el buscador con autoplay (pedido de Sofia) */}
          {ruta.vista !== "navegador" && (
            <button
              type="button"
              onClick={() => navegar("/navegador")}
              aria-label="Abrir modo navegador web"
              title="Modo navegador web: busca y reproduce como en la web"
              className="flex h-9 items-center gap-1.5 border border-[#FF3D00]/50 bg-[#FF3D00]/10 px-2.5 text-[10px] font-black uppercase italic tracking-wider text-[#FF8A4D] transition-all hover:border-[#FF3D00] hover:bg-[#FF3D00]/20 hover:text-white"
              style={{ clipPath: corte(9) }}
            >
              <IconoNavegador tamano={14} />
              <span className="hidden sm:inline">NAVEGADOR</span>
            </button>
          )}

          {/* Conmutador SOLO LATINO */}
          <button
            type="button"
            role="switch"
            aria-checked={soloLatino}
            aria-label="Mostrar solo anime doblado al latino"
            title="Solo latino: oculta lo que no esté doblado"
            onClick={() => cambiarIdiomaPreferido(soloLatino ? "ambos" : "solo_latino")}
            className={`flex h-9 items-center gap-2 border px-2 pr-3 text-[10px] font-black uppercase italic tracking-wider transition-all ${
              soloLatino
                ? "border-[#FF3D00] bg-[#FF3D00]/15 text-[#FF3D00]"
                : "border-white/10 bg-[#101012] text-zinc-400 hover:border-[#FF3D00]/50"
            }`}
            style={{ clipPath: corte(9) }}
          >
            <span
              className={`flex h-5 w-9 items-center px-0.5 transition-colors ${
                soloLatino ? "justify-end bg-[#FF3D00]" : "justify-start bg-white/10"
              }`}
            >
              <span
                className={`h-4 w-4 -skew-x-12 transition-colors ${
                  soloLatino ? "bg-[#1A0500]" : "bg-zinc-500"
                }`}
              />
            </span>
            {soloLatino ? "SOLO LATINO" : "LATINO + SUB"}
          </button>

          {ruta.vista !== "ajustes" && (
            <button
              type="button"
              onClick={() => navegar("/ajustes")}
              aria-label="Ajustes"
              className="flex h-10 w-10 items-center justify-center border border-white/10 bg-[#101012] text-zinc-300 transition-all hover:border-[#FF3D00]/60 hover:text-[#FF3D00] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF3D00]"
              style={{ clipPath: corte(10) }}
            >
              <IconoAjustes tamano={17} />
            </button>
          )}
        </div>
      </div>
    </header>
  );
}

function VistaActual({ ruta }: { ruta: Ruta }) {
  switch (ruta.vista) {
    case "buscar":
      return <VistaBuscar qInicial={ruta.q} />;
    case "anime":
      return <VistaDetalle slug={ruta.slug} />;
    case "ver":
      return <VistaReproductor slug={ruta.slug} ep={ruta.ep} />;
    case "navegador":
      return <VistaNavegador inicioSlug={ruta.slug} inicioEp={ruta.ep} />;
    case "descubrir":
      return <VistaDescubrir pestañaInicial={ruta.pestaña} />;
    case "genero":
      return <VistaDescubrir pestañaInicial="generos" generoInicial={ruta.nombre} />;
    case "milista":
      return <VistaMiLista />;
    case "ajustes":
      return <VistaAjustes />;
    default:
      return <VistaInicio />;
  }
}

function AppInterna() {
  const ruta = useRutaHash();
  const inmersiva = esInmersiva(ruta);
  const claveVista = `${ruta.vista}:${"slug" in ruta ? ruta.slug : ""}:${"ep" in ruta ? ruta.ep : ""}:${"q" in ruta ? ruta.q : ""}:${"pestaña" in ruta ? ruta.pestaña : ""}:${"nombre" in ruta ? ruta.nombre : ""}`;

  // PWA: registra el service worker
  useEffect(() => {
    if (
      typeof navigator !== "undefined" &&
      "serviceWorker" in navigator &&
      !location.hostname.includes("localhost")
    ) {
      navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    }
  }, []);

  // v15 · sonda temprana del proxy rápido (:3031): al montar la app
  // ya se sabe qué camino de streaming usar — sin "primer video lento"
  // ni URLs apuntando a un puerto muerto.
  useEffect(() => {
    precalentarProxyRapido();
  }, []);

  return (
    <div
      className="flex min-h-screen flex-col bg-black text-zinc-100"
      style={{ backgroundImage: REJILLA_SENAL }}
    >
      {!inmersiva && <Cabecera ruta={ruta} />}
      <main
        className={`mx-auto w-full max-w-6xl flex-1 px-4 sm:px-6 ${
          inmersiva ? "py-4" : "py-6 pb-28 sm:py-8 sm:pb-28"
        }`}
      >
        <AnimatePresence mode="wait">
          <motion.div
            key={claveVista}
            initial={{ opacity: 0, x: -18, skewX: -2 }}
            animate={{ opacity: 1, x: 0, skewX: 0 }}
            exit={{ opacity: 0, x: 12 }}
            transition={{ duration: 0.2, ease: "easeOut" }}
          >
            <VistaActual ruta={ruta} />
          </motion.div>
        </AnimatePresence>
      </main>

      {!inmersiva && (
        <footer className="mt-auto border-t-2 border-[#FF3D00]/60 bg-[#0B0B0C]">
          <div className="h-[3px] w-full" style={{ background: FRANJAS_PELIGRO }} aria-hidden />
          <div className="mx-auto flex w-full max-w-6xl flex-col items-center justify-between gap-2 px-4 py-6 pb-24 text-center sm:flex-row sm:px-6 sm:pb-6 sm:text-left">
            <p className="text-[11px] font-bold uppercase italic tracking-wider text-zinc-500">
              ANIMAX · la señal del anime · <span className="text-[#FF8A4D]">2 MEGA · 22 ULTRA · 88.000 rutas</span>
            </p>
            <p className="text-[11px] font-black uppercase italic tracking-widest text-zinc-600">
              negro y <span className="text-[#FF3D00]">naranja</span>{" /// "}como debe ser
            </p>
          </div>
        </footer>
      )}

      {!inmersiva && <BarraNavegacion ruta={ruta} />}
      <Toaster position="top-center" richColors closeButton />
    </div>
  );
}

export default function UltraApp() {
  return (
    <QueryProvider>
      <AppInterna />
    </QueryProvider>
  );
}
