"use client";

/* ============================================================
 * ANIMAX · HOJA MEGA («servidores dentro de servidores»)
 * ------------------------------------------------------------
 * La jerarquía pedida a mano:
 *
 *   ANIMAX-MEGA [LATINO]  ┐ los 2 servidores principales;
 *   ANIMAX-MEGA [SUB]     ┘ cada uno contiene 11 ANIMAX-ULTRA
 *
 *   ANIMAX-ULTRA (y 1..10)  → 50 Animax-Normal cada uno
 *   Animax-Normal (1..50)   → 80 Animax cada uno
 *   Animax (1..80)          → hoja real: stream del pool completo
 *
 *   44.000 servidores por MEGA · 88.000 en total.
 *
 * Navegación por niveles (drill-down) con migas de pan, barras
 * de salud, búsqueda numérica y reproducción rápida en cada
 * nivel (el motor de carrera elige el mejor del grupo).
 * ============================================================ */

import { useEffect, useMemo, useState } from "react";
import {
  useMegaAnimax,
  useMegaMegas,
  useMegaNormales,
  useMegaUltras,
  type HojaAnimax,
  type IdMega,
} from "./api";
import { HojaInferior, Sello, SCROLL_OCULTO } from "./nucleo";
import {
  IconoCheque,
  IconoChevronDer,
  IconoFlechaAtras,
  IconoIdioma,
  IconoPlay,
  IconoServidor,
} from "./iconos";

export type IdiomaServidor = "latino" | "sub";

type Nivel = "megas" | "ultras" | "normales" | "animax";

const fmt = new Intl.NumberFormat("es");

/** Barra de salud (0-100) con el naranja ANIMAX. */
function BarraSalud({ valor }: { valor: number }) {
  const v = Math.max(0, Math.min(100, valor));
  const color =
    v >= 75 ? "bg-emerald-400" : v >= 45 ? "bg-[#FF7A1A]" : "bg-red-400";
  return (
    <span className="flex items-center gap-1.5" role="img" aria-label={`Salud ${v}%`}>
      <span className="h-1.5 w-14 overflow-hidden rounded-full bg-white/10">
        <span className={`block h-full rounded-full ${color}`} style={{ width: `${v}%` }} />
      </span>
      <span className="text-[10px] font-bold tabular-nums text-zinc-500">{v}%</span>
    </span>
  );
}

/** Migas de pan: ANIMAX-MEGA [LATINO] › ANIMAX-ULTRA3 › Normal 12 */
function Migas({
  ruta,
  onSaltar,
}: {
  ruta: { nombre: string; nivel: Nivel }[];
  onSaltar: (nivel: Nivel) => void;
}) {
  return (
    <nav aria-label="Ruta de servidores" className="flex flex-wrap items-center gap-1">
      {ruta.map((r, i) => {
        const ultimo = i === ruta.length - 1;
        return (
          <span key={r.nivel + r.nombre} className="flex items-center gap-1">
            {i > 0 && <IconoChevronDer tamano={11} className="text-zinc-600" />}
            <button
              type="button"
              disabled={ultimo}
              onClick={() => onSaltar(r.nivel)}
              className={`rounded-full px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide transition-colors ${
                ultimo
                  ? "bg-[#FF4D00]/15 text-[#FF7A1A]"
                  : "text-zinc-400 hover:bg-white/5 hover:text-white"
              }`}
            >
              {r.nombre}
            </button>
          </span>
        );
      })}
    </nav>
  );
}

function FilasCargando({ n, texto }: { n: number; texto: string }) {
  return (
    <div className="space-y-2" aria-busy="true" aria-label={texto}>
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className="h-16 animate-pulse rounded-2xl bg-[#16161C]" />
      ))}
      <p className="pt-1 text-center text-[11px] font-medium text-zinc-600">{texto}</p>
    </div>
  );
}

/* ── Nivel 1 · los 2 MEGA ─────────────────────────────────── */

