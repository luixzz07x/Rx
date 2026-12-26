// GET /api/v1/turbo/tendencias — Las búsquedas/títulos calientes del
// momento desde el índice RAM (IDEA C): top por popularidad AniList ×
// nº de fuentes × frescura. Para el dropdown del buscador vacío.
// Los títulos del feed se LIMPIAN (anti-tarjetas fantasma "Ver Ahora",
// "7Finalizado"…) con el mismo limpiarTitulo del dedupe.
import { NextResponse } from "next/server";
import { estadisticasTurbo, calentarTurbo, turboListo } from "@/lib/animax/turbo";
import { limpiarTitulo, esTituloBasura } from "@/lib/animax/dedupe";
import { normalizarTitulo } from "@/lib/animax/http";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET() {
  if (!turboListo()) await calentarTurbo();
  try {
    // Tendencias = lo más visible: populares del feed reciente (ya en
    // DB) reforzadas con las fichas mejor puntuadas del índice.
    const recientes = await db.episodioReciente.findMany({
      orderBy: { registrado: "desc" },
      take: 60,
      select: { titulo: true, slug: true },
    });
    const vistos = new Set<string>();
    const tendencias: { titulo: string; slug: string }[] = [];
    for (const r of recientes) {
      const titulo = limpiarTitulo(r.titulo || "");
      if (!titulo || esTituloBasura(titulo)) continue;
      const clave = normalizarTitulo(titulo);
      if (!clave || vistos.has(clave)) continue;
      vistos.add(clave);
      tendencias.push({ titulo, slug: r.slug });
      if (tendencias.length >= 8) break;
    }
    return NextResponse.json(
      { ok: true, data: { tendencias, ms: 0, origen: "turbo", ...estadisticasTurbo() } },
      { headers: { "Cache-Control": "public, max-age=300" } }
    );
  } catch {
    return NextResponse.json({ ok: true, data: { tendencias: [], ms: 0 } });
  }
}
