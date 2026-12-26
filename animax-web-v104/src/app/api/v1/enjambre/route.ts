// GET /api/v1/enjambre
// EL ENJAMBRE · Sistema de búsqueda en TODO Internet de ANIMAX.
//
//   · Sin parámetros           → estado vivo de los 44 grupos
//     (indexadores, hallazgos, grupos activos) para la UI.
//   · ?slug=&ep=&idioma=       → despliega la incursión COMPLETA
//     sobre ese capítulo: 1000+ indexadores con partición
//     garantizada (cada uno sondea una página distinta), grupos
//     de motores (DuckDuckGo/Bing/Mojeek) que alcanzan toda la
//     web, verificación de temporada/episodio/idioma y extracción
//     de streams listos para reproducir.
//   · ?estado=1                → alias de estado (compatibilidad).
import { NextRequest, NextResponse } from "next/server";
import { activarDebugEnjambre, desplegarEnjambre, estadoEnjambre, GRUPOS_ENJAMBRE } from "@/lib/animax/enjambre";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function GET(req: NextRequest) {
  const p = req.nextUrl.searchParams;
  // ?debug=1 → logs de verificación en dev.log (se apaga solo)
  if (p.get("debug") === "1") activarDebugEnjambre(true);
  else if (p.get("debug") === "0") activarDebugEnjambre(false);
  const slug = p.get("slug");
  const ep = Math.max(1, Number.parseInt(p.get("ep") || "0", 10) || 0);
  const idioma = p.get("idioma") === "sub" ? "sub" : "latino";
  const temporadaRaw = Number.parseInt(p.get("temporada") || "0", 10) || 0;
  const presupuesto = Math.min(60_000, Math.max(15_000, Number.parseInt(p.get("presupuesto") || "40000", 10)));

  // ── ESTADO VIVO (panel de la UI) ──
  if (!slug || ep < 1) {
    const estado = estadoEnjambre();
    const activos = estado.grupos.filter((g) => g.estado === "activo").length;
    return NextResponse.json({
      ok: true,
      data: {
        ...estado,
        gruposActivos: activos,
        totalIndexadores: estado.grupos.reduce((n, g) => n + g.indexadores, 0),
        fases: {
          A: estado.grupos.filter((g) => g.fase === "A").length,
          B: estado.grupos.filter((g) => g.fase === "B").length,
          C: estado.grupos.filter((g) => g.fase === "C").length,
          D: estado.grupos.filter((g) => g.fase === "D").length,
        },
      },
    });
  }

  // ── INCURSIÓN COMPLETA ──
  // El título del anime: si el slug es ded:{titulo} se usa tal cual;
  // si viene de una fuente (fuente~slug) se consulta el índice.
  let titulo = slug.startsWith("ded:") ? slug.slice(4).replace(/-/g, " ") : "";
  try {
    const { detalleUnificado } = await import("@/lib/animax/registro");
    const r = await detalleUnificado(slug);
    if (r.ok && r.data?.titulo) titulo = r.data.titulo;
  } catch {
    /* sin detalle: el slug deducido */
  }
  if (!titulo) {
    return NextResponse.json(
      { ok: false, error: "slug requerido" },
      { status: 400 }
    );
  }

  try {
    const t0 = Date.now();
    const resultado = await desplegarEnjambre(
      titulo,
      ep,
      idioma,
      temporadaRaw > 1 ? temporadaRaw : undefined,
      { presupuestoMs: presupuesto }
    );
    return NextResponse.json({
      ok: resultado.ok,
      data: {
        ...resultado,
        servidores: resultado.servidores,
        grupos: GRUPOS_ENJAMBRE.length,
      },
      ms: Date.now() - t0,
    });
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : "incursión fallida" },
      { status: 500 }
    );
  }
}
