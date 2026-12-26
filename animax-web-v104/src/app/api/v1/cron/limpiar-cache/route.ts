// POST/GET /api/v1/cron/limpiar-cache?namespaces=servidores-v4,carrera-v4
// Limpieza de caché (RAM + SQLite) por namespace. Sin namespaces,
// limpia los cachés de servidores y carrera (útil tras desplegar
// mejoras del motor: la próxima petición re-resuelve con el código
// nuevo en vez de servir resultados viejos).
import { NextRequest, NextResponse } from "next/server";
import { invalidar } from "@/lib/animax/cache";
import { seguro } from "@/lib/animax/ruta-segura";

export const dynamic = "force-dynamic";
export const maxDuration = 15;

const POR_DEFECTO = ["servidores-v4", "carrera-v4"];

async function limpiar(namespaces: string[]) {
  const limpiados = namespaces.filter((n) => /^[a-z0-9-]+$/i.test(n));
  for (const n of limpiados) invalidar(n);
  return limpiados;
}

export async function GET(req: NextRequest) {
  return seguro(async () => {
    const crudo = req.nextUrl.searchParams.get("namespaces") || "";
    const lista = crudo ? crudo.split(",").map((s) => s.trim()).filter(Boolean) : POR_DEFECTO;
    const limpiados = await limpiar(lista);
    return NextResponse.json({ ok: true, limpiados });
  });
}

export async function POST(req: NextRequest) {
  return GET(req);
}
