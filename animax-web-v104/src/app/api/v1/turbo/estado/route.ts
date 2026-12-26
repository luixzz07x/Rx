// GET /api/v1/turbo/estado — Transparencia total del motor:
// docs indexados, tokens, trigramas, boot ms, RAM estimada y
// los ms de la última consulta. El panel de estado de la app
// lo muestra para VERIFICAR el desafío de los 30 ms.
// Si el índice está frío → lo calienta; si está caliente →
// refresco incremental oportunista (lo pisa el job de 60 s).
import { NextResponse } from "next/server";
import { seguro } from "@/lib/animax/ruta-segura";
import {
  estadisticasTurbo,
  calentarTurbo,
  refrescarTurbo,
  turboListo,
  buscarTurbo,
} from "@/lib/animax/turbo";

export const dynamic = "force-dynamic";

export async function GET() {
  return seguro(async () => {

  if (!turboListo()) await calentarTurbo();
  else await refrescarTurbo();
  // Micro-benchmark: una consulta real para medir el motor en vivo
  const bench = buscarTurbo("one piece", { limite: 10 });
  return NextResponse.json({
    ok: true,
    data: {
      ...estadisticasTurbo(),
      benchmark: { consulta: "one piece", ms: bench.ms, resultados: bench.resultados.length },
      objetivoMs: 30,
      cumplido: bench.ms < 30,
    },
  });
  });
}
