// GET /api/v1/anime/{slug} — Detalle del anime + episodios.
// slug: "ded:{tituloNormalizado}" (deduplicado, multi-fuente),
//       "{fuente}~{slugLocal}" (una fuente concreta) o
//       "anilist:{id}" (ficha AniList descubierta por la búsqueda
//       híbrida — resuelve fuentes ON-DEMAND al abrirla).
// Detalle en paralelo de todas las fuentes → fusión de episodios →
// ENRIQUECIMIENTO: portada XL oficial, banner, estudio, año,
// puntuación, tráiler y sinopsis en español (AniList + IA; ver
// lib/animax/enriquecedor). El enriquecimiento bloquea la respuesta
// máx 2.5s; si tarda más sigue EN BACKGROUND (no se aborta).
import { NextResponse } from "next/server";
import { seguro } from "@/lib/animax/ruta-segura";
import { detalleUnificado } from "@/lib/animax/registro";
import {
  enriquecerAnime,
  fusionarConMeta,
  leerFila,
  necesitaEnriquecer,
  titulosEpisodios,
  sagaCompleta,
} from "@/lib/animax/enriquecedor";
import { limiteDoblajeAsync } from "@/lib/animax/doblaje";
import { sondearDoblajeOnDemand } from "@/lib/animax/doblaje-estado";
import { detalleConAniList, detalleOnDemand } from "@/lib/animax/descubrimiento";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function esperar(ms: number): Promise<void> {
  return new Promise((resolver) => setTimeout(resolver, ms));
}

export async function GET(_req: Request, ctx: { params: Promise<{ slug: string }> }) {
  return seguro(async () => {

  const { slug } = await ctx.params;
  // ?refrescar=1 → invalida el caché del detalle ANTES de resolver
  // (los totales fantasma de cuevana se corrigen al vuelo con el
  // total curado de franquicias; sin esto el usuario ve 6 h el viejo).
  const refrescar = new URL(_req.url).searchParams.get("refrescar") === "1";
  if (refrescar) {
    try {
      const { invalidar } = await import("@/lib/animax/cache");
      invalidar("detalle-v4", slug);
    } catch { /* nunca tumba */ }
  }

  // ── Fichas AniList (búsqueda híbrida) ─────────────────────
  if (slug.startsWith("anilist:")) {
    const r = await detalleConAniList(slug);
    if (!r.ok || !r.data) return NextResponse.json(r, { status: 404 });
    return NextResponse.json(r, {
      headers: { "Cache-Control": "public, max-age=600, stale-while-revalidate=3600" },
    });
  }

  const r = await detalleUnificado(slug);
  if (!r.ok || !r.data) {
    // FALLBACK on-demand: la fila existe pero sus fuentes ya no
    // responden (o nunca indexaron episodios) → se reintenta en
    // las fuentes vivas por título antes de rendirse.
    const rescate = await detalleOnDemand(slug);
    if (rescate?.ok && rescate.data) {
      return NextResponse.json(rescate, {
        headers: { "Cache-Control": "public, max-age=600, stale-while-revalidate=3600" },
      });
    }
    return NextResponse.json(r, { status: 404 });
  }

  // Gate: doramas/series/minidramas de acción real no existen en
  // AniList (es un catálogo de anime) — no se enriquecen.
  const tipo = (r.data.tipo || "").toLowerCase();
  if (!["dorama", "serie", "minidrama"].includes(tipo)) {
    const fila = await leerFila(slug);
    if (necesitaEnriquecer(fila)) {
      // Máx 2.5s bloqueando: la promesa de enriquecerAnime sigue
      // en background si pierde la carrera (NO se aborta).
      await Promise.race([enriquecerAnime(slug, r.data.titulo), esperar(2500)]);
    }
    const filaFinal = await leerFila(slug);
    const titulos = titulosEpisodios(slug);
    // rellena títulos de episodio si el detalle no los trae
    r.data = fusionarConMeta(r.data, filaFinal, titulos);
    // TEMPORADAS + FRONTERA LATINO: la saga COMPLETA (chips navegables
    // S1→S5 + películas) y el "latino hasta el N". Máx 4s de carrera;
    // si AniList tarda más, la ficha sigue sin chips (la petición
    // sigue en background y el caché la completa en el siguiente hit).
    r.data.latinoHasta = await limiteDoblajeAsync(r.data.titulo);
    const aid = r.data.anilistId ?? filaFinal?.anilistId ?? undefined;
    if (aid) {
      r.data.anilistId = aid;
      // FIX 2026-12: si el timeout de 4 s gana la carrera, Promise.race
      // resuelve `undefined` y `ts.length` lanzaba TypeError → la ficha
      // entera moría con 500 ("No se pudo abrir la ficha") aunque el
      // anime estuviera perfecto. Ahora se valida antes de leer.
      const ts = await Promise.race([sagaCompleta(aid), esperar(4000)]);
      if (Array.isArray(ts) && ts.length > 1) r.data.temporadas = ts;
    }
  }

  // FIX DOBLAJE ON-DEMAND: ficha SIN ninguna señal de doblaje
  // (sin fuentes latinas y sin frontera conocida) → sonda EN
  // BACKGROUND del episodio 1 contra todas las fuentes vivas
  // (red mega incluida). Si hay doblaje, la frontera sube y el
  // caché del detalle se invalida: la próxima visita muestra
  // los episodios como LATINO.
  const sinSenalDoblaje =
    (r.data.latinoHasta == null || r.data.latinoHasta === 0) &&
    !(r.data.fuentes ?? []).some((f) => f.idioma === "latino" || f.idioma === "dual");
  if (sinSenalDoblaje && (r.data.totalEpisodios ?? 0) >= 1 && r.data.episodios?.length) {
    void sondearDoblajeOnDemand(r.data.slug, r.data.titulo).catch(() => undefined);
  }

  // HTTP: una ficha con pocos episodios (fuente a medias) se cachea
  // poco tiempo en el borde; una completa, 1 h con revalidación.
  const pobre = (r.data.episodios?.length ?? 0) < 10;
  return NextResponse.json(r, {
    headers: {
      "Cache-Control": pobre
        ? "public, max-age=20, stale-while-revalidate=60"
        : "public, max-age=3600, stale-while-revalidate=21600",
    },
  });
  });
}
