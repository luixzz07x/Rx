"use client";

/* ============================================================
 * ANIMAX CLÁSICO · VISTA AJUSTES
 * Idioma preferido, modo de búfer del reproductor, datos
 * locales, salud del motor y acerca de.
 * ============================================================ */

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { cambiarIdiomaPreferido, cambiarModoBuffer, borrarTodo, useUsuario, type ModoBuffer } from "./usuario";
import { Boton, Giro, Latido, Sello, Seccion } from "./nucleo";
import { LogoAnimax } from "./iconos";

interface SaludFuentes {
  verificada: string;
  activas?: number;
  fuentes: { fuente: string; estado: string; latenciaMs?: number }[];
}

export function VistaAjustes() {
  const usuario = useUsuario();
  const [borrando, setBorrando] = useState(false);
  const [confirmar, setConfirmar] = useState(false);

  const salud = useQuery({
    queryKey: ["animax", "salud-ajustes"],
    queryFn: async () => {
      const r = await fetch("/api/v1/salud");
      const j = (await r.json()) as { ok: boolean; data?: SaludFuentes };
      if (!j.ok || !j.data) throw new Error("sin datos");
      return j.data;
    },
    staleTime: 60_000,
    refetchInterval: 120_000,
  });

  const vivas = (salud.data?.fuentes ?? []).filter((f) => f.estado === "viva").length;
  const total = salud.data?.fuentes.length ?? 0;

  return (
    <div className="space-y-8">
      <h1 className="flex items-center gap-2.5 text-lg font-black uppercase tracking-[0.2em] text-white">
        <span className="inline-block h-5 w-1 rounded-full bg-[#FFD400]" aria-hidden />
        Ajustes
      </h1>

      {/* Idioma */}
      <Seccion titulo="Idioma preferido">
        <div className="grid gap-2">
          {[
            { id: "ambos", titulo: "Latino + Subtitulado", texto: "Todo el catálogo" },
            { id: "priorizar_latino", titulo: "Priorizar latino", texto: "Doblaje primero si existe" },
            { id: "solo_latino", titulo: "Solo latino", texto: "Oculta lo que no esté doblado" },
          ].map((op) => {
            const activa = usuario.idiomaPreferido === op.id;
            return (
              <button
                key={op.id}
                type="button"
                onClick={() => cambiarIdiomaPreferido(op.id as typeof usuario.idiomaPreferido)}
                aria-pressed={activa}
                className={`flex items-center gap-3 rounded-2xl border p-4 text-left transition-all active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFD400] ${
                  activa
                    ? "border-[#FFD400]/70 bg-[#FFD400]/[0.08]"
                    : "border-white/[0.08] bg-[#101018] hover:border-[#FFD400]/40"
                }`}
              >
                <span
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${
                    activa ? "border-[#FFD400]" : "border-white/25"
                  }`}
                >
                  {activa && <span className="h-2.5 w-2.5 rounded-full bg-[#FFD400]" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-black uppercase tracking-wide text-white">
                    {op.titulo}
                  </span>
                  <span className="block text-[11px] text-zinc-500">{op.texto}</span>
                </span>
              </button>
            );
          })}
        </div>
      </Seccion>

      {/* Modo búfer */}
      <Seccion titulo="Modo del reproductor">
        <div className="grid gap-2">
          {[
            { id: "auto", titulo: "Automático", texto: "Detecta tu conexión (recomendado)" },
            { id: "turbulencia", titulo: "Turbulencia", texto: "Búfer 90-120 s · para wifi malo" },
            { id: "normal", titulo: "Normal", texto: "Búfer 45-60 s · menos datos" },
          ].map((op) => {
            const activa = usuario.modoBuffer === op.id;
            return (
              <button
                key={op.id}
                type="button"
                onClick={() => cambiarModoBuffer(op.id as ModoBuffer)}
                aria-pressed={activa}
                className={`flex items-center gap-3 rounded-2xl border p-4 text-left transition-all active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFD400] ${
                  activa
                    ? "border-[#FFD400]/70 bg-[#FFD400]/[0.08]"
                    : "border-white/[0.08] bg-[#101018] hover:border-[#FFD400]/40"
                }`}
              >
                <span
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${
                    activa ? "border-[#FFD400]" : "border-white/25"
                  }`}
                >
                  {activa && <span className="h-2.5 w-2.5 rounded-full bg-[#FFD400]" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-black uppercase tracking-wide text-white">
                    {op.titulo}
                  </span>
                  <span className="block text-[11px] text-zinc-500">{op.texto}</span>
                </span>
              </button>
            );
          })}
        </div>
      </Seccion>

      {/* Estado del motor */}
      <Seccion titulo="Estado del motor">
        <div className="flex items-center gap-4 rounded-2xl border border-white/[0.07] bg-[#101018] p-4">
          {salud.isLoading ? (
            <Giro tamano={18} className="text-[#FFD400]" />
          ) : salud.isError ? (
            <Sello tono="vivo">Sin datos</Sello>
          ) : (
            <Latido tono={vivas > 0 ? "verde" : "vivo"} />
          )}
          <div className="flex-1">
            <p className="text-xs font-black uppercase tracking-wide text-white">
              {salud.isLoading
                ? "Verificando el motor…"
                : salud.data?.activas != null
                  ? `${salud.data.activas} fuentes activas en el pool`
                  : `${vivas} de ${total} fuentes verificadas`}
            </p>
            <p className="mt-0.5 text-[10px] text-zinc-500">
              UltraSearch reúne todas en 1 servidor por idioma y las re-sondea solo.
            </p>
          </div>
        </div>
      </Seccion>

      {/* Datos */}
      <Seccion titulo="Mis datos">
        <div className="rounded-2xl border border-white/[0.07] bg-[#101018] p-4">
          <div className="flex flex-wrap items-center gap-4 text-[11px] font-bold uppercase tracking-wider text-zinc-500">
            <span>
              <b className="text-white">{Object.keys(usuario.favoritos).length}</b> favoritos
            </span>
            <span>
              <b className="text-white">{Object.keys(usuario.progreso).length}</b> en progreso
            </span>
            <span>
              <b className="text-white">{Object.keys(usuario.vistos).length}</b> vistos
            </span>
          </div>
          <div className="mt-4 flex items-center gap-2">
            {!confirmar ? (
              <Boton variante="borde" tam="sm" onClick={() => setConfirmar(true)}>
                Borrar todo
              </Boton>
            ) : (
              <>
                <Boton
                  variante="vivo"
                  tam="sm"
                  deshabilitado={borrando}
                  onClick={() => {
                    setBorrando(true);
                    borrarTodo();
                    setTimeout(() => {
                      setBorrando(false);
                      setConfirmar(false);
                    }, 300);
                  }}
                >
                  {borrando ? <Giro tamano={13} /> : null}
                  Sí, borrar todo
                </Boton>
                <Boton variante="fantasma" tam="sm" onClick={() => setConfirmar(false)}>
                  Cancelar
                </Boton>
              </>
            )}
          </div>
          <p className="mt-2 text-[10px] leading-relaxed text-zinc-600">
            Todo se guarda solo en tu dispositivo (localStorage): sin cuentas, sin servidores
            de terceros, sin rastreo.
          </p>
        </div>
      </Seccion>

      {/* Acerca de */}
      <section className="flex flex-col items-center gap-3 rounded-2xl border border-white/[0.06] bg-gradient-to-b from-[#FFD400]/[0.05] to-transparent px-6 py-8 text-center">
        <span className="text-white">
          <LogoAnimax tamano={22} />
        </span>
        <p className="max-w-sm text-[11px] leading-relaxed text-zinc-500">
          <b className="text-zinc-300">ANIMAX</b> · reproductor y diseño propios · UltraSearch
          reúne cientos de fuentes en 1 servidor por idioma. Web + API + proyecto Android (APK),
          todo en un mismo motor.
        </p>
        <Sello tono="latino">Hecho con amarillo, no con plantillas</Sello>
      </section>
    </div>
  );
}
