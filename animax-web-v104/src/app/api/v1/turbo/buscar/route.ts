// GET /api/v1/turbo/buscar?q={query}&idioma=&tipo=&genero=&limite=
// BÚSQUEDA INSTANTÁNEA: 100 % RAM, jamás toca red ni disco.
// Responde SIEMPRE en < 30 ms con el índice caliente (ver turbo.ts).
// Contrato: data.resultados[] (compatible TarjetaHibrida) + data.ms.
import { NextRequest, NextResponse } from "next/server";
import { seguro } from "@/lib/animax/ruta-segura";
import { buscarTurbo, calentarTurbo, turboListo } from "@/lib/animax/turbo";
import type { Idioma } from "@/lib/animax/types";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  return seguro(async () => {

  const q = req.nextUrl.searchParams.get("q") || "";
  const idiomaParam = req.nextUrl.searchParams.get("idioma");
  const tipo = req.nextUrl.searchParams.get("tipo") || undefined;
  const genero = req.nextUrl.searchParams.get("genero") || undefined;
  const limite = Math.min(parseInt(req.nextUrl.searchParams.get("limite") || "24", 10) || 24, 60);
  const idioma: Idioma | undefined =
    idiomaParam === "latino" ? "latino" : idiomaParam === "sub" ? "sub" : undefined;

  // Índice frío (primer arranque): se calienta ahora (≈40 ms) — a partir
  // de aquí TODO responde desde RAM.
  if (!turboListo()) await calentarTurbo();

  const { resultados, ms, estrategia } = buscarTurbo(q, {
    idioma,
    tipo,
    genero,
    limite,
    incluirSinFuentes: true,
  });

  return NextResponse.json(
    {
      ok: true,
      data: { resultados, ms, estrategia, origen: "turbo" },
    },
    {
      headers: {
        "Cache-Control": "public, max-age=120, stale-while-revalidate=600",
        "X-Turbo-Ms": String(ms),
      },
    }
  );
  });
}
