// GET /api/v1/descargar/enlaces?slug={slug}&ep={n}
// ENLACES DE DESCARGA DIRECTA de un episodio:
//   · urlDirecta  — el link REAL del CDN (mp4/m3u8 resuelto)
//   · urlProxy    — el mismo link servido por el proxy ANIMAX
//                   (funciona en el navegador aunque el CDN tenga
//                   anti-hotlinking: referer + huella correctos)
//   · urlDescarga — descarga con Content-Disposition attachment
//                   (MP4 directo · HLS remuxado a MP4 por ffmpeg)
//   · externos    — hosts de descarga (mega, 1fichier…)
// Sofia pidió acceso a los links directos: aquí están TODOS,
// etiquetados por idioma, servidor y calidad.
import { NextRequest, NextResponse } from "next/server";
import { servidoresUnificados } from "@/lib/animax/registro";
import { urlProxy } from "@/lib/animax/extractores";
import type { ServidorVideo } from "@/lib/animax/types";
import { conCache } from "@/lib/animax/cache";

export const dynamic = "force-dynamic";
export const maxDuration = 90;

export interface EnlaceDescarga {
  idioma: "latino" | "sub";
  servidor: string;
  tipo: "mp4" | "m3u8" | "mpd" | "embed" | "external";
  calidad: string;
  resuelto: boolean;
  /** Link REAL del CDN (si se pudo resolver). */
  urlDirecta?: string;
  /** Link vía proxy ANIMAX (reproducible en el navegador). */
  urlProxy: string;
  /** Link de descarga con attachment (MP4 / HLS→MP4). */
  urlDescarga: string;
  peso?: number; // confianza 0-100
  fuente: string;
}

function calidadDe(s: ServidorVideo): string {
  const m = /(\d{3,4})p/.exec(s.servidor || "");
  if (m) return `${m[1]}p`;
  if (s.tipo === "mpd") return "DASH · adaptable";
  if (s.tipo === "m3u8") return "HLS · HD";
  if (s.tipo === "mp4") return "MP4 · HD";
  return "Auto";
}

function refererDe(s: ServidorVideo): string | undefined {
  const m = /^(https?:\/\/[^/]+)/i.exec(s.url || "");
  return m ? `${m[1]}/` : undefined;
}

export async function GET(req: NextRequest) {
  const slug = req.nextUrl.searchParams.get("slug");
  const ep = Math.max(1, Number.parseInt(req.nextUrl.searchParams.get("ep") || "1", 10) || 1);
  if (!slug) {
    return NextResponse.json({ ok: false, error: "slug requerido" }, { status: 400 });
  }

  const datos = await conCache("descargas-v1", `${slug}#${ep}`, async () => {
    const r = await servidoresUnificados(slug, ep, { garantizarLatino: true });
    const servidores = r.ok ? (r.data?.servidores ?? []) : [];

    const enlaces: EnlaceDescarga[] = [];
    const externos: EnlaceDescarga[] = [];

    for (const s of servidores) {
      const base: EnlaceDescarga = {
        idioma: s.idioma === "latino" ? "latino" : "sub",
        servidor: s.servidor,
        tipo: s.tipo,
        calidad: calidadDe(s),
        resuelto: s.resuelto,
        urlDirecta: s.resuelto && /^https?:\/\//i.test(s.url) ? s.url : undefined,
        urlProxy: s.streamUrl || urlProxy(s.url, refererDe(s)),
        urlDescarga: "",
        peso: s.confianza,
        fuente: s.fuente,
      };
      // La descarga usa el proxy (maneja referer/anti-hotlink) y sirve
      // con attachment: MP4 tal cual · HLS lo remuxea ffmpeg a MP4.
      const params = new URLSearchParams({ url: s.url, nombre: `ANIMAX ${slug} E${ep}` });
      if (refererDe(s)) params.set("ref", refererDe(s) as string);
      base.urlDescarga = `/api/v1/descargar?${params.toString()}`;

      if (s.tipo === "external") externos.push(base);
      else enlaces.push(base);
    }

    // Los reproducibles primero: mp4 > m3u8 > mpd > embed
    const peso = (t: string): number =>
      t === "mp4" ? 0 : t === "m3u8" ? 1 : t === "mpd" ? 2 : 3;
    enlaces.sort((a, b) => peso(a.tipo) - peso(b.tipo) || (b.peso ?? 0) - (a.peso ?? 0));

    return { enlaces, externos, total: enlaces.length + externos.length };
  });

  return NextResponse.json({ ok: true, data: { episodio: ep, ...datos } });
}
