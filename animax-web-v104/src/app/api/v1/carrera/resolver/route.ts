// GET /api/v1/carrera/resolver?slug={slug}&ep={n}&idioma=latino|sub
// LA PUERTA ÚNICA del agregador: todos los servidores de todas las
// fuentes corren en paralelo y el PRIMERO que muestra un frame de
// video real gana la carrera y va directo al reproductor.
//
// Respuesta:
//   { ok, ganador, respaldos[], ms, msGanador, caliente, … }
//
// · caliente=true → salió del caché multinivel (RAM/SQLite): ~0 ms.
// · ganador=null  → nadie validó frame a tiempo; respaldos trae la
//   lista clásica para que el reproductor degrade con su rescate.
import { NextRequest, NextResponse } from "next/server";
import { resolverConCarrera } from "@/lib/animax/carrera";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const slug = (sp.get("slug") || "").trim();
  const ep = parseInt(sp.get("ep") || "0", 10);
  const idioma = sp.get("idioma") === "sub" ? "sub" : "latino";
  if (!slug || !Number.isFinite(ep) || ep < 1) {
    return NextResponse.json(
      { ok: false, error: "parámetros inválidos (slug, ep)" },
      { status: 400 }
    );
  }
  try {
    const r = await resolverConCarrera(slug, ep, idioma);
    return NextResponse.json(r, {
      headers: r.caliente
        ? { "Cache-Control": "public, max-age=300, stale-while-revalidate=3600" }
        : { "Cache-Control": "no-store" },
    });
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : "carrera falló" },
      { status: 500 }
    );
  }
}
