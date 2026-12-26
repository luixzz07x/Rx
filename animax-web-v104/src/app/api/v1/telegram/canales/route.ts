// GET /api/v1/telegram/canales — canales guardados (SQLite).
import { NextResponse } from "next/server";
import { listarCanalesGuardados } from "@/lib/animax/telegram";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const canales = await listarCanalesGuardados();
    return NextResponse.json({ ok: true, data: { canales } });
  } catch {
    return NextResponse.json({ ok: true, data: { canales: [] } });
  }
}
