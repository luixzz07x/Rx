// GET /api/v1/turbo/sugerencias?q= — Autocompletado instantáneo para
// el dropdown del header. Pura RAM: títulos + portada + idioma.
import { NextRequest, NextResponse } from "next/server";
import { seguro } from "@/lib/animax/ruta-segura";
import { sugerenciasTurbo, calentarTurbo, turboListo } from "@/lib/animax/turbo";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  return seguro(async () => {

  const q = req.nextUrl.searchParams.get("q") || "";
  const limite = Math.min(parseInt(req.nextUrl.searchParams.get("limite") || "8", 10) || 8, 12);
  if (!turboListo()) await calentarTurbo();
  const { sugerencias, ms } = sugerenciasTurbo(q, limite);
  return NextResponse.json(
    { ok: true, data: { sugerencias, ms, origen: "turbo" } },
    { headers: { "Cache-Control": "public, max-age=120, stale-while-revalidate=600" } }
  );
  });
}
