"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import ArtPlayer from "artplayer";
import { toast } from "sonner";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  BookmarkPlus,
  BookmarkMinus,
  Clock,
  Download,
  ExternalLink,
  FileVideo,
  Lock,
  Play,
  RotateCw,
  Search,
  Send,
  Smartphone,
  Video,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import {
  fetchTGVideo,
  navegar,
  useTGBuscar,
  useTGCanal,
  useTGCanales,
  type PostTG,
} from "./api";
import { BadgeIdioma } from "./TarjetaAnime";
import { CLASE_SCROLL, ErrorEstado, VacioEstado } from "./Estados";

/* ============================================================
 * VISTA TELEGRAM — videos de canales públicos extraídos en la
 * app: busca canales, escanea posts, reproduce MP4 directo y
 * descarga. Sin entrar a Telegram.
 * ============================================================ */

const CANALES_SUGERIDOS = [
  {
    canal: "narutoseriela",
    nombre: "Naruto Serie LA",
    nota: "Naruto completo (220 caps) en latino · episodios pesados: ábrelos en Telegram con un clic",
  },
  {
    canal: "telegram",
    nombre: "Telegram (oficial)",
    nota: "Canal oficial · todos sus videos se extraen y reproducen aquí (demo del extractor)",
  },
  {
    canal: "NarutoFansLA",
    nombre: "Naruto Fans LA",
    nota: "Clips y momentos de Naruto en latino · muchos videos extraíbles",
  },
  {
    canal: "MonosChinos",
    nombre: "Monos Chinos (oficial)",
    nota: "Novedades de anime en latino del sitio Monos Chinos",
  },
  {
    canal: "AnimeFenixOficial",
    nombre: "AnimeFenix (oficial)",
    nota: "Estrenos y novedades de AnimeFenix",
  },
];

export function VistaTelegram({ canal }: { canal?: string }) {
  if (canal) return <CanalView canal={canal} />;
  return <InicioView />;
}

/* ═══════════════════════════════════════════════════════════
 * INICIO — buscador de canales + guardados + sugeridos
 * ═══════════════════════════════════════════════════════════ */

