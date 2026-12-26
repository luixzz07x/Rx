// GET /api/v1/generos — Géneros disponibles (índice + lista base).
// TURBO: el conteo sale del índice RAM (0 ms); la caché L1/L2 solo
// cubre el arranque en frío.
import { NextResponse } from "next/server";
import { seguro } from "@/lib/animax/ruta-segura";
import { generosIndice } from "@/lib/animax/indice";
import { generosTurbo, calentarTurbo, turboListo } from "@/lib/animax/turbo";
import { conCache } from "@/lib/animax/cache";

export const dynamic = "force-dynamic";

const GENEROS_BASE = [
  "accion", "aventura", "comedia", "drama", "fantasia", "ciencia-ficcion", "misterio",
  "romance", "sobrenatural", "thriller", "deportes", "escolares", "isekai", "mecha",
  "militar", "musica", "psicologico", "slice-of-life", "espacial", "historico",
  "horror", "seinen", "shounen", "shoujo", "josei", "kodomo",
];

export async function GET() {
  return seguro(async () => {

  // Camino caliente: conteo directo del índice RAM
  if (!turboListo()) await calentarTurbo();
  if (turboListo()) {
    const delIndice = generosTurbo();
    const mapa = new Map<string, number>();
    for (const g of GENEROS_BASE) mapa.set(g, 0);
    for (const g of delIndice) {
      const clave = g.nombre.toLowerCase().replace(/[^a-zñ]+/g, "-").replace(/^-|-$/g, "");
      mapa.set(clave, Math.max(mapa.get(clave) || 0, g.total));
    }
    return NextResponse.json(
      {
        ok: true,
        data: {
          generos: [...mapa.entries()]
            .map(([nombre, total]) => ({ nombre, total }))
            .sort((a, b) => b.total - a.total),
        },
        origen: "turbo",
      },
      { headers: { "Cache-Control": "public, max-age=3600" } }
    );
  }
  const data = await conCache("generos", "lista", async () => {
    const delIndice = await generosIndice();
    const mapa = new Map<string, number>();
    for (const g of GENEROS_BASE) mapa.set(g, 0);
    for (const g of delIndice) {
      const clave = g.nombre.toLowerCase().replace(/[^a-zñ]+/g, "-").replace(/^-|-$/g, "");
      mapa.set(clave, Math.max(mapa.get(clave) || 0, g.total));
    }
    return {
      generos: [...mapa.entries()]
        .map(([nombre, total]) => ({ nombre, total }))
        .sort((a, b) => b.total - a.total),
    };
  });
  return NextResponse.json({ ok: true, data }, {
    headers: { "Cache-Control": "public, max-age=3600" },
  });
  });
}
