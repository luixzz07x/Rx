// GET /api/v1/descargas/{que} — ENTREGA 1-CLICK de la versión 1.0.1.
// v13 · Los archivos pesados (APK 48-52 MB) se sirven como ESTÁTICOS
// desde /public/descargas (servicio de archivos estáticos de Next,
// sin streaming por route handler → jamás se corta a mitad). Esta
// ruta solo REDIRIGE (302) para que los enlaces viejos sigan vivos
// y expone /estado con el inventario real.
import { NextResponse } from "next/server";
import fs from "node:fs";
import path from "node:path";

export const dynamic = "force-dynamic";

// Ruta relativa al proyecto: funciona igual en el sandbox y en
// cualquier despliegue (Render/VPS) sin rutas absolutas fijas.
const PUBLIC_DESC = path.join(process.cwd(), "public", "descargas");

const ARCHIVOS: Record<string, { archivo: string; url: string }> = {
  apk: { archivo: "ANIMAX-v1.0.1.apk", url: "/descargas/ANIMAX-v1.0.1.apk" },
  "apk-debug": { archivo: "ANIMAX-v1.0.1-debug.apk", url: "/descargas/ANIMAX-v1.0.1-debug.apk" },
  "codigo-android": {
    archivo: "ANIMAX-ANDROID-v1.0.1-codigo-fuente.zip",
    url: "/descargas/ANIMAX-ANDROID-v1.0.1-codigo-fuente.zip",
  },
  "codigo-web": {
    archivo: "ANIMAX-WEB-v1.0.2-render.zip",
    url: "/descargas/ANIMAX-WEB-v1.0.2-render.zip",
  },
};

function existe(nombre: string): { ok: boolean; tamano: number } {
  try {
    const st = fs.statSync(path.join(PUBLIC_DESC, nombre));
    return { ok: st.isFile() && st.size > 1024, tamano: st.size };
  } catch {
    return { ok: false, tamano: 0 };
  }
}

export async function GET(
  _req: Request,
  ctx: { params: Promise<{ que: string }> }
) {
  const { que } = await ctx.params;

  if (que === "estado") {
    return NextResponse.json({
      ok: true,
      data: {
        apk: existe(ARCHIVOS.apk.archivo),
        apkDebug: existe(ARCHIVOS["apk-debug"].archivo),
        codigoAndroid: existe(ARCHIVOS["codigo-android"].archivo),
        codigoWeb: existe(ARCHIVOS["codigo-web"].archivo),
        version: "1.0.2",
      },
    });
  }

  const destino = ARCHIVOS[que];
  if (!destino) {
    return NextResponse.json(
      { ok: false, error: "opciones: apk, apk-debug, codigo-android, codigo-web, estado" },
      { status: 400 }
    );
  }
  // 302 al estático: el navegador descarga con 1 click y el archivo
  // lo sirve el servidor de estáticos (soporta Range, reanuda, no muere).
  return NextResponse.redirect(new URL(destino.url, _req.url), 302);
}
