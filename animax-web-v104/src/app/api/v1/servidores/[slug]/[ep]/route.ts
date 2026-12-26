// GET /api/v1/servidores/{slug}/{ep} — Servidores de video del episodio.
// Extracción BAJO DEMANDA + caché 6 h + auto-selección del más rápido
// (prioridad Mp4Upload > YourUpload > StreamTape > Doodstream…).
import { NextResponse } from "next/server";
import { servidoresUnificados } from "@/lib/animax/registro";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function GET(
  _req: Request,
  ctx: { params: Promise<{ slug: string; ep: string }> }
) {
  const { slug, ep } = await ctx.params;
  const episodio = parseInt(ep, 10);
  if (!slug || Number.isNaN(episodio) || episodio < 1) {
    return NextResponse.json({ ok: false, error: "episodio inválido" }, { status: 400 });
  }
  // ?refrescar=1 → invalida el caché (links firmados caducados, p. ej.
  // mp4upload ~1 h vs caché de 6 h) y resuelve FRESH.
  const refrescar = new URL(_req.url).searchParams.get("refrescar") === "1";
  const r = await servidoresUnificados(slug, episodio, { refrescar });
  if (!r.ok) return NextResponse.json(r, { status: 404 });
  return NextResponse.json(r, {
    headers: { "Cache-Control": "public, max-age=3600, stale-while-revalidate=21600" },
  });
}
