// /api/v1/telegram/canal
//  GET    ?c=<canal>          → escanea el canal en vivo (o lee de la DB
//                               si está guardado y no se pide refrescar)
//  POST   { canal, accion }    → guardar (indexar en SQLite) | quitar
import { NextRequest, NextResponse } from "next/server";
import {
  escanearCanal,
  guardarCanal,
  normalizarCanal,
  postsGuardados,
  quitarCanal,
} from "@/lib/animax/telegram";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: NextRequest) {
  const c = req.nextUrl.searchParams.get("c")?.trim() ?? "";
  const refrescar = req.nextUrl.searchParams.get("refrescar") === "1";
  const limite = Number.parseInt(req.nextUrl.searchParams.get("limite") ?? "160", 10);
  const norm = normalizarCanal(c);
  if (!norm) {
    return NextResponse.json(
      { ok: false, error: "Canal inválido: usa @canal, t.me/canal o el nombre" },
      { status: 400 }
    );
  }
  const canal = norm.canal;

  // canal guardado sin refrescar → respuesta instantánea desde SQLite
  if (!refrescar) {
    const guardado = await db.canalTelegram.findUnique({ where: { canal } });
    if (guardado) {
      const posts = await postsGuardados(canal);
      return NextResponse.json({
        ok: true,
        data: {
          canal,
          nombre: guardado.nombre ?? undefined,
          guardado: true,
          posts,
          extraibles: posts.filter((p) => p.extraible).length,
          ultimaSync: guardado.ultimaSync?.toISOString(),
        },
      });
    }
  }

  try {
    const datos = await escanearCanal(canal, {
      refrescar,
      limite: Number.isFinite(limite) ? Math.min(Math.max(limite, 20), 400) : 160,
    });
    return NextResponse.json({
      ok: true,
      data: {
        canal,
        nombre: datos.nombre,
        guardado: false,
        maxPost: datos.maxPost,
        posts: datos.posts,
        restringidos: datos.restringidos,
        extraibles: datos.extraibles,
      },
    });
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : "No se pudo escanear el canal" },
      { status: 404 }
    );
  }
}

export async function POST(req: NextRequest) {
  let cuerpo: { canal?: string; accion?: string };
  try {
    cuerpo = (await req.json()) as { canal?: string; accion?: string };
  } catch {
    return NextResponse.json({ ok: false, error: "JSON inválido" }, { status: 400 });
  }
  const norm = normalizarCanal(cuerpo.canal ?? "");
  if (!norm) {
    return NextResponse.json({ ok: false, error: "Canal inválido" }, { status: 400 });
  }
  const canal = norm.canal;

  try {
    if (cuerpo.accion === "quitar") {
      const ok = await quitarCanal(canal);
      return NextResponse.json({ ok: true, data: { canal, quitado: ok } });
    }
    // guardar (escanea completo + indexa)
    const resumen = await guardarCanal(canal);
    // resumen (CanalGuardado) ya incluye "canal" con el mismo valor normalizado
    return NextResponse.json({ ok: true, data: { guardado: true, ...resumen } });
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : "No se pudo guardar el canal" },
      { status: 502 }
    );
  }
}
