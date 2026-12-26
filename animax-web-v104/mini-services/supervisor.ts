// ─────────────────────────────────────────────────────────────
// ANIMAX · SUPERVISOR DE MINI-SERVICIOS (v1.0)
// ------------------------------------------------------------
// Mantiene VIVOS los 4 servicios laterales de la app:
//   :3031 streaming (proxy de bytes — EL CRÍTICO)
//   :3033 agregador (extracción con huella TLS curl)
//   :3034 red       (descubridor de dominios vivos)
//   :3035 verificador (verificación del catálogo)
//
// Por qué existe: el bug de producción «Recuperando señal»
// eterno ocurría porque el proxy de streaming :3031 NO estaba
// corriendo (nadie lo arrancaba tras un reinicio del sandbox) y
// TODAS las URLs de video apuntaban a un puerto muerto. Este
// supervisor:
//   · Arranca cada servicio si no responde /salud (o su puerto).
//   · Re-sondea cada 15 s.
//   · Nunca acumula duplicados: si hay 2 procesos del mismo
//     puerto, mata los más viejos.
//   · Log rotado simple en mini-services/supervisor.log.
//
// Uso:  bun mini-services/supervisor.ts   (ejecutar con nohup)
// ─────────────────────────────────────────────────────────────

import { execSync, spawn } from "child_process";
import * as fs from "fs";
import * as path from "path";

const RAIZ = path.join(import.meta.dir, "..");
const LOG = path.join(import.meta.dir, "supervisor.log");
const INTERVALO_MS = 15_000;

interface Servicio {
  nombre: string;
  dir: string;
  puerto: number;
  rutaSalud: string;
}

const SERVICIOS: Servicio[] = [
  { nombre: "streaming", dir: "streaming", puerto: 3031, rutaSalud: "/salud" },
  { nombre: "agregador", dir: "agregador", puerto: 3033, rutaSalud: "/salud" },
  { nombre: "red", dir: "red", puerto: 3034, rutaSalud: "/salud" },
  { nombre: "verificador", dir: "verificador", puerto: 3035, rutaSalud: "/estado" },
];

function log(msg: string): void {
  const linea = `[supervisor ${new Date().toISOString()}] ${msg}\n`;
  try {
    fs.appendFileSync(LOG, linea);
  } catch {
    /* disco lleno o permisos: no morir por un log */
  }
  console.log(linea.trimEnd());
}

async function vivo(s: Servicio): Promise<boolean> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 2500);
  try {
    const r = await fetch(`http://127.0.0.1:${s.puerto}${s.rutaSalud}`, {
      signal: ctrl.signal,
      cache: "no-store",
    });
    // cualquier respuesta HTTP (200/404) = proceso escuchando
    return r.status < 500;
  } catch {
    return false;
  } finally {
    clearTimeout(t);
  }
}

/** Mata procesos extra que escuchen el puerto (queda el más nuevo). */
function matarDuplicados(s: Servicio): void {
  try {
    const salida = execSync(`ss -tlnp 2>/dev/null | grep ":${s.puerto} " || true`, {
      encoding: "utf8",
    });
    const pids = [...salida.matchAll(/pid=(\d+)/g)].map((m) => parseInt(m[1], 10));
    if (pids.length > 1) {
      // deja el último (más nuevo), mata el resto
      for (const pid of pids.slice(0, -1)) {
        try {
          process.kill(pid, "SIGTERM");
          log(`${s.nombre}: duplicate pid=${pid} killed`);
        } catch {
          /* ya muerto */
        }
      }
    }
  } catch {
    /* ss no disponible: seguir sin dedup */
  }
}

function arrancar(s: Servicio): void {
  const dir = path.join(RAIZ, s.dir);
  if (!fs.existsSync(path.join(dir, "index.ts"))) {
    log(`${s.nombre}: index.ts missing, skip`);
    return;
  }
  log(`${s.nombre}: starting on :${s.puerto}`);
  const out = fs.openSync(path.join(dir, `${s.nombre}.log`), "a");
  const proc = spawn("bun", ["run", "dev"], {
    cwd: dir,
    detached: true,
    stdio: ["ignore", out, out],
    env: { ...process.env },
  });
  proc.unref();
  try {
    out.close();
  } catch {
    /* */
  }
}

async function ciclo(): Promise<void> {
  for (const s of SERVICIOS) {
    try {
      const ok = await vivo(s);
      if (!ok) {
        matarDuplicados(s);
        arrancar(s);
      }
    } catch (e) {
      log(`${s.nombre}: error del ciclo (${e})`);
    }
  }
}

async function main(): Promise<void> {
  log("supervisor UP · servicios: " + SERVICIOS.map((s) => `${s.nombre}:${s.puerto}`).join(" "));
  // ciclo inmediato y luego cada INTERVALO_MS
  void ciclo();
  setInterval(() => {
    void ciclo();
  }, INTERVALO_MS);
}

void main();
