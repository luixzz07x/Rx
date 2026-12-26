// GET /api/v1/mega — La jerarquía de servidores ANIMAX-MEGA.
//
//   ?slug=X&ep=N&nivel=megas
//       → los 2 servidores principales (LATINO / SUB) con sus totales
//   ?slug=X&ep=N&nivel=ultras&mega=latino
//       → los 11 ANIMAX-ULTRA del mega
//   ?slug=X&ep=N&nivel=normales&mega=latino&ultra=3
//       → los 50 Animax-Normal del ultra
//   ?slug=X&ep=N&nivel=animax&mega=latino&ultra=3&normal=12
//       → los 80 Animax (hojas reproducibles) del normal
//   ?slug=X&ep=N&nivel=hoja&mega=latino&ultra=3&normal=12&animax=34
//       → UNA hoja concreta
//   ?slug=X&ep=N&nivel=mejor&mega=latino
//       → la mejor hoja del mega (reproducción rápida)
import { NextResponse } from "next/server";
import {
  hojaDirecta,
  hojasAnimax,
  mejorHoja,
  resumenMegas,
  resumenNormales,
  resumenUltras,
  type IdMega,
} from "@/lib/animax/mega";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function GET(req: Request) {
  const url = new URL(req.url);
  const slug = url.searchParams.get("slug") || "";
  const ep = parseInt(url.searchParams.get("ep") || "", 10);
  const nivel = url.searchParams.get("nivel") || "megas";
  const megaBruto = (url.searchParams.get("mega") || "latino").toLowerCase();
  const mega: IdMega = megaBruto === "sub" ? "sub" : "latino";
  const ultra = parseInt(url.searchParams.get("ultra") || "1", 10);
  const normal = parseInt(url.searchParams.get("normal") || "1", 10);
  const animax = parseInt(url.searchParams.get("animax") || "1", 10);

  if (!slug || Number.isNaN(ep) || ep < 1) {
    return NextResponse.json({ ok: false, error: "slug o episodio inválidos" }, { status: 400 });
  }

  try {
    switch (nivel) {
      case "ultras": {
        const data = await resumenUltras(slug, ep, mega);
        return NextResponse.json({ ok: true, data });
      }
      case "normales": {
        const data = await resumenNormales(slug, ep, mega, ultra);
        return NextResponse.json({ ok: true, data });
      }
      case "animax": {
        const data = await hojasAnimax(slug, ep, mega, ultra, normal);
        return NextResponse.json({ ok: true, data });
      }
      case "hoja": {
        const hoja = await hojaDirecta(slug, ep, mega, ultra, normal, animax);
        if (!hoja) return NextResponse.json({ ok: false, error: "sin servidores en este idioma" }, { status: 404 });
        return NextResponse.json({ ok: true, data: { hoja } });
      }
      case "mejor": {
        const hoja = await mejorHoja(slug, ep, mega);
        if (!hoja) return NextResponse.json({ ok: false, error: "sin servidores en este idioma" }, { status: 404 });
        return NextResponse.json({ ok: true, data: { hoja } });
      }
      default: {
        const data = await resumenMegas(slug, ep);
        return NextResponse.json({ ok: true, data });
      }
    }
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : "error resolviendo la jerarquía" },
      { status: 500 }
    );
  }
}
