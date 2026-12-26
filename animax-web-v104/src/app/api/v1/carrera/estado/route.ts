// GET /api/v1/carrera/estado — Panel del motor de carrera:
// carreras en vuelo, servidores castigados, ELO top y agregador.
import { NextResponse } from "next/server";
import { estadoCarrera } from "@/lib/animax/carrera";
import { estadisticas } from "@/lib/animax/cache";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const estado = estadoCarrera();
    return NextResponse.json({
      ok: true,
      ...estado,
      cache: estadisticas(),
    });
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : "estado falló" },
      { status: 500 }
    );
  }
}