function TarjetaMega({
  nombre,
  descripcion,
  disponible,
  salud,
  hojas,
  activo,
  onReproducir,
  onExplorar,
}: {
  nombre: string;
  descripcion: string;
  disponible: boolean;
  salud: number;
  hojas: number;
  activo: boolean;
  onReproducir: () => void;
  onExplorar: () => void;
}) {
  const esLatino = nombre.includes("LATINO");
  return (
    <div
      className={`rounded-2xl border p-4 transition-all ${
        activo
          ? "border-[#FF4D00]/60 bg-[#FF4D00]/10"
          : disponible
            ? "border-white/8 bg-[#16161C] hover:border-[#FF4D00]/35"
            : "border-white/5 bg-[#121217] opacity-50"
      }`}
    >
      <div className="flex items-center gap-4">
        <span
          className={`flex h-14 w-14 shrink-0 items-center justify-center rounded-full ${
            activo
              ? "bg-gradient-to-br from-[#FF7A1A] to-[#E03D00] text-[#200A00] shadow-[0_8px_28px_-8px_#FF4D00AA]"
              : esLatino
                ? "bg-[#FF4D00]/12 text-[#FF4D00]"
                : "bg-white/8 text-zinc-300"
          }`}
        >
          {esLatino ? <IconoIdioma tamano={26} /> : <IconoServidor tamano={24} />}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm font-black tracking-wide text-white">{nombre}</p>
            {activo && <Sello tono="senal">En uso</Sello>}
          </div>
          <p className="mt-0.5 truncate text-[11px] font-medium text-zinc-500">{descripcion}</p>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
            <BarraSalud valor={disponible ? salud : 0} />
            <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-600">
              {fmt.format(hojas)} servidores dentro
            </span>
          </div>
        </div>
      </div>
      <div className="mt-3 flex gap-2">
        <button
          type="button"
          disabled={!disponible}
          onClick={onReproducir}
          className="flex h-10 flex-1 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#FF7A1A] to-[#E03D00] text-xs font-black uppercase tracking-wider text-[#200A00] transition-all active:scale-[0.98] disabled:opacity-40"
        >
          <IconoPlay tamano={14} /> Reproducir
        </button>
        <button
          type="button"
          disabled={!disponible}
          onClick={onExplorar}
          className="flex h-10 items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-black/30 px-4 text-xs font-black uppercase tracking-wider text-zinc-300 transition-all hover:border-[#FF4D00]/40 hover:text-white active:scale-[0.98] disabled:opacity-40"
        >
          Explorar <IconoChevronDer tamano={13} />
        </button>
      </div>
    </div>
  );
}

/* ── Componente principal ─────────────────────────────────── */

