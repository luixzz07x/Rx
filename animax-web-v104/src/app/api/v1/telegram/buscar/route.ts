// GET /api/v1/telegram/buscar?q=…
// Buscador de canales de Telegram (vía lyzem.com) + links t.me directos.
import { NextRequest, NextResponse } from "next/server";
import { buscarCanales, normalizarCanal } from "@/lib/animax/telegram";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams.get("q")?.trim() ?? "";
  if (q.length < 2) {
    return NextResponse.json({ ok: false, error: "Escribe al menos 2 caracteres" }, { status: 400 });
  }
  try {
    const canales = await buscarCanales(q);
    // si el input ya ES un canal válido, siempre va primero
    const directo = normalizarCanal(q);
    let lista = canales;
    if (directo && !canales.some((c) => c.canal.toLowerCase() === directo.canal.toLowerCase())) {
      lista = [{ canal: directo.canal }, ...canales];
    }
    return NextResponse.json({ ok: true, data: { canales: lista } });
  } catch {
    return NextResponse.json(
      { ok: false, error: "No se pudo buscar en Telegram ahora mismo" },
      { status: 502 }
    );
  }
}
