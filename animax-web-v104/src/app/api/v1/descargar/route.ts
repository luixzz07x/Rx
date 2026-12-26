// GET /api/v1/descargar?url={video|embed}&ref={referer}&nombre={archivo}
// DESCARGA DE EPISODIOS: el botón "Descargar" del reproductor llama
// aquí. Misma resolución que /api/v1/stream (embed → directo, referer
// correcto) pero sirviendo con Content-Disposition attachment.
//  - MP4  → proxy directo del archivo (el navegador lo descarga)
//  - M3U8 → ffmpeg remux (HLS → MP4 sin re-codificar) por pipe
// z-ai NO interviene: solo proxy + ffmpeg.
import { NextRequest, NextResponse } from "next/server";
import { siguienteUA } from "@/lib/animax/http";
import { extraerDirecto } from "@/lib/animax/extractores";
import { hostPermitido, aprenderHosts } from "@/lib/animax/hosts";
import { spawn } from "child_process";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

function nombreSeguro(bruto: string | null): string {
  const base = (bruto || "ANIMAX")
    .replace(/[\\/:*?"<>|\r\n]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
  return `${base || "ANIMAX"}.mp4`;
}

export async function GET(req: NextRequest) {
  const url = req.nextUrl.searchParams.get("url");
  const ref = req.nextUrl.searchParams.get("ref") || undefined;
  const nombre = nombreSeguro(req.nextUrl.searchParams.get("nombre"));
  if (!url) {
    return NextResponse.json({ ok: false, error: "url requerido" }, { status: 400 });
  }

  let destino = url;
  let referer = ref;
  // Robustez: si el cliente pasó la ruta RELATIVA del proxy
  // (/api/v1/stream?url=…&ref=…), extrae la URL real.
  if (destino.startsWith("/")) {
    try {
      const rel = new URL(destino, "http://animax.local");
      destino = rel.searchParams.get("url") || destino;
      if (!referer) referer = rel.searchParams.get("ref") || undefined;
    } catch {
      /* se mantiene tal cual y fallará el parseo con 400 */
    }
  }
  try {
    const u = new URL(destino);
    if (!hostPermitido(u.hostname)) {
      return NextResponse.json({ ok: false, error: "host no permitido" }, { status: 403 });
    }
  } catch {
    return NextResponse.json({ ok: false, error: "url inválida" }, { status: 400 });
  }

  // Si es un embed, resuelve el enlace directo primero (como /stream)
  if (!/(\.(mp4|m3u8)(\?|$)|\/m3u8\/)/i.test(destino)) {
    const directo = await extraerDirecto(destino);
    if (directo) {
      destino = directo.url;
      aprenderHosts([directo.url]);
      if (!referer) referer = url;
      try {
        const u2 = new URL(destino);
        if (!hostPermitido(u2.hostname)) {
          return NextResponse.json({ ok: false, error: "host no permitido" }, { status: 403 });
        }
      } catch {
        return NextResponse.json({ ok: false, error: "url extraída inválida" }, { status: 500 });
      }
    }
  }

  const esHls = /\.m3u8(\?|$)/i.test(destino) || /\/m3u8\//i.test(destino);
  const cabeceras = new Headers({
    "Content-Disposition": `attachment; filename="${nombre.replace(/"/g, "")}"`,
    "Cache-Control": "no-store",
  });

  /* ── MP4: proxy directo (streaming al navegador) ── */
  if (!esHls) {
    try {
      const res = await fetch(destino, {
        headers: {
          "User-Agent": siguienteUA(),
          Accept: "*/*",
          ...(referer ? { Referer: referer } : {}),
        },
      });
      if (res.ok && res.body) {
        const tipo = res.headers.get("content-type") || "video/mp4";
        if (!/text\/html/i.test(tipo)) {
          cabeceras.set("Content-Type", "video/mp4");
          const len = res.headers.get("content-length");
          if (len) cabeceras.set("Content-Length", len);
          return new NextResponse(res.body, { status: 200, headers: cabeceras });
        }
      }
    } catch {
      /* se intenta ffmpeg como plan B */
    }
    // Plan B: ffmpeg también sabe descargar mp4 con referer
    return servirViaFfmpeg(destino, referer, cabeceras, false);
  }

  /* ── HLS: ffmpeg remux a MP4 (copy, sin re-codificar) ── */
  return servirViaFfmpeg(destino, referer, cabeceras, true);
}

function servirViaFfmpeg(
  destino: string,
  referer: string | undefined,
  cabeceras: Headers,
  esHls: boolean
): NextResponse {
  const args: string[] = [
    "-hide_banner",
    "-loglevel", "error",
    ...(referer ? ["-headers", `Referer: ${referer}\r\nUser-Agent: ${siguienteUA()}\r\n`] : []),
    "-user_agent", siguienteUA(),
    "-i", destino,
    "-c", "copy",
    "-bsf:a", "aac_adtstoasc",
    "-movflags", "frag_keyframe+empty_moov",
    "-f", "mp4",
    "pipe:1",
  ];

  const ffmpeg = spawn("ffmpeg", args);
  ffmpeg.on("error", () => {
    /* el stream se cierra solo; el cliente ve un archivo vacío */
  });

  cabeceras.set("Content-Type", "video/mp4");
  // longitud desconocida (chunked): el navegador muestra progreso indeterminado

  const flujo = new ReadableStream<Uint8Array>({
    start(controlador) {
      ffmpeg.stdout.on("data", (chunk: Buffer) => {
        controlador.enqueue(new Uint8Array(chunk));
      });
      ffmpeg.stdout.on("end", () => {
        try {
          controlador.close();
        } catch {
          /* ya cerrado */
        }
      });
      ffmpeg.stderr.on("data", () => {
        /* silencio: loglevel error */
      });
      ffmpeg.on("close", (codigo) => {
        if (codigo !== 0) {
          try {
            controlador.error(new Error(`ffmpeg terminó con código ${codigo}`));
          } catch {
            /* ya cerrado */
          }
        }
      });
    },
    cancel() {
      ffmpeg.kill("SIGKILL");
    },
  });

  // 422 si el HLS no se puede abrir: ffmpeg falla al instante y no hay datos
  return new NextResponse(flujo, { status: 200, headers: cabeceras });
}
