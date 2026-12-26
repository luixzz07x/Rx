"use client";

import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { ES_DEV, parsearHash, type Ruta } from "./api";
import { Header } from "./Header";
import { Footer } from "./Footer";
import { Portada } from "./Portada";
import { VistaBuscar } from "./VistaBuscar";
import { VistaAnime } from "./VistaAnime";
import { VistaReproductor } from "./VistaReproductor";
import { VistaCatalogo } from "./VistaCatalogo";
import { VistaUltimos } from "./VistaUltimos";
import { VistaDescargas } from "./VistaDescargas";
import { VistaMiLista } from "./VistaMiLista";
import { VistaFranquicia } from "./VistaFranquicia";
import { VistaTelegram } from "./VistaTelegram";
import { Toaster } from "@/components/ui/sonner";

/* ============================================================
 * ANIMAX APP — SPA con hash router en la ruta /
 * ============================================================ */

function useRutaHash(): Ruta {
  // Hidratación segura: servidor y primer render del cliente muestran
  // SIEMPRE portada (mismo HTML); el effect sincroniza con el hash real
  // justo después de montar (evita el mismatch de hidratación).
  const [ruta, setRuta] = useState<Ruta>({ vista: "portada" });

  useEffect(() => {
    const alCambiarHash = () => setRuta(parsearHash(window.location.hash));
    alCambiarHash(); // sincroniza en el primer montaje
    window.addEventListener("hashchange", alCambiarHash);
    return () => window.removeEventListener("hashchange", alCambiarHash);
  }, []);

  // Scroll al inicio en cada cambio de vista
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
  }, [ruta]);

  return ruta;
}

function VistaActual({ ruta }: { ruta: Ruta }) {
  switch (ruta.vista) {
    case "buscar":
      return <VistaBuscar q={ruta.q} ia={ruta.ia ?? false} />;
    case "anime":
      return <VistaAnime slug={ruta.slug} />;
    case "ver":
      return <VistaReproductor slug={ruta.slug} ep={ruta.ep} />;
    case "catalogo":
      return (
        <VistaCatalogo
          titulo={ruta.idioma === "latino" ? "Anime en Latino" : "Anime Subtitulado"}
          descripcion={
            ruta.idioma === "latino"
              ? "Catálogo completo de títulos doblados al español latino (incluye dual)."
              : "Catálogo completo de títulos subtitulados al español (incluye dual)."
          }
          idioma={ruta.idioma}
        />
      );
    case "peliculas":
      return (
        <VistaCatalogo
          titulo="Películas"
          descripcion="Películas de anime detectadas en las fuentes (preferencia latino)."
          tipo="pelicula"
        />
      );
    case "genero":
      return (
        <VistaCatalogo
          titulo={`Género: ${ruta.nombre}`}
          descripcion={`Todos los títulos del género ${ruta.nombre}.`}
          genero={ruta.nombre}
        />
      );
    case "ultimos":
      return <VistaUltimos />;
    case "milista":
      return <VistaMiLista />;
    case "universo":
      return <VistaFranquicia id={ruta.id} />;
    case "telegram":
      return <VistaTelegram canal={ruta.canal} />;
    case "descargas":
      // Herramienta de desarrollo: en producción la ruta desaparece.
      return ES_DEV ? <VistaDescargas /> : <Portada />;
    default:
      return <Portada />;
  }
}

export default function AnimaxApp() {
  const ruta = useRutaHash();
  const claveVista = `${ruta.vista}:${"slug" in ruta ? ruta.slug : ""}:${
    "ep" in ruta ? ruta.ep : ""
  }:${"q" in ruta ? ruta.q : ""}:${"ia" in ruta && ruta.ia ? "1" : "0"}:${
    "idioma" in ruta ? ruta.idioma : ""
  }:${"nombre" in ruta ? ruta.nombre : ""}:${"id" in ruta ? ruta.id : ""}:${
    "canal" in ruta ? ruta.canal ?? "" : ""
  }`;

  // PWA: registra el service worker (instalable como app) fuera de localhost
  useEffect(() => {
    if (
      typeof navigator !== "undefined" &&
      "serviceWorker" in navigator &&
      !location.hostname.includes("localhost")
    ) {
      navigator.serviceWorker.register("/sw.js").catch(() => {
        /* la app funciona igual sin SW */
      });
    }
  }, []);

  return (
    <div className="flex min-h-screen flex-col bg-zinc-950 text-zinc-100">
      <Header ruta={ruta} />
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 sm:py-8">
        <motion.div
          key={claveVista}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2, ease: "easeOut" }}
        >
          <VistaActual ruta={ruta} />
        </motion.div>
      </main>
      <Footer />
      <Toaster position="top-center" richColors closeButton />
    </div>
  );
}
