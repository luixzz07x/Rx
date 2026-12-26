// POST /api/v1/salud/reporte — El reproductor del usuario informa de
// si un servidor funcionó o falló (estilo Seekee): {"clave","exito"}.
// Alimenta el ranking de fiabilidad (ServidorStats) para degradar los
// servidores que fallan EN el navegador aunque la sonda pasara.
// Respuesta SIEMPRE {ok:true} 200 (beacon fire-and-forget del player:
// no debe lanzar errores en consola ni reintentos).
import { NextResponse } from "next/server";
import { registrarExitoServidor, registrarFalloServidor } from "@/lib/animax/salud";

export const dynamic = "force-dynamic";

/** Clave válida: "fuente:servidor" (p. ej. "tioanime:mp4upload"),
 *  3-80 chars, solo letras/números/._- en cada mitad. */
const RE_CLAVE = /^[a-z0-9][a-z0-9._-]*:[a-z0-9][a-z0-9._-]*$/i;

export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      clave?: unknown;
      exito?: unknown;
    };
    const clave = typeof body.clave === "string" ? body.clave.trim() : "";
    // Validación: sin clave, demasiado larga o formato raro → se ignora
    // en silencio (el reporte nunca debe romper nada).
    if (!clave || clave.length > 80 || !RE_CLAVE.test(clave)) {
      return NextResponse.json({ ok: true });
    }
    if (body.exito === true) {
      await registrarExitoServidor(clave);
    } else {
      await registrarFalloServidor(clave);
    }
    return NextResponse.json({ ok: true });
  } catch {
    // Failover silencioso total: siempre 200 {ok:true}
    return NextResponse.json({ ok: true });
  }
}
