// /api/v1/doblaje — Frontera de doblaje latino DINÁMICA + avisos.
//  GET    ?slug=ded:...        → { frontera, suscrito, notificado }
//  POST   {slug, titulo, portada} → crear "Avisarme en Latino" (idea 31)
//  DELETE ?slug=ded:...        → quitar el aviso
//  PATCH  {slug}               → marcar la alerta como vista
import { NextResponse } from "next/server";
import {
  avisoDe,
  crearAviso,
  quitarAviso,
  marcarAvisoVisto,
} from "@/lib/animax/doblaje-estado";

export const dynamic = "force-dynamic";

function slugValido(s: unknown): s is string {
  return typeof s === "string" && s.length > 1 && s.length <= 300;
}

export async function GET(req: Request) {
  const slug = new URL(req.url).searchParams.get("slug");
  if (!slugValido(slug)) {
    return NextResponse.json({ ok: false, error: "slug requerido" }, { status: 400 });
  }
  try {
    const estado = await avisoDe(slug);
    return NextResponse.json({ ok: true, data: estado });
  } catch {
    return NextResponse.json({ ok: true, data: { suscrito: false, notificado: false } });
  }
}

export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      slug?: unknown;
      titulo?: unknown;
      portada?: unknown;
    };
    if (!slugValido(body.slug) || typeof body.titulo !== "string" || !body.titulo.trim()) {
      return NextResponse.json({ ok: false, error: "slug y titulo requeridos" }, { status: 400 });
    }
    const r = await crearAviso({
      slug: body.slug,
      titulo: body.titulo.trim(),
      portada: typeof body.portada === "string" ? body.portada : undefined,
    });
    return NextResponse.json({ ok: true, data: r });
  } catch {
    return NextResponse.json({ ok: false, error: "no se pudo crear el aviso" }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  const slug = new URL(req.url).searchParams.get("slug");
  if (!slugValido(slug)) {
    return NextResponse.json({ ok: false, error: "slug requerido" }, { status: 400 });
  }
  try {
    await quitarAviso(slug);
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}

export async function PATCH(req: Request) {
  try {
    const body = (await req.json().catch(() => ({}))) as { slug?: unknown };
    if (!slugValido(body.slug)) {
      return NextResponse.json({ ok: false, error: "slug requerido" }, { status: 400 });
    }
    await marcarAvisoVisto(body.slug);
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
