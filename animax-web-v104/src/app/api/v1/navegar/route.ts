// GET /api/v1/navegar?url=… — NAVEGADOR WEB REAL (lado servidor).
// Busca la página pedida, reescribe el HTML para que cargue DENTRO
// de la app (iframe del modo navegador): enlaces y recursos pasan
// por este mismo endpoint y se neutralizan los frame-busters
// básicos. Es el motor del «modo navegador» de la app web.
import { NextResponse } from "next/server";
import { obtenerHttp } from "@/lib/animax/http";
import { hostPermitido, aprenderHosts } from "@/lib/animax/hosts";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

function absolutizar(base: string, u: string): string | null {
  try {
    return new URL(u, base).toString();
  } catch {
    return null;
  }
}

/** Reescribe un HTML para navegación dentro del iframe ANIMAX. */
function reescribirHtml(html: string, urlFinal: string): string {
  let salida = html;

  // cabeceras anti-iframe dentro del HTML
  salida = salida.replace(/<meta[^>]+http-equiv=["']?X-Frame-Options["']?[^>]*>/gi, "");
  salida = salida.replace(/<meta[^>]+http-equiv=["']?Content-Security-Policy["']?[^>]*>/gi, "");

  // recursos y enlaces → por el navegador interno
  salida = salida.replace(
    /(href|src)=["']([^"']+)["']/gi,
    (m: string, attr: string, valor: string) => {
      if (/^(data:|blob:|javascript:|#|mailto:|tel:)/i.test(valor)) return m;
      const abs = absolutizar(urlFinal, valor);
      if (!abs) return m;
      if (/^https?:\/\//i.test(abs)) {
        return `${attr}="/api/v1/navegar?url=${encodeURIComponent(abs)}"`;
      }
      return m;
    }
  );

  // <base> con la URL final: resuelve rutas relativas del sitio
  const baseTag = `<base href="${urlFinal}">`;
  if (/<head[^>]*>/i.test(salida)) {
    salida = salida.replace(/<head([^>]*)>/i, (m: string) => m + baseTag);
  } else {
    salida = baseTag + salida;
  }
  return salida;
}

export async function GET(req: Request) {
  const u = new URL(req.url);
  const objetivo = u.searchParams.get("url");
  if (!objetivo || !/^https?:\/\//i.test(objetivo)) {
    return NextResponse.json({ ok: false, error: "url requerida (http/https)" }, { status: 400 });
  }
  let host = "";
  try {
    host = new URL(objetivo).hostname;
  } catch {
    return NextResponse.json({ ok: false, error: "url inválida" }, { status: 400 });
  }
  if (!hostPermitido(host)) {
    // navegación abierta del usuario: el host se aprende al vuelo
    // (la whitelist estricta es para el proxy de VIDEO, no aquí).
    aprenderHosts([objetivo]);
  }

  try {
    const t0 = Date.now();
    const html = await obtenerHttp(objetivo, {
      timeoutMs: 15_000,
      headers: {
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "es-419,es;q=0.9,en;q=0.6",
      },
    });
    if (!html) {
      return NextResponse.json(
        { ok: false, error: "El sitio no respondió (puede bloquear proxies o estar caído)." },
        { status: 502 }
      );
    }
    const ms = Date.now() - t0;
    const reescrito = reescribirHtml(html, objetivo);
    return new Response(reescrito, {
      status: 200,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Animax-Navegacion": "1",
        "X-Animax-Ms": String(ms),
      },
    });
  } catch (e) {
    return NextResponse.json({ ok: false, error: `Fallo al cargar: ${String(e).slice(0, 140)}` }, { status: 502 });
  }
}
