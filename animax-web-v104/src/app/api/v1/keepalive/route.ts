// GET /api/v1/keepalive — Mantener despierto el server de Render.
//
// Render GRATIS duerme el servicio a los 15 min sin tráfico y el
// "spinning up" tarda 30-60 s (mataría el objetivo de los 30 ms).
// Solución: un ping externo cada 10-14 min (cron-job.org gratis o
// el cron de render.yaml) a esta ruta, que responde 200 al instante
// y tocando rutas internas ligeras mantiene calientes los módulos
// (índice turbo, motor de carrera) en la RAM del proceso.
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
  // tráfico interno en background: no retrasa la respuesta
  for (const ruta of ["/api/v1/carrera/estado", "/api/v1/salud"]) {
    try {
      void fetch(`http://127.0.0.1:3000${ruta}`).catch(() => undefined);
    } catch {
      /* best-effort */
    }
  }
  return NextResponse.json(
    { ok: true, vivo: true, ts: Date.now() },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function HEAD() {
  return new Response(null, {
    status: 200,
    headers: { "Cache-Control": "no-store" },
  });
}
