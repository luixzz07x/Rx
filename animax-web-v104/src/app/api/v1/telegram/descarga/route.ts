// GET /api/v1/telegram/descarga?c=<canal>&id=<postId>
// Descarga del MP4 de Telegram con Content-Disposition (guardar como…).
//  Resuelve el token fresco al vuelo y streamea con Range.
import { NextRequest, NextResponse } from "next/server";
import { resolverVideoTG } from "@/lib/animax/telegram";
import { siguienteUA } from "@/lib/animax/http";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function nombreArchivo(titulo: string, canal: string, id: number): string {
  const base = titulo
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9\s._-]/g, "")
    .replace(/\s+/g, "_")
    .slice(0, 60)
    .replace(/^[_.-]+|[_.-]+$/g, "");
  return `${base || `telegram_${canal}_${id}`}.mp4`;
}

export async function GET(req: NextRequest) {
  const c = req.nextUrl.searchParams.get("c")?.trim() ?? "";
  const id = Number.parseInt(req.nextUrl.searchParams.get("id") ?? "", 10);
  if (!c || !Number.isFinite(id) || id <= 0) {
    return NextResponse.json({ ok: false, error: "Parámetros c e id requeridos" }, { status: 400 });
  }
  const video = await resolverVideoTG(c, id);
  if (!video) {
    return NextResponse.json(
      { ok: false, error: "El video no está disponible públicamente para descargar" },
      { status: 422 }
    );
  }

  const range = req.headers.get("range") || undefined;
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 55_000);
  try {
    const res = await fetch(video.mp4, {
      signal: ctrl.signal,
      headers: {
        "User-Agent": siguienteUA(),
        Accept: "*/*",
        ...(range ? { Range: range } : {}),
      },
    });
    if (!res.ok && res.status !== 206) {
      return NextResponse.json({ ok: false, error: "El CDN de Telegram no respondió" }, { status: 502 });
    }
    const cab = new Headers();
    for (const h of ["content-type", "content-length", "content-range", "accept-ranges"]) {
      const v = res.headers.get(h);
      if (v) cab.set(h, v);
    }
    if (!cab.has("content-type")) cab.set("content-type", "video/mp4");
    cab.set("Content-Disposition", `attachment; filename="${nombreArchivo(video.titulo, c, id)}"`);
    cab.set("Accept-Ranges", "bytes");
    return new NextResponse(res.body, { status: res.status, headers: cab });
  } catch {
    return NextResponse.json({ ok: false, error: "Descarga falló" }, { status: 502 });
  } finally {
    clearTimeout(t);
  }
}