function InicioView() {
  const [consulta, setConsulta] = useState("");
  const [buscado, setBuscado] = useState("");
  const resultados = useTGBuscar(buscado);
  const guardados = useTGCanales();

  const sugerencias = useMemo(() => {
    const lista = resultados.data?.canales ?? [];
    return lista.slice(0, 18);
  }, [resultados.data]);

  return (
    <div className="space-y-8">
      {/* HERO */}
      <section className="relative overflow-hidden rounded-2xl border border-zinc-800 bg-gradient-to-br from-zinc-900 via-zinc-900 to-red-950/40 p-6 sm:p-8">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
          <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-red-600/20 text-red-400">
            <Send className="h-7 w-7" aria-hidden="true" />
          </div>
          <div className="space-y-1">
            <h1 className="text-2xl font-black tracking-wide text-zinc-100 sm:text-3xl">
              Telegram <span className="text-red-500">en ANIMAX</span>
            </h1>
            <p className="max-w-2xl text-sm text-zinc-400">
              Busca canales de Telegram con anime, abre el canal aquí y extrae sus videos
              públicos para verlos y descargarlos <strong className="text-zinc-200">sin entrar a
              Telegram</strong>. Los episodios completos pesados se abren directo en la app
              oficial con un clic.
            </p>
          </div>
        </div>

        {/* BUSCADOR */}
        <form
          role="search"
          className="mt-6 flex flex-col gap-2 sm:flex-row"
          onSubmit={(e) => {
            e.preventDefault();
            const q = consulta.trim();
            if (q.length >= 2) setBuscado(q);
            else toast.info("Escribe al menos 2 caracteres");
          }}
        >
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500"
              aria-hidden="true"
            />
            <Input
              type="search"
              value={consulta}
              onChange={(e) => setConsulta(e.target.value)}
              placeholder="Busca un anime («rent a girlfriend», «one piece latino») o pega un link t.me/canal"
              aria-label="Buscar canales de Telegram"
              className="h-12 rounded-xl border-zinc-700 bg-zinc-950 pl-9 text-zinc-100 placeholder:text-zinc-500 focus-visible:border-red-600 focus-visible:ring-red-600/30"
            />
          </div>
          <Button
            type="submit"
            className="h-12 rounded-xl bg-red-600 px-6 font-semibold text-white hover:bg-red-500"
          >
            <Search className="h-4 w-4" aria-hidden="true" />
            Buscar canales
          </Button>
        </form>

        {buscado && (
          <section aria-label="Resultados de canales" className="mt-6">
            <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-zinc-500">
              Canales encontrados para «{buscado}»
            </h2>
            {resultados.isLoading && (
              <div className="grid gap-2 sm:grid-cols-2">
                {Array.from({ length: 6 }, (_, i) => (
                  <div key={i} className="h-14 animate-pulse rounded-xl bg-zinc-800/60" />
                ))}
              </div>
            )}
            {resultados.isError && (
              <ErrorEstado
                compacto
                mensaje="No se pudo buscar ahora mismo. Inténtalo otra vez."
                onReintentar={() => resultados.refetch()}
              />
            )}
            {!resultados.isLoading && !resultados.isError && sugerencias.length === 0 && (
              <VacioEstado
                titulo="Sin canales"
                mensaje="No se encontraron canales para esa búsqueda. Prueba con otro nombre de anime."
              />
            )}
            <div className="grid gap-2 sm:grid-cols-2">
              {sugerencias.map((s) => (
                <button
                  key={s.canal}
                  type="button"
                  onClick={() => navegar(`/telegram/${encodeURIComponent(s.canal)}`)}
                  className="group flex items-center gap-3 rounded-xl border border-zinc-800 bg-zinc-900/60 p-3 text-left transition-colors hover:border-red-800 hover:bg-zinc-900"
                >
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-red-950/60 text-red-400">
                    <Send className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-zinc-100">
                      @{s.canal}
                    </span>
                    <span className="block truncate text-xs text-zinc-500">
                      Pulsa para escanear el canal aquí
                    </span>
                  </span>
                  <ArrowLeft className="h-4 w-4 shrink-0 rotate-180 text-zinc-600 transition-transform group-hover:translate-x-0.5 group-hover:text-red-400" aria-hidden="true" />
                </button>
              ))}
            </div>
          </section>
        )}
      </section>

      {/* MIS CANALES */}
      <section aria-label="Mis canales de Telegram">
        <h2 className="mb-3 flex items-center gap-2 text-lg font-bold text-zinc-100">
          <BookmarkPlus className="h-5 w-5 text-red-500" aria-hidden="true" />
          Mis canales
        </h2>
        {guardados.isLoading && (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 3 }, (_, i) => (
              <div key={i} className="h-24 animate-pulse rounded-xl bg-zinc-900" />
            ))}
          </div>
        )}
        {!guardados.isLoading && (guardados.data?.canales ?? []).length === 0 && (
          <VacioEstado
            titulo="Todavía no guardas canales"
            mensaje="Escanea un canal y pulsa «Guardar» para tenerlo siempre a mano aquí."
          />
        )}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {(guardados.data?.canales ?? []).map((c) => (
            <button
              key={c.canal}
              type="button"
              onClick={() => navegar(`/telegram/${encodeURIComponent(c.canal)}`)}
              className="flex items-center gap-3 rounded-xl border border-zinc-800 bg-zinc-900/60 p-4 text-left transition-colors hover:border-red-800 hover:bg-zinc-900"
            >
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-red-950/60 text-red-400">
                <Send className="h-5 w-5" aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold text-zinc-100">
                  {c.nombre ?? `@${c.canal}`}
                </span>
                <span className="mt-0.5 block text-xs text-zinc-500">
                  {c.posts} videos indexados · {c.extraibles} reproducibles aquí
                </span>
              </span>
            </button>
          ))}
        </div>
      </section>

      {/* SUGERIDOS */}
      <section aria-label="Canales sugeridos">
        <h2 className="mb-3 text-lg font-bold text-zinc-100">Canales sugeridos</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {CANALES_SUGERIDOS.map((c) => (
            <button
              key={c.canal}
              type="button"
              onClick={() => navegar(`/telegram/${encodeURIComponent(c.canal)}`)}
              className="flex flex-col gap-2 rounded-xl border border-zinc-800 bg-zinc-900/60 p-4 text-left transition-colors hover:border-red-800 hover:bg-zinc-900"
            >
              <span className="flex items-center gap-2">
                <Send className="h-4 w-4 text-red-500" aria-hidden="true" />
                <span className="truncate text-sm font-semibold text-zinc-100">{c.nombre}</span>
              </span>
              <span className="text-xs leading-relaxed text-zinc-500">{c.nota}</span>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════
 * CANAL — posts del canal + reproductor
 * ═══════════════════════════════════════════════════════════ */

function CanalView({ canal }: { canal: string }) {
  const [refrescar, setRefrescar] = useState(false);
  const [soloExtraibles, setSoloExtraibles] = useState(false);
  const [reproduciendo, setReproduciendo] = useState<PostTG | null>(null);
  const [guardando, setGuardando] = useState(false);
  const qc = useQueryClient();
  const datos = useTGCanal(canal, refrescar);

  const posts = useMemo(() => {
    const lista = datos.data?.posts ?? [];
    return soloExtraibles ? lista.filter((p) => p.extraible) : lista;
  }, [datos.data, soloExtraibles]);

  useEffect(() => {
    // al cambiar de canal se cierra el reproductor
    setReproduciendo(null);
  }, [canal]);

  // tras un refresco en vivo, se copia el resultado a la caché "normal"
  // (refrescar=false) para que la próxima visita sea instantánea
  useEffect(() => {
    if (refrescar && datos.data && !datos.isFetching) {
      qc.setQueryData(["animax", "tg-canal", canal, false], datos.data);
      setRefrescar(false);
    }
  }, [refrescar, datos.data, datos.isFetching, canal]);

  const guardar = async (accion: "guardar" | "quitar") => {
    setGuardando(true);
    try {
      const res = await fetch("/api/v1/telegram/canal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ canal, accion }),
      });
      const json = (await res.json()) as { ok: boolean; error?: string };
      if (!res.ok || !json.ok) throw new Error(json.error ?? "Error");
      if (accion === "guardar") {
        toast.success("Canal guardado en Mis canales");
        void qc.invalidateQueries({ queryKey: ["animax", "tg-canales"] });
        // la caché del canal se rellena con lo guardado en la DB
        setRefrescar(false);
        await qc.invalidateQueries({ queryKey: ["animax", "tg-canal", canal] });
      } else {
        toast.info("Canal quitado de Mis canales");
        void qc.invalidateQueries({ queryKey: ["animax", "tg-canales"] });
        await qc.invalidateQueries({ queryKey: ["animax", "tg-canal", canal] });
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo actualizar el canal");
    } finally {
      setGuardando(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* VOLVER */}
      <button
        type="button"
        onClick={() => navegar("/telegram")}
        className="inline-flex h-10 items-center gap-2 rounded-md px-3 text-sm font-medium text-zinc-400 transition-colors hover:bg-zinc-900 hover:text-zinc-100"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        Telegram
      </button>

      {/* CABECERA DEL CANAL */}
      <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-red-950/60 text-red-400">
              <Send className="h-6 w-6" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h1 className="truncate text-xl font-bold text-zinc-100 sm:text-2xl">
                {datos.data?.nombre ?? `@${canal}`}
              </h1>
              <p className="mt-0.5 text-sm text-zinc-500">@{canal}</p>
              {datos.data && (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <Badge variant="secondary" className="border-zinc-700 bg-zinc-800 text-zinc-300">
                    {datos.data.posts.length} videos
                  </Badge>
                  <Badge className="bg-emerald-600 hover:bg-emerald-600">
                    {datos.data.extraibles} reproducibles aquí
                  </Badge>
                  {!!datos.data.restringidos && datos.data.restringidos > 0 && (
                    <Badge variant="secondary" className="border-zinc-700 bg-zinc-800 text-zinc-400">
                      <Lock className="mr-1 h-3 w-3" aria-hidden="true" />
                      {datos.data.restringidos} ocultos por Telegram
                    </Badge>
                  )}
                </div>
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={datos.isFetching}
              onClick={() => setRefrescar(true)}
              className="h-10 border-zinc-700 bg-zinc-900 text-zinc-200 hover:border-red-600 hover:bg-red-950 hover:text-red-400"
            >
              <RotateCw className={`h-4 w-4 ${datos.isFetching ? "animate-spin" : ""}`} aria-hidden="true" />
              Refrescar
            </Button>
            {datos.data?.guardado ? (
              <Button
                type="button"
                variant="outline"
                disabled={guardando}
                onClick={() => void guardar("quitar")}
                className="h-10 border-zinc-700 bg-zinc-900 text-zinc-300 hover:border-red-600 hover:bg-red-950 hover:text-red-400"
              >
                <BookmarkMinus className="h-4 w-4" aria-hidden="true" />
                Quitar
              </Button>
            ) : (
              <Button
                type="button"
                disabled={guardando || !datos.data}
                onClick={() => void guardar("guardar")}
                className="h-10 bg-red-600 font-semibold text-white hover:bg-red-500"
              >
                <BookmarkPlus className="h-4 w-4" aria-hidden="true" />
                {guardando ? "Guardando…" : "Guardar"}
              </Button>
            )}
            <a
              href={`https://t.me/${canal}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-10 items-center gap-2 rounded-md border border-zinc-700 bg-zinc-900 px-4 text-sm font-medium text-zinc-300 transition-colors hover:border-zinc-500 hover:text-zinc-100"
            >
              <ExternalLink className="h-4 w-4" aria-hidden="true" />
              Abrir en Telegram
            </a>
          </div>
        </div>
      </section>

      {/* REPRODUCTOR */}
      {reproduciendo && (
        <ReproductorTG post={reproduciendo} onCerrar={() => setReproduciendo(null)} />
      )}

      {/* LISTA DE POSTS */}
      <section aria-label="Videos del canal" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-bold text-zinc-100">Videos del canal</h2>
          <div className="flex items-center gap-2">
            <Switch
              id="tg-solo-extraibles"
              checked={soloExtraibles}
              onCheckedChange={setSoloExtraibles}
              aria-label="Mostrar solo videos reproducibles en la app"
            />
            <Label
              htmlFor="tg-solo-extraibles"
              className="cursor-pointer text-xs font-medium text-zinc-400"
            >
              Solo reproducibles aquí
            </Label>
          </div>
        </div>

        {datos.isLoading && (
          <div className="space-y-2">
            {Array.from({ length: 8 }, (_, i) => (
              <div key={i} className="h-16 animate-pulse rounded-xl bg-zinc-900" />
            ))}
          </div>
        )}
        {datos.isError && (
          <ErrorEstado
            mensaje={datos.error instanceof Error ? datos.error.message : "No se pudo escanear el canal"}
            onReintentar={() => datos.refetch()}
          />
        )}
        {!datos.isLoading && !datos.isError && posts.length === 0 && (
          <VacioEstado
            titulo="Nada por aquí"
            mensaje={
              soloExtraibles
                ? "Este canal no tiene videos públicos extraíbles: son pesados o restringidos. Desactiva el filtro para verlos con su enlace a Telegram."
                : "El canal no tiene posts públicos visibles (puede estar restringido por Telegram)."
            }
          />
        )}
        <ul className={`space-y-2 ${CLASE_SCROLL}`}>
          {posts.map((p) => (
            <li key={p.postId}>
              <FilaPost post={p} activo={reproduciendo?.postId === p.postId} onPlay={() => setReproduciendo(p)} />
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

/* ── Fila de post ─────────────────────────────────────────── */

function FilaPost({ post, activo, onPlay }: { post: PostTG; activo: boolean; onPlay: () => void }) {
  return (
    <article
      className={`flex items-center gap-3 rounded-xl border p-3 transition-colors sm:p-4 ${
        activo
          ? "border-red-600/70 bg-red-950/20"
          : "border-zinc-800 bg-zinc-900/50 hover:border-zinc-700 hover:bg-zinc-900"
      }`}
    >
      {/* número de episodio o icono */}
      {post.numero ? (
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-zinc-800 text-sm font-black text-zinc-200">
          {post.numero}
        </span>
      ) : (
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-zinc-800 text-zinc-500">
          {post.tipo === "grande" ? (
            <Smartphone className="h-5 w-5" aria-hidden="true" />
          ) : post.tipo === "doc" ? (
            <FileVideo className="h-5 w-5" aria-hidden="true" />
          ) : (
            <Video className="h-5 w-5" aria-hidden="true" />
          )}
        </span>
      )}

      {/* texto */}
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-zinc-100">
          {post.titulo || `Post #${post.postId}`}
        </p>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-500">
          {post.duracion && (
            <span className="inline-flex items-center gap-1">
              <Clock className="h-3 w-3" aria-hidden="true" />
              {post.duracion}
            </span>
          )}
          {post.fecha && <span>{post.fecha}</span>}
          {post.idioma && <BadgeIdioma idioma={post.idioma} />}
          {post.tipo === "grande" && (
            <span className="rounded bg-zinc-800 px-1.5 py-0.5 font-semibold text-zinc-400">
              Episodio completo · ábrelo en la app de Telegram
            </span>
          )}
          {post.tipo === "doc" && (
            <span className="rounded bg-zinc-800 px-1.5 py-0.5 font-semibold text-zinc-400">
              Archivo · ábrelo en Telegram
            </span>
          )}
          {post.extraible && (
            <span className="rounded bg-emerald-950/70 px-1.5 py-0.5 font-semibold text-emerald-400">
              Extraíble
            </span>
          )}
        </div>
      </div>

      {/* acciones */}
      <div className="flex shrink-0 items-center gap-2">
        {post.extraible && (
          <>
            <Button
              type="button"
              onClick={onPlay}
              aria-label={`Reproducir: ${post.titulo || `post ${post.postId}`}`}
              className="h-10 rounded-full bg-red-600 px-4 text-white hover:bg-red-500"
            >
              <Play className="h-4 w-4" aria-hidden="true" />
              <span className="hidden sm:inline">Ver</span>
            </Button>
            <a
              href={`/api/v1/telegram/descarga?c=${encodeURIComponent(post.canal)}&id=${post.postId}`}
              aria-label={`Descargar: ${post.titulo || `post ${post.postId}`}`}
              className="flex h-10 w-10 items-center justify-center rounded-full border border-zinc-700 bg-zinc-900 text-zinc-300 transition-colors hover:border-emerald-600 hover:text-emerald-400"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
            </a>
          </>
        )}
        {!post.extraible && (
          <a
            href={post.url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-10 items-center gap-2 rounded-full border border-zinc-700 bg-zinc-900 px-4 text-sm font-medium text-zinc-200 transition-colors hover:border-red-600 hover:text-red-400"
          >
            <ExternalLink className="h-4 w-4" aria-hidden="true" />
            <span className="hidden sm:inline">Ver en Telegram</span>
          </a>
        )}
      </div>
    </article>
  );
}

/* ── Reproductor del post ─────────────────────────────────── */

function ReproductorTG({ post, onCerrar }: { post: PostTG; onCerrar: () => void }) {
  const video = useQueryPostVideo(post.canal, post.postId);
  const contRef = useRef<HTMLDivElement>(null);
  const artRef = useRef<ArtPlayer | null>(null);

  useEffect(() => {
    const cont = contRef.current;
    const url = video.data?.streamUrl;
    if (!cont || !url) return;
    const art = new ArtPlayer({
      url,
      container: cont,
      autoplay: true,
      autoSize: false,
      aspectRatio: true,
      setting: true,
      playbackRate: true,
      theme: "#dc2626",
      lang: "es",
    });
    artRef.current = art;
    return () => {
      art.destroy(false);
      artRef.current = null;
    };
  }, [video.data?.streamUrl]);

  return (
    <section
      aria-label="Reproductor de Telegram"
      className="sticky top-20 z-40 overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-950 shadow-2xl shadow-black/60"
    >
      <div className="flex items-center justify-between gap-3 border-b border-zinc-800 bg-zinc-900/80 px-4 py-3">
        <p className="min-w-0 flex-1 truncate text-sm font-semibold text-zinc-100">
          {post.titulo || `Post #${post.postId}`}
        </p>
        <div className="flex items-center gap-2">
          <a
            href={`/api/v1/telegram/descarga?c=${encodeURIComponent(post.canal)}&id=${post.postId}`}
            className="inline-flex h-9 items-center gap-2 rounded-md bg-emerald-700 px-3 text-xs font-semibold text-white transition-colors hover:bg-emerald-600"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            Descargar MP4
          </a>
          <button
            type="button"
            onClick={onCerrar}
            aria-label="Cerrar reproductor"
            className="flex h-9 w-9 items-center justify-center rounded-md border border-zinc-700 text-zinc-300 transition-colors hover:border-red-600 hover:text-red-400"
          >
            ✕
          </button>
        </div>
      </div>
      <div className="relative aspect-video w-full bg-black">
        {video.isLoading && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-zinc-950">
            <div className="h-10 w-10 animate-spin rounded-full border-2 border-zinc-700 border-t-red-500" />
            <p className="text-xs text-zinc-500">Resolviendo video de Telegram…</p>
          </div>
        )}
        {video.isError && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-zinc-950 p-6 text-center">
            <p className="text-sm text-zinc-300">
              El video dejó de estar disponible públicamente (el token expira).
            </p>
            <a
              href={post.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-10 items-center gap-2 rounded-md bg-red-600 px-4 text-sm font-semibold text-white hover:bg-red-500"
            >
              <ExternalLink className="h-4 w-4" aria-hidden="true" />
              Verlo en Telegram
            </a>
          </div>
        )}
        {/* poster de fondo mientras carga */}
        {video.data?.poster && (
          <img
            src={video.data.poster}
            alt=""
            aria-hidden="true"
            className="absolute inset-0 h-full w-full object-cover opacity-40"
          />
        )}
        <div ref={contRef} className="absolute inset-0" />
      </div>
      {video.data?.duracion && (
        <p className="border-t border-zinc-800 bg-zinc-900/60 px-4 py-2 text-xs text-zinc-500">
          Duración: {video.data.duracion} · servido directo desde el CDN público de Telegram
        </p>
      )}
    </section>
  );
}

/** Resuelve el MP4 fresco del post que se está reproduciendo. */
function useQueryPostVideo(canal: string, postId: number) {
  return useQuery({
    queryKey: ["animax", "tg-video", canal, postId],
    queryFn: () => fetchTGVideo(canal, postId),
    staleTime: 20 * 60_000,
    retry: 0,
  });
}
