// GET /api/v1/imagen?url={portada}
// Proxy de imágenes de portada: evita el bloqueo anti-hotlinking de
// Cloudflare (Sec-Fetch-*) de las fuentes. Caché 24 h en el cliente.
import { NextRequest, NextResponse } from "next/server";
import fuentesJson from "@/lib/animax/fuentes.json";

export const dynamic = "force-dynamic";

const CFG = fuentesJson as { fuentes: { baseUrl: string }[] };

const HOSTS_PERMITIDOS = new Set<string>([
  ...CFG.fuentes.map((f) => new URL(f.baseUrl).hostname.replace(/^www\./, "")),
  // CDN de metadatos oficiales (AniList): sin anti-hotlinking. Necesario
  // para que las portadas HD y banners enriquecidos (fase ficha PRO)
  // pasen por el proxy — sin esto el detalle los pide y recibe 403.
  "anilist.co",
]);

function hostPermitido(host: string): boolean {
  const h = host.replace(/^www\./, "");
  return [...HOSTS_PERMITIDOS].some((p) => h === p || h.endsWith("." + p));
}

export async function GET(req: NextRequest) {
  const url = req.nextUrl.searchParams.get("url");
  if (!url) return NextResponse.json({ ok: false, error: "url requerida" }, { status: 400 });
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return NextResponse.json({ ok: false, error: "url inválida" }, { status: 400 });
  }
  if (!/^https?:$/.test(u.protocol)) {
    return NextResponse.json({ ok: false, error: "protocolo inválido" }, { status: 400 });
  }
  // v9 · PROXY UNIVERSAL DE PORTADAS: la seguridad está en el
  // content-type (SOLO respuestas image/*) — la whitelist se quedaba
  // corta porque los CDN cambian de dominio constantemente.
  void hostPermitido;

  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 8000);
  try {
    const res = await fetch(u.toString(), {
      signal: ctrl.signal,
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36",
        Accept: "image/avif,image/webp,image/*,*/*;q=0.8",
        // Referer del propio CDN: rompe el anti-hotlinking.
        Referer: `${u.protocol}//${u.hostname}/`,
      },
    });
    if (!res.ok || !res.body) {
      return NextResponse.json({ ok: false, error: "imagen no disponible" }, { status: 502 });
    }
    const tipo = res.headers.get("content-type") || "image/jpeg";
    if (!tipo.startsWith("image/")) {
      return NextResponse.json({ ok: false, error: "no es una imagen" }, { status: 415 });
    }
    return new NextResponse(res.body, {
      status: 200,
      headers: {
        "Content-Type": tipo,
        "Cache-Control": "public, max-age=86400, immutable",
      },
    });
  } catch {
    return NextResponse.json({ ok: false, error: "imagen falló" }, { status: 502 });
  } finally {
    clearTimeout(t);
  }
}
