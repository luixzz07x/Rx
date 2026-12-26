// GET /api/v1/curados — Destacados curados ("no te quedas sin anime"):
// títulos de altísima demanda resueltos por índice + búsqueda viva
// perezosa (caché 6 h). Rent a Girlfriend sale con idioma LATINO.
import { NextResponse } from "next/server";
import { seguro } from "@/lib/animax/ruta-segura";
import { curadosUnificados } from "@/lib/animax/curados";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function GET() {
  return seguro(async () => {

  const r = await curadosUnificados();
  return NextResponse.json(r, {
    headers: { "Cache-Control": "public, max-age=3600, stale-while-revalidate=21600" },
  });
  });
}
