// ─────────────────────────────────────────────────────────────
// ANIMAX · Instrumentación Next.js: arranque TURBO + job de fondo.
//
// IMPORTANTE: este archivo se compila TAMBIÉN para el Edge runtime,
// por lo que NO puede importar módulos con dependencias de Node
// (turbo.ts → http.ts → child_process). El calentamiento del índice
// RAM se hace por HTTP a los endpoints (runtime Node), que a su vez
// llaman a calentarTurbo()/refrescarTurbo().
//
//  1. A los 2 s del boot: GET /api/v1/turbo/estado → calienta el
//     índice TURBO completo a RAM (~40 ms para ~800 animes).
//  2. Cada 60 s: GET /api/v1/turbo/estado → refresco incremental
//     (el endpoint refresca si hace falta).
//  3. Cada 10 min: GET /api/v1/cron/refresh → renueva el feed de
//     "últimos episodios", verifica dominios vivos y CALIENTA los
//     streams de los episodios más recientes.
// ─────────────────────────────────────────────────────────────

export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;

  const PUERTO = process.env.PORT || 3000;

  async function tocar(url: string): Promise<Record<string, unknown> | null> {
    try {
      const r = await fetch(url, { cache: "no-store" });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return (await r.json()) as Record<string, unknown>;
    } catch (e) {
      console.log(`[animax-job] ${url} falló:`, (e as Error).message);
      return null;
    }
  }

  // 1 · ÍNDICE TURBO caliente YA (no espera a la primera búsqueda).
  //    La frescura posterior la garantiza la INVALIDACIÓN EN VIVO
  //    (turboUpsertTarjeta desde indexarAnime): no hace falta polling.
  setTimeout(() => {
    void tocar(`http://127.0.0.1:${PUERTO}/api/v1/turbo/estado`);
  }, 2000);

  // 2 · Job de refresco del feed (cada 10 min): renueva "últimos
  //    episodios", verifica dominios vivos y refresca el índice RAM.
  const INTERVALO = 10 * 60 * 1000;
  setTimeout(() => {
    void tocar(`http://127.0.0.1:${PUERTO}/api/v1/cron/refresh`).then((j) => {
      if (j) console.log(`[animax-job] refresco OK · ${j.episodios ?? 0} episodios`);
    });
  }, 8000);
  setInterval(() => {
    void tocar(`http://127.0.0.1:${PUERTO}/api/v1/cron/refresh`).then((j) => {
      if (j) console.log(`[animax-job] refresco OK · ${j.episodios ?? 0} episodios`);
    });
  }, INTERVALO);
}
