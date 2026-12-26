// GET /api/v1/buscar?q={query}&ronda=2 — ULTRASEARCH
// Búsqueda HÍBRIDA en DOS RONDAS (fase "encuentra TODO de una"):
//
//  · Ronda 1 (sin ronda o ronda=1): AniList + fuentes activas, timeout
//    corto (3 s) — responde rápido con lo inmediato.
//  · Ronda 2 (ronda=2 · ULTRA): TODO el pool de fuentes (activas +
//    standby + familia Dooplay) con timeout extendido (8,5 s) y
//    re-escritura de caché — la app la dispara automáticamente unos
//    segundos después de mostrar la ronda 1, así el usuario primero
//    ve resultados YA y luego la lista se "engorda" sola.
//
//  · AniList (cerebro): ficha oficial SIEMPRE — portada XL, sinopsis
//    ES, géneros, score, año — aunque las fuentes hispanas caídas.
//  · Scrapers (dónde verlo): fuentes vivas + servers.
// Contrato compatible con la app móvil: data.resultados[] añade
// `disponible`, `puntuacion`, `anio`, `anilistId`, `formato`.
import { NextRequest, NextResponse } from "next/server";
import { seguro } from "@/lib/animax/ruta-segura";
import { buscarHibrido } from "@/lib/animax/descubrimiento";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: NextRequest) {
  return seguro(async () => {

  const q = req.nextUrl.searchParams.get("q") || "";
  const ronda = req.nextUrl.searchParams.get("ronda") || "1";
  const ultra = ronda === "2" || req.nextUrl.searchParams.get("ultra") === "1";
  const r = await buscarHibrido(q, ultra);
  return NextResponse.json(r, {
    headers: {
      "Cache-Control": ultra ? "no-store" : "public, max-age=120, stale-while-revalidate=600",
    },
  });
  });
}
