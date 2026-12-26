"use client";

/* ============================================================
 * ANIMAX CLÁSICO · SHELL DE LA APP
 * ------------------------------------------------------------
 * Estructura: header sticky + vistas animadas + footer pegado
 * al fondo (min-h-screen flex col + mt-auto) + barra inferior
 * en móvil. El reproductor es inmersivo (sin header/nav/footer).
 * ============================================================ */

import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Toaster } from "@/components/ui/sonner";
import { parsearHash, QueryProvider, type Ruta } from "./api";
import { cambiarIdiomaPreferido, useUsuario } from "./usuario";
import { LogoAnimax } from "./iconos";
import {
  IconoAjustes,
  IconoBuscar,
  IconoDescubrir,
  IconoInicio,
  IconoMiLista,
} from "./iconos";
import { CintaTV } from "./nucleo";
import { VistaInicio } from "./VistaInicio";
import { VistaBuscar } from "./VistaBuscar";
import { VistaDetalle } from "./VistaDetalle";
import { VistaReproductor } from "./VistaReproductor";
import { VistaDescubrir } from "./VistaDescubrir";
import { VistaMiLista } from "./VistaMiLista";
import { VistaAjustes } from "./VistaAjustes";

/* ── Navegación ── */
const PESTANAS = [
  { id: "inicio", etiqueta: "Inicio", Icono: IconoInicio },
  { id: "descubrir", etiqueta: "Descubrir", Icono: IconoDescubrir },
  { id: "buscar", etiqueta: "Buscar", Icono: IconoBuscar },
  { id: "milista", etiqueta: "Mi lista", Icono: IconoMiLista },
  { id: "ajustes", etiqueta: "Ajustes", Icono: IconoAjustes },
] as const;

function activaPestana(r: Ruta): string {
  if (r.vista === "genero") return "descubrir";
  return r.vista;
}

function useRuta(): Ruta {
  // En SSR siempre "inicio"; tras montar se sincroniza con el hash
  // real (evita hydration mismatch si el usuario entra con #/ver/…).
  const [ruta, setRuta] = useState<Ruta>({ vista: "inicio" });
  useEffect(() => {
    const alCambiar = () => setRuta(parsearHash(window.location.hash));
    alCambiar(); // sincroniza el hash inicial tras el montaje
    window.addEventListener("hashchange", alCambiar);
    return () => window.removeEventListener("hashchange", alCambiar);
  }, []);
  // Scroll al top en cada cambio de vista (no en el reproductor)
  useEffect(() => {
    if (ruta.vista !== "ver") window.scrollTo({ top: 0 });
  }, [ruta.vista]);
  return ruta;
}

