// GET /api/v1/turbo/ver?slug=&ep= — REPRODUCCIÓN INSTANTÁNEA.
// Camino caliente (caché RAM): < 5 ms. Camino frío: dispara la
// resolución en background y devuelve calentando=true para que el
// reproductor muestre "preparando…" mientras la caché se llena
// (el cliente reintenta a los 800 ms y ya pilla el hit).
import { NextRequest, NextResponse } from "next/server";
import { seguro } from "@/lib/animax/ruta-segura";
import { obtener } from "@/lib/animax/cache";
import { servidoresUnificados } from "@/lib/animax/registro";
import { fuentesTurbo, calentarTurbo, turboListo } from "@/lib/animax/turbo";
import type { ServidorVideo } from "@/lib/animax/types";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function GET(req: NextRequest) {
  return seguro(async () => {

  const t0 = Date.now();
  const slug = req.nextUrl.searchParams.get("slug") || "";
  const ep = parseInt(req.nextUrl.searchParams.get("ep") || "1", 10);
  if (!slug || !Number.isFinite(ep) || ep < 1) {
    return NextResponse.json({ ok: false, error: "slug o episodio inválido" }, { status: 400 });
  }

  if (!turboListo()) await calentarTurbo();

  // 1 · HIT DE CACHÉ RAM — clave directa
  let hit = obtener<ServidorVideo[]>("servidores-v4", `${slug}#${ep}`);
  // 2 · claves equivalentes (ded: ↔ fuente~) — reutilización cruzada
  if ((!hit || hit.length === 0) && !slug.includes("~")) {
    const info = fuentesTurbo(slug);
    if (info) {
      for (const r of info.refs) {
        const alt = obtener<ServidorVideo[]>("servidores-v4", `${r.fuente}~${r.slugLocal}#${ep}`);
        if (alt && alt.length > 0) {
          hit = alt;
          break;
        }
      }
    }
  }
  if (hit && hit.length > 0) {
    return NextResponse.json(
      { ok: true, data: { episodio: ep, servidores: hit, ms: Date.now() - t0, origen: "turbo-ram" } },
      { headers: { "Cache-Control": "public, max-age=600", "X-Turbo-Ms": String(Date.now() - t0) } }
    );
  }

  // 3 · FRÍO: resolver en background y avisar al cliente (poll rápido).
  void servidoresUnificados(slug, ep).catch(() => undefined);
  return NextResponse.json(
    {
      ok: true,
      data: { episodio: ep, servidores: [], ms: Date.now() - t0, calentando: true, origen: "turbo-bg" },
    },
    { headers: { "Cache-Control": "no-store" } }
  );
  });
}
