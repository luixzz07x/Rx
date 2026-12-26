// GET|POST /api/v1/cron/refresh — Renueva el caché de "últimos
// episodios", reindexa, calienta destacados/franquicias y desde la
// fase TURBO refresca el índice RAM. El precalentado QUIRÚRGICO de
// episodios lo hace la UI (ficha → ep 1 y siguiente; player → ep ±1):
// calentar "a ciegas" desde el cron dispara scraping masivo que
// compite con la compilación y puede tumbar el proceso en free.
import { NextResponse } from "next/server";
import { seguro } from "@/lib/animax/ruta-segura";
import { invalidar } from "@/lib/animax/cache";
import { ultimosUnificados } from "@/lib/animax/registro";
import { calentarCurados } from "@/lib/animax/curados";
import { calentarFranquicias } from "@/lib/animax/franquicias";
import { verificarFuentes } from "@/lib/animax/salud";
import { sondearFronteras } from "@/lib/animax/doblaje-estado";
import { refrescarTurbo, estadisticasTurbo } from "@/lib/animax/turbo";
import { sembrarTopAniList } from "@/lib/animax/semilla";
import { barrirRed } from "@/lib/animax/red/puente";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function refrescar() {
  invalidar("ultimos");
  // SALUD DE FUENTES + SONDEO DE DOBLAJE en paralelo (fire-and-forget):
  // el mismo ciclo de 10 min verifica dominios vivos, descubre espejos
  // de las caídas y re-mide la frontera latino de 2 animes (la tabla
  // DoblajeEstado queda al día sin gastar requests de más).
  void verificarFuentes();
  const sondeo = sondearFronteras(2).catch(() => ({ revisados: 0, crecidos: [] }));
  const r = await ultimosUnificados();
  // Calienta los DESTACADOS curados y las FRANQUICIAS en background
  // (cache 6 h; las franquicias resuelven ~45 fichas con refs directas)
  calentarCurados();
  calentarFranquicias();
  // IDEA B · SEMILLA ANILIST TOP: fichas oficiales de lo más popular
  // (catálogo vivo aunque todas las fuentes hispanas caigan). 1×/día.
  void sembrarTopAniList().catch(() => undefined);
  // RED MEGA: barrido extra del descubridor de dominios (el daemon
  // también barre solo cada 15 s; esto lo empuja en cada cron).
  void barrirRed(60).catch(() => undefined);
  // TURBO: índice RAM al día (los episodios nuevos del feed entran
  // solos por la invalidación en vivo; esto es red de seguridad).
  const turbo = await refrescarTurbo();
  const stats = estadisticasTurbo();
  return {
    ok: true,
    episodios: r.data?.episodios?.length ?? 0,
    populares: r.data?.populares?.length ?? 0,
    ms: r.ms ?? 0,
    doblajeSondeado: (await sondeo).revisados,
    turbo: { docs: stats.docs, cambiados: turbo.cambiados, fuentes: stats.fuentes },
  };
}

export async function GET() {
  return seguro(async () => {

  return NextResponse.json(await refrescar());
  });
}

export async function POST() {
  return NextResponse.json(await refrescar());
}
