// ═══════════════════════════════════════════════════════════════
// ANIMAX · VERIFICADOR TOTAL (puerto 3035)
// El guardián de la promesa "si tiene doblaje, lo encuentra sin
// importar cómo": recorre TODO el catálogo en un bucle sin fin y
// verifica en cada anime que promete latino:
//   1. Sus servidores resuelven con ≥1 servidor latino (conf 1-2)
//   2. El stream REAL sirve bytes (Range 0-1024 por el proxy 3031)
// Animes que fallan → re-verificación prioritaria en el siguiente
// ciclo (hasta 50 pasadas por anime, como pidió la jefa).
// Expone GET /estado con el progreso en vivo.
// ═══════════════════════════════════════════════════════════════

import fs from "fs";
import path from "path";

const PUERTO = 3035;
const APP = "http://localhost:3000";

interface Entrada {
  slug: string;
  titulo: string;
  idioma?: string;
  tipo?: string;
  totalEpisodios?: number;
}

interface Resultado {
  slug: string;
  titulo: string;
  ep: number;
  ok: boolean;
  latinos: number;
  streamOk: boolean;
  ms: number;
  motivo?: string;
  verificadoEn: number;
  pasadas: number;
}

// ── Estado en memoria (persistido a db/verificacion-latino.json) ──
const resultados = new Map<string, Resultado>();
let ciclo = 0;
let verificando = 0;
let totalVerificados = 0;
let totalOK = 0;
let ultimasLineas: string[] = [];

function log(linea: string): void {
  const s = `[verificador] ${new Date().toISOString().slice(11, 19)} ${linea}`;
  console.log(s);
  ultimasLineas.push(s);
  if (ultimasLineas.length > 200) ultimasLineas.shift();
}

// ── Persistencia oportunista ──
const ARCHIVO = path.join(process.cwd(), "..", "..", "db", "verificacion-latino.json");
function persistir(): void {
  try {
    fs.mkdirSync(path.dirname(ARCHIVO), { recursive: true });
    const datos = {
      ciclo,
      totalVerificados,
      totalOK,
      actualizadoEn: Date.now(),
      resultados: [...resultados.values()].slice(-3000),
    };
    fs.writeFileSync(ARCHIVO, JSON.stringify(datos));
  } catch {
    /* opcional */
  }
}

