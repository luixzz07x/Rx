"use client";

/* ═══════════════════════════════════════════════════════════
 * ANIMAX clásico v11 · «LA SEÑAL» (todo reconstruido desde cero)
 * ------------------------------------------------------------
 * La app del anime en latino: negro absoluto + naranja-rojo
 * incandescente, cortes en diagonal, tipografía black italic.
 * · ANIMAX-MEGA [LATINO] + [SUB]: los 2 al 100% en el mismo
 *   anime y capítulo, servidores OCULTOS (solo mega + título).
 * · 88.000 indexadores organizados en 5 grupos funcionales.
 * · Animax Reproductor v2: descarga por adelantado y
 *   recuperación automática de congelamientos.
 * ═══════════════════════════════════════════════════════════ */

import { QueryProvider } from "@/components/ultra/api";
import UltraApp from "@/components/ultra/UltraApp";

export default function Home() {
  return (
    <QueryProvider>
      <UltraApp />
    </QueryProvider>
  );
}
