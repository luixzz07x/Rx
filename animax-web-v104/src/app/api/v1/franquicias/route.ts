// GET /api/v1/franquicias — Universos completos en español
// (One Piece + todas sus películas, Naruto completo, Rent a Girlfriend
// todas las temporadas, Dragon Ball…). Contrato consumido por la web.
//
// RESILIENCIA: la construcción completa (refs directas a latanime +
// monoschinos) puede tardar >60 s en frío. El route NO espera para
// siempre: devuelve lo que haya a los 25 s (entrada a entrada, las
// franquicias ya resueltas) mientras la build sigue en background —
// el cron la calienta cada 10 min y a partir de ahí sale del caché.
import { NextResponse } from "next/server";
import { seguro } from "@/lib/animax/ruta-segura";
import { franquiciasUnificadas } from "@/lib/animax/franquicias";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET() {
  return seguro(async () => {

  const build = franquiciasUnificadas();
  const r = await Promise.race([
    build,
    new Promise<null>((r) => setTimeout(() => r(null), 25000)),
  ]);
  if (r) {
    // datos completos: se puede cachear en el cliente 1 h
    return NextResponse.json(r, {
      headers: { "Cache-Control": "public, max-age=3600, stale-while-revalidate=21600" },
    });
  }
  // aún construyendo: NUNCA se cachea (el cliente re-pregunta en 15 s)
  return NextResponse.json(
    { ok: true, data: { franquicias: [] }, construyendo: true },
    { headers: { "Cache-Control": "no-store" } }
  );
  });
}
