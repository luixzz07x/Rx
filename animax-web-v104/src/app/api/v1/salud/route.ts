// GET|POST /api/v1/salud — Sistema "siempre reproduce".
//  GET  → resumen de salud: fuentes vivas (estado/latencia), cuántas
//         caídas y el top de servidores por fiabilidad.
//  POST → fuerza una VERIFICACIÓN COMPLETA de fuentes (health-check +
//         descubrimiento de espejos) y devuelve el estado resultante.
import { NextResponse } from "next/server";
import { estadoSalud, verificarFuentes } from "@/lib/animax/salud";
import { scrapersActivos } from "@/lib/animax/registro";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET() {
  // estadoSalud nunca lanza: a lo sumo devuelve un resumen vacío.
  // "activas": fuentes del motor DISPONIBLES ahora mismo (incluye el
  // superpool despertado en caliente — la tabla FuenteViva solo
  // refleja la última verificación periódica y asusta con "0 vivas").
  const data = await estadoSalud();
  let activas = 0;
  try {
    activas = scrapersActivos().length;
  } catch {
    activas = data.fuentes?.length ?? 0;
  }
  return NextResponse.json({ ok: true, data: { ...data, activas } });
}

export async function POST() {
  // Verificación completa (await): fuentes caídas → espejos → mapa.
  await verificarFuentes();
  const data = await estadoSalud();
  return NextResponse.json({ ok: true, data });
}
