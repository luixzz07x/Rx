// GET /api/v1/ultimos — Últimos episodios de TODAS las fuentes.
// Siempre responde desde caché (10 min). El scraping lo hace el
// job en background (instrumentation.ts), nunca el usuario.
import { NextResponse } from "next/server";
import { seguro } from "@/lib/animax/ruta-segura";
import { ultimosUnificados } from "@/lib/animax/registro";

export const dynamic = "force-dynamic";

export async function GET() {
  return seguro(async () => {

  const r = await ultimosUnificados();
  return NextResponse.json(r, {
    headers: { "Cache-Control": "public, max-age=120, stale-while-revalidate=600" },
  });
  });
}
