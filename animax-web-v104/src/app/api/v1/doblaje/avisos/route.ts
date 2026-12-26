// GET /api/v1/doblaje/avisos — Alertas "ya salió en latino" pendientes
// de ver por el usuario (la app las consulta cada minuto y muestra el
// toast; al mostrarlas las marca como vistas vía PATCH /api/v1/doblaje).
import { NextResponse } from "next/server";
import { listarAvisos } from "@/lib/animax/doblaje-estado";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const data = await listarAvisos();
    return NextResponse.json(
      { ok: true, data },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch {
    return NextResponse.json({ ok: true, data: { pendientes: [], total: 0 } });
  }
}