function AppInterna() {
  const ruta = useRuta();
  const usuario = useUsuario();
  const soloLatino = usuario.idiomaPreferido === "solo_latino";
  const inmersiva = ruta.vista === "ver";
  const pestanaActiva = useMemo(() => activaPestana(ruta), [ruta]);

  return (
    <div className="flex min-h-screen flex-col bg-[#060609] text-zinc-100">
      {!inmersiva && (
        <header className="sticky top-0 z-40 border-b border-white/[0.06] bg-[#060609]/88 backdrop-blur-xl">
          <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
            <a
              href="#/"
              aria-label="ANIMAX · ir al inicio"
              className="flex min-h-[44px] items-center gap-2 rounded-xl pr-2 text-[#f4f4f6] transition-colors hover:text-[#FFD400] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFD400]"
            >
              <LogoAnimax tamano={24} />
            </a>

            <div className="flex items-center gap-2">
              {/* Conmutador LATINO/TODO */}
              <button
                type="button"
                role="switch"
                aria-checked={soloLatino}
                aria-label="Mostrar solo anime doblado al latino"
                title="Solo latino: oculta lo que no esté doblado"
                onClick={() => cambiarIdiomaPreferido(soloLatino ? "ambos" : "solo_latino")}
                className={`flex h-9 items-center gap-2 rounded-full border px-1.5 pr-3.5 transition-all active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFD400] ${
                  soloLatino
                    ? "border-[#FFD400]/70 bg-[#FFD400]/15 text-[#FFD400]"
                    : "border-white/10 bg-[#101018] text-zinc-400 hover:border-white/25"
                }`}
              >
                <span
                  className={`flex h-6 w-6 items-center justify-center rounded-full text-[9px] font-black ${
                    soloLatino ? "bg-[#FFD400] text-[#141005]" : "bg-white/10"
                  }`}
                >
                  {soloLatino ? "LA" : "ES"}
                </span>
                <span className="text-[10px] font-black uppercase tracking-[0.12em]">
                  {soloLatino ? "Solo latino" : "Latino + Sub"}
                </span>
              </button>

              <a
                href="#/ajustes"
                aria-label="Ajustes"
                className="flex h-9 w-9 items-center justify-center rounded-full border border-white/10 bg-[#101018] text-zinc-400 transition-all hover:border-[#FFD400]/50 hover:text-[#FFD400] active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFD400]"
              >
                <IconoAjustes tamano={17} />
              </a>
            </div>
          </div>
        </header>
      )}

      <main
        className={`mx-auto w-full max-w-6xl flex-1 px-4 sm:px-6 ${
          inmersiva ? "py-3" : "py-5 pb-32 sm:py-7 sm:pb-28"
        }`}
      >
        <AnimatePresence mode="wait">
          <motion.div
            key={inmersiva ? `ver-${ruta.vista === "ver" ? `${ruta.slug}-${ruta.ep}` : ""}` : ruta.vista + ("q" in ruta ? `-${ruta.q}` : "") + ("slug" in ruta ? `-${ruta.slug}` : "") + ("pestaña" in ruta ? `-${ruta.pestaña}` : "") + ("nombre" in ruta ? `-${ruta.nombre}` : "")}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.18, ease: "easeOut" }}
          >
            <VistaActual ruta={ruta} />
          </motion.div>
        </AnimatePresence>
      </main>

      {!inmersiva && (
        <footer className="mt-auto border-t border-white/[0.06] bg-[#0a0a0f]">
          <CintaTV texto="ANIMAX · anime sin límites · latino y subtitulado · cero publicidad · UltraSearch encuentra todo" />
          <div className="mx-auto flex w-full max-w-6xl flex-col items-center justify-between gap-2 px-4 py-6 pb-28 text-center sm:flex-row sm:px-6 sm:pb-7 sm:text-left">
            <div className="flex items-center gap-2 text-zinc-500">
              <LogoAnimax tamano={16} rayo />
            </div>
            <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-zinc-600">
              El anime que buscas existe · <span className="text-[#FFD400]">UltraSearch</span> lo encuentra
            </p>
          </div>
        </footer>
      )}

      {!inmersiva && (
        <nav
          aria-label="Navegación principal"
          className="fixed inset-x-0 bottom-0 z-40 border-t border-white/[0.08] bg-[#0a0a10]/95 backdrop-blur-xl sm:hidden"
          style={{ paddingBottom: "max(0.25rem, env(safe-area-inset-bottom))" }}
        >
          <div className="mx-auto flex max-w-md items-stretch justify-around">
            {PESTANAS.map(({ id, etiqueta, Icono }) => {
              const activa = pestanaActiva === id;
              return (
                <a
                  key={id}
                  href={id === "inicio" ? "#/" : `#/${id}`}
                  aria-label={etiqueta}
                  aria-current={activa ? "page" : undefined}
                  className={`flex min-h-[52px] min-w-[56px] flex-1 flex-col items-center justify-center gap-0.5 rounded-lg py-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFD400] ${
                    activa ? "text-[#FFD400]" : "text-zinc-500 active:bg-white/5"
                  }`}
                >
                  <Icono tamano={21} />
                  <span className="text-[9px] font-black uppercase tracking-[0.08em]">{etiqueta}</span>
                  {activa && (
                    <motion.span
                      layoutId="pestana-activa"
                      className="absolute top-0 h-[2px] w-10 rounded-full bg-[#FFD400]"
                    />
                  )}
                </a>
              );
            })}
          </div>
        </nav>
      )}

      <Toaster position="top-center" richColors closeButton />
    </div>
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

export default function AnimaxApp() {
  return (
    <QueryProvider>
      <AppInterna />
    </QueryProvider>
  );
}
