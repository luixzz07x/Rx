// POST /api/v1/carrera/precalentar { slug, eps: [1,2,3] }
// PRECALENTAMIENTO PREDICTIVO: mientras el usuario ve el episodio N,
// el backend corre la carrera del N-1 y N+1 en background. Cuando
// pulsa "Siguiente", el ganador ya está caliente en caché (~0 ms).
//
// También sirve de resolución especulativa: la ficha del anime
// dispara eps [1] (o el último visto) antes de que el usuario dé play.
import { NextRequest, NextResponse } from "next/server";
import { precalentarCarrera } from "@/lib/animax/carrera";

export const dynamic = "force-dynamic";
export const maxDuration = 15;

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { slug?: string; eps?: number[]; idioma?: string };
    const slug = (body.slug || "").trim();
    const eps = Array.isArray(body.eps)
      ? body.eps.map((n) => parseInt(String(n), 10)).filter((n) => Number.isFinite(n) && n >= 1)
      : [];
    if (!slug || eps.length === 0) {
      return NextResponse.json({ ok: false, error: "slug y eps requeridos" }, { status: 400 });
    }
    const idioma = body.idioma === "sub" ? "sub" : "latino";
    // fire-and-forget: no espera las carreras, solo las dispara
    precalentarCarrera(slug, eps.slice(0, 4), idioma);
    return NextResponse.json({ ok: true, disparadas: eps.slice(0, 4).length });
  } catch {
    return NextResponse.json({ ok: false, error: "cuerpo inválido" }, { status: 400 });
  }
}

// GET de conveniencia: /api/v1/carrera/precalentar?slug=…&eps=4,5
export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const slug = (sp.get("slug") || "").trim();
  const eps = (sp.get("eps") || "")
    .split(",")
    .map((n) => parseInt(n, 10))
    .filter((n) => Number.isFinite(n) && n >= 1);
  if (!slug || eps.length === 0) {
    return NextResponse.json({ ok: false, error: "slug y eps requeridos" }, { status: 400 });
  }
  const idioma = sp.get("idioma") === "sub" ? "sub" : "latino";
  precalentarCarrera(slug, eps.slice(0, 4), idioma);
  return NextResponse.json({ ok: true, disparadas: eps.slice(0, 4).length });
}
