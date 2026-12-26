// ─────────────────────────────────────────────────────────────
// ANIMAX · Protección de rutas API
// Envuelve los handlers GET para que NUNCA lancen un 500 crudo
// del framework: si el motor explota, el cliente recibe un JSON
// {ok:false, error} con status 502 y el log queda en el servidor.
// ─────────────────────────────────────────────────────────────
import { NextResponse } from "next/server";

export async function seguro<T>(
  handler: () => Promise<NextResponse> | NextResponse
): Promise<NextResponse> {
  try {
    return await handler();
  } catch (e) {
    const mensaje = e instanceof Error ? e.message : String(e);
    console.log(`[api] error controlado: ${mensaje}`);
    return NextResponse.json(
      { ok: false, error: `El motor no pudo responder (${mensaje.slice(0, 140)})` },
      { status: 502 }
    );
  }
}
