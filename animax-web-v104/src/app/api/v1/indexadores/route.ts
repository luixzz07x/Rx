// GET /api/v1/indexadores
// RED DE INDEXADORES ANIMAX · 88.000 indexadores organizados por
// grupos funcionales (búsqueda / capítulos / temporada / idiomas /
// calidades). Sin parámetros → resumen de la red. Con ?grupo= y/o
// ?mega= y ?pagina= → listado paginado. Con ?slug=&ep= → latido
// vivo de la red para ese episodio (qué grupos tienen stream).
import { NextRequest, NextResponse } from "next/server";
import {
  GRUPOS_INDEXADOR,
  conteoPorGrupo,
  listarIndexadores,
  resumenIndexadores,
  type GrupoIndexador,
} from "@/lib/animax/indexadores";
import { resumenMegas, type IdMega } from "@/lib/animax/mega";
import { conCache } from "@/lib/animax/cache";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: NextRequest) {
  const p = req.nextUrl.searchParams;
  const slug = p.get("slug");
  const ep = Math.max(1, Number.parseInt(p.get("ep") || "1", 10) || 1);

  // ── LATIDO VIVO: resumen + estado real de los 2 MEGA ──
  if (slug) {
    const datos = await conCache("indexadores-vivo-v1", `${slug}#${ep}`, async () => {
      const { megas } = await resumenMegas(slug, ep);
      return { megas };
    });
    const megas = datos.megas.map((m) => ({
      id: m.id,
      nombre: m.nombre,
      disponible: m.disponible,
      salud: m.salud,
      ms: m.ms,
    }));
    return NextResponse.json({
      ok: true,
      data: {
        resumen: resumenIndexadores(),
        megas,
        grupos: conteoPorGrupo(megas),
      },
    });
  }

  // ── LISTADO paginado por grupo/mega ──
  const grupoBruto = p.get("grupo") as GrupoIndexador | null;
  const megaBruto = p.get("mega") as IdMega | null;
  const grupo = grupoBruto && (GRUPOS_INDEXADOR as readonly string[]).includes(grupoBruto) ? grupoBruto : undefined;
  const mega = megaBruto === "latino" || megaBruto === "sub" ? megaBruto : undefined;

  if (grupo || mega || p.get("pagina")) {
    const pagina = Math.max(1, Number.parseInt(p.get("pagina") || "1", 10) || 1);
    const porPagina = Math.max(1, Number.parseInt(p.get("porPagina") || "120", 10) || 120);
    const lista = listarIndexadores({ grupo, mega, pagina, porPagina });
    return NextResponse.json({ ok: true, data: lista });
  }

  // ── RESUMEN de toda la red ──
  return NextResponse.json({ ok: true, data: resumenIndexadores() });
}