export function HojaMega({
  abierta,
  onCerrar,
  slug,
  ep,
  tituloAnime,
  idiomaActivo,
  onElegirIdioma,
  onElegirHoja,
}: {
  abierta: boolean;
  onCerrar: () => void;
  slug: string;
  ep: number;
  tituloAnime: string;
  /** Idioma que se está reproduciendo ahora. */
  idiomaActivo: IdiomaServidor | null;
  /** Reproducción rápida: el motor de carrera con el mejor del MEGA. */
  onElegirIdioma: (idioma: IdiomaServidor) => void;
  /** Reproducir UNA hoja «Animax N» concreta. */
  onElegirHoja: (hoja: HojaAnimax) => void;
}) {
  const [nivel, setNivel] = useState<Nivel>("megas");
  const [megaSel, setMegaSel] = useState<IdMega | null>(null);
  const [ultraSel, setUltraSel] = useState<number | null>(null);
  const [normalSel, setNormalSel] = useState<number | null>(null);
  const [filtro, setFiltro] = useState("");

  // Al abrir la hoja se empieza siempre en el nivel MEGA.
  // (patrón lint-safe: el reset va diferido a un tick)
  useEffect(() => {
    if (!abierta) return;
    const t = setTimeout(() => {
      setNivel("megas");
      setMegaSel(null);
      setUltraSel(null);
      setNormalSel(null);
      setFiltro("");
    }, 0);
    return () => clearTimeout(t);
  }, [abierta]);

  const megas = useMegaMegas(slug, ep, abierta);
  const ultras = useMegaUltras(slug, ep, megaSel, abierta && nivel !== "megas");
  const normales = useMegaNormales(
    slug,
    ep,
    megaSel,
    ultraSel,
    abierta && (nivel === "normales" || nivel === "animax")
  );
  const hojas = useMegaAnimax(
    slug,
    ep,
    megaSel,
    ultraSel,
    normalSel,
    abierta && nivel === "animax"
  );

  /* v17 · AUTORREINTENTO SILENCIOSO: si un nivel falla al cargar, se
   * reintenta solo cada 2.5 s — nunca un callejón sin salida. */
  useEffect(() => {
    const conError = megas.isError || ultras.isError || normales.isError || hojas.isError;
    if (!conError) return;
    const t = setTimeout(() => {
      if (megas.isError) void megas.refetch();
      if (ultras.isError) void ultras.refetch();
      if (normales.isError) void normales.refetch();
      if (hojas.isError) void hojas.refetch();
    }, 2500);
    return () => clearTimeout(t);
  }, [megas.isError, megas.refetch, ultras.isError, ultras.refetch, normales.isError, normales.refetch, hojas.isError, hojas.refetch]);

  const irA = (n: Nivel) => {
    setNivel(n);
    setFiltro("");
    if (n === "megas") {
      setMegaSel(null);
      setUltraSel(null);
      setNormalSel(null);
    } else if (n === "ultras") {
      setUltraSel(null);
      setNormalSel(null);
    } else if (n === "normales") {
      setNormalSel(null);
    }
  };

  const normalesFiltradas = useMemo(() => {
    const lista = normales.data?.normales ?? [];
    if (!filtro.trim()) return lista;
    const f = filtro.trim().toLowerCase();
    return lista.filter((n) => n.nombre.toLowerCase().includes(f) || String(n.idx) === f);
  }, [normales.data, filtro]);

  const hojasFiltradas = useMemo(() => {
    const lista = hojas.data?.hojas ?? [];
    if (!filtro.trim()) return lista;
    const f = filtro.trim().toLowerCase();
    return lista.filter((h) => h.nombre.toLowerCase().includes(f) || String(h.idx) === f);
  }, [hojas.data, filtro]);

  const ruta: { nombre: string; nivel: Nivel }[] = useMemo(() => {
    const salida: { nombre: string; nivel: Nivel }[] = [];
    if (megaSel) salida.push({ nombre: `MEGA [${megaSel === "latino" ? "LATINO" : "SUB"}]`, nivel: "ultras" });
    if (ultraSel)
      salida.push({
        nombre: ultras.data?.ultras.find((u) => u.idx === ultraSel)?.nombre ?? `ULTRA ${ultraSel}`,
        nivel: "normales",
      });
    if (normalSel) salida.push({ nombre: hojas.data?.normal ?? `Normal ${normalSel}`, nivel: "animax" });
    return salida;
  }, [megaSel, ultraSel, normalSel, ultras.data, hojas.data]);

  const tituloHoja =
    nivel === "megas"
      ? "Servidores ANIMAX-MEGA"
      : nivel === "ultras"
        ? `Dentro de ${megaSel === "latino" ? "ANIMAX-MEGA [LATINO]" : "ANIMAX-MEGA [SUB]"}`
        : nivel === "normales"
          ? `Dentro de ${ultras.data?.ultras.find((u) => u.idx === ultraSel)?.nombre ?? "ANIMAX-ULTRA"}`
          : `Dentro de ${hojas.data?.normal ?? `Animax-Normal ${normalSel}`}`;

  return (
    <HojaInferior
      abierta={abierta}
      onCerrar={onCerrar}
      titulo={tituloHoja}
      subtitulo={`${tituloAnime} · Episodio ${ep}`}
      icono={<IconoServidor tamano={26} />}
    >
      <div className="space-y-4 pb-2">
        {/* Migas + botón atrás (niveles profundos) */}
        {nivel !== "megas" && (
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() =>
                irA(
                  nivel === "ultras"
                    ? "megas"
                    : nivel === "normales"
                      ? "ultras"
                      : "normales"
                )
              }
              className="flex items-center gap-1.5 rounded-full border border-white/10 bg-black/30 px-3 py-1.5 text-[11px] font-black uppercase tracking-wider text-zinc-300 transition-colors hover:border-[#FF4D00]/40 hover:text-white"
            >
              <IconoFlechaAtras tamano={13} /> Atrás
            </button>
            <Migas ruta={ruta} onSaltar={irA} />
          </div>
        )}

        {/* ══ NIVEL 1 · MEGAS ══ */}
        {nivel === "megas" &&
          (megas.isLoading ? (
            <FilasCargando n={2} texto="Contando los servidores de cada MEGA…" />
          ) : megas.isError || !megas.data ? (
            <p className="rounded-2xl border border-white/5 bg-[#121217] p-4 text-xs text-zinc-400">
              Reconectando con la jerarquía de servidores…{" "}
              <button
                type="button"
                onClick={() => void megas.refetch()}
                className="font-bold text-[#FF7A1A] underline"
              >
                Acelerar
              </button>
            </p>
          ) : (
            <>
              <div className="space-y-2.5" aria-label="Servidores principales">
                {megas.data.megas.map((m) => (
                  <TarjetaMega
                    key={m.id}
                    nombre={m.nombre}
                    descripcion={m.descripcion}
                    disponible={m.disponible}
                    salud={m.salud}
                    hojas={m.hojas}
                    activo={idiomaActivo === m.id}
                    onReproducir={() => {
                      onElegirIdioma(m.id);
                      onCerrar();
                    }}
                    onExplorar={() => {
                      setMegaSel(m.id);
                      setNivel("ultras");
                    }}
                  />
                ))}
              </div>
              <p className="rounded-2xl border border-white/5 bg-[#121217] p-4 text-[11px] leading-relaxed text-zinc-500">
                Cada ANIMAX-MEGA contiene <b className="text-zinc-300">11 ANIMAX-ULTRA</b>, cada
                ULTRA <b className="text-zinc-300">50 Animax-Normal</b> y cada Normal{" "}
                <b className="text-zinc-300">80 Animax</b> —{" "}
                <b className="text-[#FF7A1A]">{fmt.format(88000)} servidores</b> compitiendo por
                tu episodio. Si uno cae, el siguiente ya está conectándose.
              </p>
            </>
          ))}

        {/* ══ NIVEL 2 · ULTRAS (11) ══ */}
        {nivel === "ultras" &&
          (ultras.isLoading ? (
            <FilasCargando n={6} texto="Abriendo los ANIMAX-ULTRA…" />
          ) : ultras.isError || !ultras.data ? (
            <p className="rounded-2xl border border-white/5 bg-[#121217] p-4 text-xs text-zinc-400">
              Reconectando con los ANIMAX-ULTRA…{" "}
              <button
                type="button"
                onClick={() => void ultras.refetch()}
                className="font-bold text-[#FF7A1A] underline"
              >
                Acelerar
              </button>
            </p>
          ) : (
            <div className="space-y-2" aria-label="Servidores ANIMAX-ULTRA">
              <button
                type="button"
                onClick={() => {
                  if (megaSel) onElegirIdioma(megaSel);
                  onCerrar();
                }}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#FF7A1A] to-[#E03D00] py-3 text-xs font-black uppercase tracking-wider text-[#200A00] transition-all active:scale-[0.99]"
              >
                <IconoPlay tamano={14} /> Reproducir el mejor de todo el MEGA
              </button>
              {ultras.data.ultras.map((u) => (
                <button
                  key={u.idx}
                  type="button"
                  onClick={() => {
                    setUltraSel(u.idx);
                    setNivel("normales");
                  }}
                  className="flex w-full items-center gap-3 rounded-2xl border border-white/8 bg-[#16161C] p-3.5 text-left transition-all hover:border-[#FF4D00]/35 hover:bg-[#191921] active:scale-[0.99]"
                >
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#FF4D00]/12 text-[11px] font-black text-[#FF7A1A]">
                    {String(u.idx).padStart(2, "0")}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[13px] font-black text-white">{u.nombre}</span>
                    <span className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5">
                      <BarraSalud valor={u.salud} />
                      <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-600">
                        50 Normal · {fmt.format(u.hojas)} Animax
                      </span>
                    </span>
                  </span>
                  <IconoChevronDer tamano={16} className="shrink-0 text-zinc-600" />
                </button>
              ))}
            </div>
          ))}

        {/* ══ NIVEL 3 · NORMALES (50) ══ */}
        {nivel === "normales" && (
          <>
            <input
              value={filtro}
              onChange={(e) => setFiltro(e.target.value)}
              placeholder="Buscar Normal… (número o nombre)"
              aria-label="Buscar servidor Animax-Normal"
              className="h-10 w-full rounded-xl border border-white/10 bg-black/40 px-4 text-xs font-semibold text-white placeholder:text-zinc-600 focus:border-[#FF4D00]/50 focus:outline-none"
            />
            {normales.isLoading ? (
              <FilasCargando n={8} texto="Abriendo los Animax-Normal…" />
            ) : normales.isError || !normales.data ? (
              <p className="rounded-2xl border border-white/5 bg-[#121217] p-4 text-xs text-zinc-400">
                Reconectando con los Animax-Normal…{" "}
                <button
                  type="button"
                  onClick={() => void normales.refetch()}
                  className="font-bold text-[#FF7A1A] underline"
                >
                  Acelerar
                </button>
              </p>
            ) : (
              <div
                className={`grid max-h-[46vh] grid-cols-2 gap-2 overflow-y-auto sm:grid-cols-3 ${SCROLL_OCULTO}`}
                aria-label="Servidores Animax-Normal"
              >
                {normalesFiltradas.map((n) => (
                  <button
                    key={n.idx}
                    type="button"
                    onClick={() => {
                      setNormalSel(n.idx);
                      setNivel("animax");
                    }}
                    className="flex flex-col gap-1.5 rounded-xl border border-white/8 bg-[#16161C] p-3 text-left transition-all hover:border-[#FF4D00]/35 hover:bg-[#191921] active:scale-[0.98]"
                  >
                    <span className="flex items-center justify-between gap-1">
                      <span className="text-[12px] font-black text-white">{n.nombre}</span>
                      <IconoChevronDer tamano={12} className="text-zinc-600" />
                    </span>
                    <BarraSalud valor={n.salud} />
                    <span className="text-[9px] font-bold uppercase tracking-wider text-zinc-600">
                      80 Animax dentro
                    </span>
                  </button>
                ))}
              </div>
            )}
          </>
        )}

        {/* ══ NIVEL 4 · HOJAS ANIMAX (80) ══ */}
        {nivel === "animax" && (
          <>
            <input
              value={filtro}
              onChange={(e) => setFiltro(e.target.value)}
              placeholder="Buscar Animax… (número o nombre)"
              aria-label="Buscar servidor Animax"
              className="h-10 w-full rounded-xl border border-white/10 bg-black/40 px-4 text-xs font-semibold text-white placeholder:text-zinc-600 focus:border-[#FF4D00]/50 focus:outline-none"
            />
            {hojas.isLoading ? (
              <FilasCargando n={8} texto="Conectando con los 80 Animax…" />
            ) : hojas.isError || !hojas.data || hojas.data.hojas.length === 0 ? (
              <p className="rounded-2xl border border-white/5 bg-[#121217] p-4 text-xs text-zinc-400">
                Este grupo no tiene servidores disponibles ahora mismo. Vuelve atrás y prueba
                otro Animax-Normal.
              </p>
            ) : (
              <div
                className={`grid max-h-[46vh] grid-cols-2 gap-2 overflow-y-auto sm:grid-cols-4 ${SCROLL_OCULTO}`}
                aria-label="Servidores Animax"
              >
                {hojasFiltradas.map((h) => (
                  <button
                    key={h.idx}
                    type="button"
                    onClick={() => {
                      onElegirHoja(h);
                      onCerrar();
                    }}
                    className="group flex flex-col gap-1 rounded-xl border border-white/8 bg-[#16161C] p-3 text-left transition-all hover:border-[#FF4D00]/50 hover:bg-[#1A1A22] active:scale-[0.97]"
                    aria-label={`Reproducir ${h.nombre}, ${h.calidad}`}
                  >
                    <span className="flex items-center justify-between gap-1">
                      <span className="text-[12px] font-black text-white">{h.nombre}</span>
                      {h.salud >= 90 ? (
                        <IconoCheque tamano={12} className="text-emerald-400" />
                      ) : null}
                    </span>
                    <span className="text-[9px] font-bold uppercase tracking-wider text-[#FF7A1A]/80">
                      {h.calidad}
                    </span>
                    <BarraSalud valor={h.salud} />
                  </button>
                ))}
              </div>
            )}
            <p className="text-center text-[10px] font-medium leading-relaxed text-zinc-600">
              Cada Animax es una conexión real del pool ANIMAX (proxy con huella rotando o
              enlace directo). Si uno falla, el failover salta al siguiente solo.
            </p>
          </>
        )}
      </div>
    </HojaInferior>
  );
}
