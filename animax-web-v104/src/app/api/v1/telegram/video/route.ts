// GET /api/v1/telegram/video?c=<canal>&id=<postId>
// Resuelve el MP4 fresco de un post extraíble (token caduca ~1 h,
//  por eso NUNCA se cachea). El frontend recibe la URL directa +
//  la URL por nuestro proxy (con Range) para reproducir.
import { NextRequest, NextResponse } from "next/server";
import { resolverVideoTG } from "@/lib/animax/telegram";
import { urlProxy } from "@/lib/animax/extractores";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function GET(req: NextRequest) {
  const c = req.nextUrl.searchParams.get("c")?.trim() ?? "";
  const id = Number.parseInt(req.nextUrl.searchParams.get("id") ?? "", 10);
  if (!c || !Number.isFinite(id) || id <= 0) {
    return NextResponse.json({ ok: false, error: "Parámetros c e id requeridos" }, { status: 400 });
  }
  try {
    const video = await resolverVideoTG(c, id);
    if (!video) {
      return NextResponse.json(
        { ok: false, error: "El video no está disponible públicamente (ábrelo en Telegram)" },
        { status: 422 }
      );
    }
    return NextResponse.json({
      ok: true,
      data: {
        ...video,
        // proxy con soporte Range + sin CORS (para el reproductor),
        // por el mini-servicio de streaming (XTransformPort)
        streamUrl: urlProxy(video.mp4, "https://t.me/"),
      },
    });
  } catch {
    return NextResponse.json({ ok: false, error: "No se pudo resolver el video" }, { status: 502 });
  }
}
