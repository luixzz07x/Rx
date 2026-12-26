// GET /api/v1/catalogo?idioma=latino|sub&genero={genero}&tipo={tipo} —
// Catálogos para /latino /sub /genero/{g} y /peliculas.
// TURBO: lee del ÍNDICE RAM (0 ms, desafío < 30 ms). Si el motor aún
// no está caliente (primer arranque) cae al índice SQLite original.
// FILTRO DE DISPONIBILIDAD: nunca devuelve animes muertos (sin episodios
// y sin aparición reciente en el feed). Orden LATINO primero.
import { NextRequest, NextResponse } from "next/server";
import { seguro } from "@/lib/animax/ruta-segura";
import { catalogo } from "@/lib/animax/registro";
import { catalogoTurbo, calentarTurbo, turboListo } from "@/lib/animax/turbo";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  return seguro(async () => {

  const idiomaParam = req.nextUrl.searchParams.get("idioma");
  const idioma = idiomaParam === "latino" ? "latino" : idiomaParam === "sub" ? "sub" : undefined;
  const genero = req.nextUrl.searchParams.get("genero") || undefined;
  const tipo = req.nextUrl.searchParams.get("tipo") || undefined;
  // v10 · límite ampliable para el verificador total (por defecto 60
  // para las vistas; el verificador pide TODO el catálogo)
  const limiteParam = parseInt(req.nextUrl.searchParams.get("limite") || "", 10);
  const limite = Number.isFinite(limiteParam) ? Math.min(Math.max(limiteParam, 1), 5000) : undefined;
  if (idiomaParam && !idioma) {
    return NextResponse.json({ ok: false, error: "idioma inválido" }, { status: 400 });
  }
  // Camino caliente: índice RAM (sub-30 ms garantizado)
  if (!turboListo()) await calentarTurbo();
  if (turboListo()) {
    const { resultados, ms } = catalogoTurbo({ idioma, genero, tipo, limite });
    return NextResponse.json(
      { ok: true, data: { resultados }, ms, origen: "turbo" },
      { headers: { "Cache-Control": "public, max-age=600", "X-Turbo-Ms": String(ms) } }
    );
  }
  // Camino frío: índice SQLite (solo en el primer arranque)
  const r = await catalogo({ idioma: idioma || undefined, genero, tipo });
  return NextResponse.json(r, {
    headers: { "Cache-Control": "public, max-age=600" },
  });
  });
}
