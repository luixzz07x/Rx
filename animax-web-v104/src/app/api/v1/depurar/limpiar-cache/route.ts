// POST /api/v1/depurar/limpiar-cache
// Limpia el caché L1 (RAM) + L2 (SQLite) de un anime concreto o de un
// namespace entero. Uso del verificador total y de mantenimiento:
// cuando una mejora del motor de caza cambia la estrategia, los
// resultados viejos (sin latino) deben re-resolverse al instante.
//
// Body: { slug?: string, ep?: number, namespace?: string, todo?: boolean }
//  - { slug, ep }        → "servidores-v4:{slug}#{ep}" + carreras
//  - { slug }            → todo el historial de ese slug (LIKE)
//  - { namespace }       → p. ej. "servidores-v4" completo
//  - { todo: true }      → servidores+carrera+anilist-refs completos
import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { invalidar } from "@/lib/animax/cache";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      slug?: string;
      ep?: number;
      namespace?: string;
      todo?: boolean;
    };
    const prefijos: string[] = [];
    let borradas = 0;

    if (body.todo) {
      prefijos.push("servidores-v4:", "carrera-v4:", "anilist-refs-v1:");
      // RAM también (namespace completo)
      invalidar("servidores-v4");
      invalidar("carrera-v4");
      invalidar("anilist-refs-v1");
    } else if (body.slug && Number.isFinite(body.ep)) {
      prefijos.push(`servidores-v4:${body.slug}#`);
      invalidar("servidores-v4", `${body.slug}#${body.ep}`);
      invalidar("carrera-v4", `carrera:${body.slug}:${body.ep}:latino`);
      invalidar("carrera-v4", `carrera:${body.slug}:${body.ep}:sub`);
    } else if (body.slug) {
      prefijos.push(`servidores-v4:${body.slug}`);
      invalidar("servidores-v4");
    } else if (body.namespace) {
      prefijos.push(`${body.namespace}:`);
      invalidar(body.namespace);
    }

    for (const p of prefijos) {
      const r = await db.cacheEntrada.deleteMany({
        where: { clave: { startsWith: p } },
      });
      borradas += r.count;
    }
    return NextResponse.json({ ok: true, borradas, prefijos });
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : "error" },
      { status: 500 }
    );
  }
}
