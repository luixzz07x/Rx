// POST /api/v1/turbo/precalentar — Calienta la caché de servidores
// de un episodio EN BACKGROUND. Lo llama la ficha del anime cuando
// se abre (ep 1 / siguiente a ver) y el reproductor (ep ± 1), para
// que al pulsar "Reproducir" el stream salga del caché RAM al
// instante. Responde SIEMPRE en < 5 ms (fire-and-forget).
import { NextResponse } from "next/server";
import { servidoresUnificados, detalleUnificado } from "@/lib/animax/registro";

export const dynamic = "force-dynamic";

interface CuerpoPrecalentar {
  slug?: string;
  ep?: number;
  /** también calienta el detalle de la ficha (opcional) */
  detalle?: boolean;
}

export async function POST(req: Request) {
  const t0 = Date.now();
  let cuerpo: CuerpoPrecalentar;
  try {
    cuerpo = (await req.json()) as CuerpoPrecalentar;
  } catch {
    return NextResponse.json({ ok: false, error: "cuerpo inválido" }, { status: 400 });
  }
  const { slug, ep } = cuerpo;
  if (!slug || !ep || ep < 1) {
    return NextResponse.json({ ok: false, error: "slug o ep inválido" }, { status: 400 });
  }
  // Resolución en background: llena la caché "servidores" L1+L2
  void servidoresUnificados(slug, ep).catch(() => undefined);
  if (cuerpo.detalle) void detalleUnificado(slug).catch(() => undefined);
  return NextResponse.json({ ok: true, data: { enCola: true, ms: Date.now() - t0 } });
}