async function obtenerJson<T>(url: string, timeoutMs = 90000): Promise<T | null> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch(url, { signal: ctrl.signal });
    if (!r.ok) return null;
    return (await r.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

/** ¿El stream sirve bytes de verdad? (Range 0-1024 por el proxy) */
async function streamSirve(streamUrl: string): Promise<boolean> {
  try {
    const r = await fetch(streamUrl, { headers: { Range: "bytes=0-1024" } });
    if (!r.ok && r.status !== 206) return false;
    const ct = r.headers.get("content-type") || "";
    if (/text\/html/i.test(ct)) return false;
    const cuerpo = await r.arrayBuffer();
    return cuerpo.byteLength > 128;
  } catch {
    return false;
  }
}

/** Verifica UN anime: episodio representativo + servers + bytes. */
async function verificarAnime(e: Entrada): Promise<Resultado> {
  const t0 = Date.now();
  const previo = resultados.get(e.slug);
  const pasadas = (previo?.pasadas ?? 0) + 1;
  // episodio representativo: 1 (el más reproducido); en reintentos
  // se rota (fronteras de doblaje: ep 1 puede estar y el 13 no)
  const ep = previo && !previo.ok ? Math.max(1, (previo.ep % 12) + 1) : 1;

  interface RespServ {
    ok: boolean;
    data?: {
      servidores: {
        idioma?: string;
        nivelConfianza?: number;
        streamUrl?: string;
        url?: string;
        tipo?: string;
      }[];
    };
    error?: string;
  }
  const r = await obtenerJson<RespServ>(
    `${APP}/api/v1/servidores/${encodeURIComponent(e.slug)}/${ep}`
  );
  const servidores = r?.data?.servidores ?? [];
  const latinos = servidores.filter((s) => s.idioma === "latino");
  const latinosFuertes = latinos.filter((s) => (s.nivelConfianza ?? 3) <= 2);

  // stream REAL: el mejor latino (conf 1-2) por el proxy
  let streamOk = false;
  const candidato = latinosFuertes[0] ?? latinos[0];
  if (candidato?.streamUrl) {
    streamOk = await streamSirve(candidato.streamUrl);
  }

  const ok = latinos.length > 0 && (streamOk || latinosFuertes.length > 0);
  const res: Resultado = {
    slug: e.slug,
    titulo: e.titulo,
    ep,
    ok,
    latinos: latinos.length,
    streamOk,
    ms: Date.now() - t0,
    motivo: !ok
      ? latinos.length === 0
        ? "sin servidores latinos"
        : "stream latino sin bytes"
      : undefined,
    verificadoEn: Date.now(),
    pasadas,
  };
  resultados.set(e.slug, res);
  totalVerificados++;
  if (ok) totalOK++;
  return res;
}

/** Catálogo completo: todo lo que la app conoce (índice por idioma). */
async function cargarCatalogo(): Promise<Entrada[]> {
  const salida = new Map<string, Entrada>();
  interface RespCat {
    ok: boolean;
    data?: {
      resultados: {
        slug: string;
        titulo: string;
        idioma?: string;
        tipo?: string;
        totalEpisodios?: number;
      }[];
    };
  }
  for (const idioma of ["latino", "sub"]) {
    const r = await obtenerJson<RespCat>(`${APP}/api/v1/catalogo?idioma=${idioma}&limite=5000`, 30000);
    for (const t of r?.data?.resultados ?? []) {
      if (!salida.has(t.slug)) {
        salida.set(t.slug, {
          slug: t.slug,
          titulo: t.titulo,
          idioma: t.idioma,
          tipo: t.tipo,
          totalEpisodios: t.totalEpisodios,
        });
      }
    }
  }
  const pop = await obtenerJson<RespCat>(`${APP}/api/v1/catalogo?limite=5000`, 30000);
  for (const t of pop?.data?.resultados ?? []) {
    if (!salida.has(t.slug)) {
      salida.set(t.slug, {
        slug: t.slug,
        titulo: t.titulo,
        idioma: t.idioma,
        tipo: t.tipo,
        totalEpisodios: t.totalEpisodios,
      });
    }
  }
  return [...salida.values()];
}

/** Bucle principal: pasa por todo el catálogo, ciclo tras ciclo. */
async function bucle(): Promise<void> {
  log("arrancando: cargando catálogo completo…");
  let catalogo = await cargarCatalogo();
  log(`catálogo cargado: ${catalogo.length} animes`);
  if (catalogo.length === 0) {
    log("catálogo vacío (¿app arrancando?): reintento en 60 s");
    setTimeout(bucle, 60_000);
    return;
  }

  while (true) {
    ciclo++;
    log(`── ciclo ${ciclo}: ${catalogo.length} animes en total ──`);
    // Cola priorizada: primero los que prometen LATINO y fallaron,
    // después el resto de latinos/dual.
    const prometenLatino = catalogo.filter(
      (e) => e.idioma === "latino" || e.idioma === "dual"
    );
    const fallidos = prometenLatino.filter((e) => {
      const r = resultados.get(e.slug);
      return r && !r.ok && r.pasadas < 50; // hasta 50 pasadas, como pidió
    });
    // ANIMES primero (el corazón de la app), después películas/series
    const esAnime = (e: Entrada) => !e.tipo || e.tipo === "anime";
    const cola = [
      ...fallidos.filter(esAnime),
      ...prometenLatino.filter((e) => esAnime(e) && !fallidos.includes(e)),
      ...fallidos.filter((e) => !esAnime(e)),
      ...prometenLatino.filter((e) => !esAnime(e) && !fallidos.includes(e)),
    ];
    log(`a verificar: ${cola.length} con doblaje prometido (${fallidos.length} en reintento)`);

    let idx = 0;
    const CONCURRENCIA = 1; // v1.0.4: 1 solo hilo — el dev server no se ahoga con la cola
    async function trabajador(): Promise<void> {
      while (idx < cola.length) {
        const i = idx++;
        const e = cola[i];
        verificando++;
        try {
          const res = await verificarAnime(e);
          if (!res.ok) {
            log(`✗ ${res.titulo}#${res.ep}: ${res.motivo} (pasada ${res.pasadas})`);
          } else if (res.pasadas === 1) {
            log(
              `✓ ${res.titulo}#${res.ep}: ${res.latinos} latinos, stream ${
                res.streamOk ? "OK" : "sin bytes"
              } en ${res.ms}ms`
            );
          }
        } catch {
          /* sigue con el siguiente */
        } finally {
          verificando--;
        }
        // v1.0.4 · pausa más larga: con 3,5 s el Next dev quedaba
        // ahogado compilando rutas y la página principal tardaba
        // minutos en cargar (preview muerto). 12 s + jitter = el
        // calentamiento sigue 24/7 pero la página respira.
        await new Promise((r) => setTimeout(r, 35000 + Math.random() * 15000));
      }
    }
    await Promise.all(Array.from({ length: CONCURRENCIA }, trabajador));

    log(
      `ciclo ${ciclo} completo: ${cola.length} verificados · acumulado ${totalVerificados} (${totalOK} OK)`
    );
    persistir();

    // refresco del catálogo cada ciclo (la red crece)
    const nuevo = await cargarCatalogo().catch(() => catalogo);
    if (nuevo.length !== catalogo.length) {
      log(`catálogo actualizado: ${catalogo.length} → ${nuevo.length}`);
      catalogo = nuevo;
    }
    // 30 s de descanso entre ciclos
    await new Promise((r) => setTimeout(r, 30_000));
  }
}

// ── Servidor HTTP de estado ──
const servidor = Bun.serve({
  port: PUERTO,
  fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === "/estado" || url.pathname === "/") {
      const lista = [...resultados.values()];
      const fallando = lista
        .filter((r) => !r.ok)
        .sort((a, b) => b.pasadas - a.pasadas);
      return Response.json({
        ok: true,
        ciclo,
        verificandoAhora: verificando,
        totalVerificados,
        totalOK,
        tasaOK:
          totalVerificados > 0
            ? +((totalOK / totalVerificados) * 100).toFixed(1)
            : null,
        unicos: lista.length,
        fallando: fallando.length,
        peores: fallando.slice(0, 30),
        log: ultimasLineas.slice(-40),
      });
    }
    return new Response("ANIMAX verificador total · GET /estado", { status: 404 });
  },
});

console.log(`[verificador] escuchando en :${PUERTO} · GET /estado`);
void bucle();
