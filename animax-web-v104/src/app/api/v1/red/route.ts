// GET  /api/v1/red — Estado de la RED VIVA de fuentes ANIMAX:
//  · catalogo    · total de dominios candidatos (651+ del catálogo mega)
//  · vivos       · dominios verificados respondiendo AHORA
//  · descubiertos· nuevos dominios aprendidos de los enlaces de los vivos
//  · latinos/subs· desglose por idioma (el doblaje llega de aquí)
//  · topVivos    · los más rápidos con su idioma y origen
// POST /api/v1/red (o GET ?barrido=1) → dispara un barrido extra
// del daemon descubridor y devuelve el estado fresco.
import { NextRequest, NextResponse } from "next/server";
import { estadoRed, barrirRed } from "@/lib/animax/red/puente";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function GET(req: NextRequest) {
  const barrido = req.nextUrl.searchParams.get("barrido") === "1";
  let barridoRes: { ok: boolean; nuevosVivos?: number } | null = null;
  if (barrido) {
    barridoRes = await barrirRed(60);
  }
  const estado = estadoRed();
  return NextResponse.json({
    ok: true,
    data: estado,
    barrido: barridoRes,
    ms: 0,
  });
}

export async function POST() {
  const barridoRes = await barrirRed(60);
  const estado = estadoRed();
  return NextResponse.json({
    ok: true,
    data: estado,
    barrido: barridoRes,
  });
}
