"use client";
import { ImgPortada } from "./ImgPortada";

import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  Bell,
  Check,
  Clock,
  Dices,
  Download,
  Flame,
  Heart,
  Languages,
  Menu,
  MonitorDown,
  Moon,
  Search,
  Sparkles,
  Sun,
  Tag,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  ES_DEV,
  navegar,
  useBuscar,
  useCurados,
  useGeneros,
  useTurboSugerencias,
  useTurboTendencias,
  useUltimos,
  type AnimeCard,
  type Ruta,
} from "./api";
import { borrarBusquedas, guardarBusqueda, guardarIdiomaPreferido, useUsuario, type IdiomaPreferido } from "./usuario";
import { BadgeIdioma } from "./TarjetaAnime";

/* ============================================================
 * HEADER sticky + buscador con autocompletado en vivo.
 * Novedades: Modo IA estilo Seekee, historial de búsquedas,
 * enlace "Mi lista", botón Sorpréndeme, tema claro/oscuro y
 * instalación como app (PWA).
 * ============================================================ */

/** Evento que el navegador emite cuando la app es instalable (PWA). */
interface EventoInstalable extends Event {
  prompt(): Promise<void>;
}

const ENLACES: { etiqueta: string; hash: string }[] = [
  { etiqueta: "Inicio", hash: "/" },
  { etiqueta: "Latino", hash: "/latino" },
  { etiqueta: "Sub", hash: "/sub" },
  { etiqueta: "Películas", hash: "/peliculas" },
  { etiqueta: "Últimos", hash: "/ultimos" },
  { etiqueta: "Mi lista", hash: "/milista" },
  { etiqueta: "Telegram", hash: "/telegram" },
];

/** Opciones de la preferencia global de idioma (idea 33). */
const OPCIONES_IDIOMA: { valor: IdiomaPreferido; etiqueta: string; ayuda: string }[] = [
  { valor: "ambos", etiqueta: "Todo (latino y sub)", ayuda: "Mostrar todo el catálogo" },
  { valor: "priorizar_latino", etiqueta: "Priorizar latino", ayuda: "Latino primero sin ocultar nada" },
  { valor: "solo_latino", etiqueta: "Solo latino", ayuda: "Ocultar lo que no esté doblado" },
];

/** Alerta pendiente de "ya salió en latino" (idea 31). */
interface AvisoPendiente {
  slug: string;
  titulo: string;
  portada: string | null;
}

export function Header({ ruta }: { ruta: Ruta }) {
  const [consulta, setConsulta] = useState("");
  const [debounced, setDebounced] = useState("");
  const [enfocado, setEnfocado] = useState(false);
  const [indice, setIndice] = useState(-1);
  // Modo IA (búsqueda estilo Seekee): activado por defecto
  const [modoIA, setModoIA] = useState(true);
  // Tema: arranca siempre en "oscuro" (icono Moon) y se corrige tras
  // montar leyendo localStorage — evita el mismatch de hidratación.
  const [tema, setTema] = useState<"claro" | "oscuro">("oscuro");
  const [instalable, setInstalable] = useState(false);
  const contenedorRef = useRef<HTMLDivElement>(null);
  const inputBuscadorRef = useRef<HTMLInputElement>(null);
  const eventoInstalableRef = useRef<EventoInstalable | null>(null);

  const generos = useGeneros();
  // TURBO: debounce corto (70 ms) → sugerencias del índice RAM al instante
  const [debouncedTurbo, setDebouncedTurbo] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setDebouncedTurbo(consulta), 70);
    return () => clearTimeout(t);
  }, [consulta]);
  const turbo = useTurboSugerencias(debouncedTurbo);
  const busqueda = useBuscar(debounced);
  // Catálogos para el botón "Sorpréndeme" (misma caché que las vistas)
  const ultimos = useUltimos();
  const curados = useCurados();
  const { busquedas, idiomaPreferido } = useUsuario();

  // AVISOS "ya salió en latino" (idea 31): sondeo cada 60 s; los
  // pendientes nuevos disparan un toast y se marcan como vistos.
  const [avisos, setAvisos] = useState<AvisoPendiente[]>([]);
  useEffect(() => {
    let viva = true;
    const consult = async () => {
      try {
        const r = await fetch("/api/v1/doblaje/avisos");
        const j = (await r.json()) as { ok?: boolean; data?: { pendientes?: AvisoPendiente[] } };
        if (!viva || !j.ok) return;
        const pendientes = j.data?.pendientes ?? [];
        setAvisos(pendientes);
        // Los pendientes NUEVOS → toast (máx 3 por ciclo) + marcar vistos
        for (const a of pendientes.slice(0, 3)) {
          toast.success(`Ya salió en latino: ${a.titulo}`, {
            description: "Ábrelo desde la campana del header",
            duration: 8000,
          });
          void fetch("/api/v1/doblaje", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ slug: a.slug }),
          }).catch(() => undefined);
        }
      } catch {
        /* sin red: se reintenta en el próximo ciclo */
      }
    };
    const t0 = setTimeout(consult, 2500);
    const ciclo = setInterval(consult, 60_000);
    return () => {
      viva = false;
      clearTimeout(t0);
      clearInterval(ciclo);
    };
  }, []);

  // Atajo de teclado "/": enfoca el buscador al instante (como los
  // plugins pro — buscar sin tocar el ratón). Escape lo desenfoca.
  useEffect(() => {
    const alTeclar = (e: KeyboardEvent) => {
      const destino = e.target as HTMLElement | null;
      const escribiendo =
        destino &&
        (destino.tagName === "INPUT" ||
          destino.tagName === "TEXTAREA" ||
          destino.isContentEditable);
      if (e.key === "/" && !escribiendo) {
        e.preventDefault();
        inputBuscadorRef.current?.focus();
        inputBuscadorRef.current?.select();
      } else if (e.key === "Escape" && document.activeElement === inputBuscadorRef.current) {
        inputBuscadorRef.current?.blur();
        setEnfocado(false);
      }
    };
    window.addEventListener("keydown", alTeclar);
    return () => window.removeEventListener("keydown", alTeclar);
  }, []);

  // Debounce 350 ms para el autocompletado
  useEffect(() => {
    const t = setTimeout(() => setDebounced(consulta), 350);
    return () => clearTimeout(t);
  }, [consulta]);

  // Cerrar dropdown al hacer click fuera
  useEffect(() => {
    const alClickExterno = (e: MouseEvent) => {
      if (contenedorRef.current && !contenedorRef.current.contains(e.target as Node)) {
        setEnfocado(false);
        setIndice(-1);
      }
    };
    document.addEventListener("mousedown", alClickExterno);
    return () => document.removeEventListener("mousedown", alClickExterno);
  }, []);

  // Tema: lee la preferencia guardada tras montar (diferido: evita
  // setState síncrono dentro del efecto)
  useEffect(() => {
    const t = setTimeout(() => {
      try {
        const guardado = window.localStorage.getItem("animax:tema");
        if (guardado === "claro" || guardado === "oscuro") setTema(guardado);
      } catch {
        /* localStorage bloqueado: se queda el tema oscuro */
      }
    }, 0);
    return () => clearTimeout(t);
  }, []);

  // Aplica/quita la clase "light" en <html> según el tema activo
  useEffect(() => {
    if (tema === "claro") document.documentElement.classList.add("light");
    else document.documentElement.classList.remove("light");
  }, [tema]);

  // PWA: captura el evento de instalación (antes del prompt nativo)
  useEffect(() => {
    const alInstalar = (e: Event) => {
      e.preventDefault();
      eventoInstalableRef.current = e as EventoInstalable;
      setInstalable(true);
    };
    window.addEventListener("beforeinstallprompt", alInstalar);
    return () => window.removeEventListener("beforeinstallprompt", alInstalar);
  }, []);

  const resultados = useMemo(() => {
    // MERGE TURBO + HÍBRIDO: las sugerencias RAM (⚡ instantáneas) van
    // primero; las del híbrido (AniList + scrapers) se añaden si traen
    // slugs nuevos. Sin duplicados por slug.
    const porSlug = new Map<string, AnimeCard>();
    for (const s of turbo.data?.sugerencias ?? []) {
      if (s.totalEpisodios >= 0) {
        porSlug.set(s.slug, {
          titulo: s.titulo,
          slug: s.slug,
          portada: s.portada,
          generos: [],
          idioma: s.idioma,
          totalEpisodios: s.totalEpisodios,
          fuentes: [],
          disponible: true,
        });
      }
    }
    for (const r of busqueda.data?.resultados ?? []) {
      if (!porSlug.has(r.slug)) porSlug.set(r.slug, r);
    }
    return [...porSlug.values()].slice(0, 8);
  }, [turbo.data, busqueda.data]);

  const msTurbo = turbo.data?.ms;

  const abierto =
    enfocado &&
    consulta.trim().length >= 2 &&
    (turbo.isLoading || busqueda.isLoading || resultados.length > 0);

  // Historial: solo con el input enfocado y la consulta vacía
  const tendencias = useTurboTendencias();
  const historialAbierto =
    enfocado && consulta.trim().length === 0 && busquedas.length > 0;
  // IDEA C · TENDENCIAS: input vacío sin historial → títulos calientes
  const tendenciasAbierto =
    enfocado && consulta.trim().length === 0 && busquedas.length === 0;

  const irABusqueda = () => {
    const q = consulta.trim();
    if (!q) return;
    guardarBusqueda(q);
    setEnfocado(false);
    setIndice(-1);
    navegar(`/buscar?q=${encodeURIComponent(q)}${modoIA ? "&ia=1" : ""}`);
  };

  const irAResultado = (i: number) => {
    const r = resultados[i];
    if (!r) return;
    setEnfocado(false);
    setIndice(-1);
    navegar(`/anime/${encodeURIComponent(r.slug)}`);
  };

  const irABusquedaGuardada = (q: string) => {
    // Sin guardarBusqueda: la consulta ya existe en el historial
    setConsulta(q);
    setEnfocado(false);
    setIndice(-1);
    navegar(`/buscar?q=${encodeURIComponent(q)}${modoIA ? "&ia=1" : ""}`);
  };

  const alTeclar = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      const total = historialAbierto ? busquedas.length : resultados.length;
      if (total > 0) {
        setIndice((i) => (i + 1) % total);
      }
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      const total = historialAbierto ? busquedas.length : resultados.length;
      if (total > 0) {
        setIndice((i) => (i - 1 + total) % total);
      }
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (historialAbierto) {
        if (indice >= 0 && busquedas[indice]) irABusquedaGuardada(busquedas[indice]);
        else irABusqueda();
      } else if (indice >= 0 && resultados[indice]) {
        irAResultado(indice);
      } else {
        irABusqueda();
      }
    } else if (e.key === "Escape") {
      setEnfocado(false);
      setIndice(-1);
      (e.target as HTMLInputElement).blur();
    }
  };

  /* Sorpréndeme: elige un título al azar entre los populares y los
     curados disponibles; si el catálogo aún no cargó, avisa al usuario. */
  const sorprender = () => {
    const pool = [
      ...(ultimos.data?.populares ?? []),
      ...(curados.data?.curados ?? []).filter((c) => c.disponible),
    ];
    const vistos = new Set<string>();
    const candidatos = pool.filter((c) => {
      if (!c.slug || vistos.has(c.slug)) return false;
      vistos.add(c.slug);
      return true;
    });
    if (candidatos.length === 0) {
      toast.info("Cargando catálogo…");
      return;
    }
    const elegido = candidatos[Math.floor(Math.random() * candidatos.length)];
    toast.info(`Sorpresa: ${elegido.titulo}`);
    navegar(`/anime/${encodeURIComponent(elegido.slug)}`);
  };

  const alternarTema = () => {
    const nuevo = tema === "claro" ? "oscuro" : "claro";
    try {
      window.localStorage.setItem("animax:tema", nuevo);
    } catch {
      /* localStorage bloqueado: el cambio solo vive en memoria */
    }
    setTema(nuevo);
  };

  const activo = (hash: string) => {
    if (hash === "/") return ruta.vista === "portada";
    if (hash === "/latino") return ruta.vista === "catalogo" && ruta.idioma === "latino";
    if (hash === "/sub") return ruta.vista === "catalogo" && ruta.idioma === "sub";
    if (hash === "/peliculas") return ruta.vista === "peliculas";
    if (hash === "/ultimos") return ruta.vista === "ultimos";
    if (hash === "/milista") return ruta.vista === "milista";
    if (hash === "/telegram") return ruta.vista === "telegram";
    return false;
  };

  const listaGeneros = (generos.data?.generos ?? []).filter((g) => g.total > 0).slice(0, 12);

  return (
    <header className="sticky top-0 z-50 border-b border-zinc-800 bg-zinc-950/85 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-3 px-4 sm:gap-4 sm:px-6">
        {/* Logo */}
        <a
          href="#/"
          onClick={(e) => {
            e.preventDefault();
            navegar("/");
          }}
          className="shrink-0 text-xl font-black tracking-widest text-red-600 transition-colors hover:text-red-500 sm:text-2xl"
          aria-label="ANIMAX, ir al inicio"
        >
          ANIMAX
        </a>

        {/* Nav escritorio (desde xl: en pantallas menores el menú hamburguesa
            manda — así los enlaces nunca se parten en dos líneas ni
            estrangulan al buscador) */}
        <nav aria-label="Navegación principal" className="hidden items-center gap-0.5 xl:flex">
          {ENLACES.map((enlace) => (
            <a
              key={enlace.hash}
              href={`#${enlace.hash}`}
              onClick={(e) => {
                e.preventDefault();
                navegar(enlace.hash);
              }}
              aria-current={activo(enlace.hash) ? "page" : undefined}
              className={`inline-flex h-11 items-center whitespace-nowrap rounded-md px-2.5 text-sm font-medium transition-colors xl:px-3 ${
                activo(enlace.hash)
                  ? "bg-red-950/60 text-red-400"
                  : "text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100"
              }`}
            >
              {enlace.hash === "/milista" ? (
                <span className="inline-flex items-center gap-1.5">
                  <Heart className="h-4 w-4 fill-current text-red-500" aria-hidden="true" />
                  {enlace.etiqueta}
                </span>
              ) : (
                enlace.etiqueta
              )}
            </a>
          ))}
          <DropdownMenu>
            <DropdownMenuTrigger className="inline-flex h-11 items-center rounded-md px-3 text-sm font-medium text-zinc-400 transition-colors outline-none hover:bg-zinc-900 hover:text-zinc-100 data-[state=open]:bg-zinc-900 data-[state=open]:text-zinc-100">
              Géneros
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="start"
              className="max-h-80 w-48 overflow-y-auto border-zinc-800 bg-zinc-900"
            >
              {listaGeneros.length === 0 && (
                <div className="px-3 py-2 text-xs text-zinc-500">Cargando géneros…</div>
              )}
              {listaGeneros.map((g) => (
                <DropdownMenuItem
                  key={g.nombre}
                  onClick={() => navegar(`/genero/${encodeURIComponent(g.nombre)}`)}
                  className="flex cursor-pointer items-center justify-between gap-2 text-zinc-300 focus:bg-zinc-800 focus:text-zinc-100"
                >
                  <span className="flex items-center gap-2">
                    <Tag className="h-3 w-3 text-red-500" aria-hidden="true" />
                    {g.nombre}
                  </span>
                  <span className="text-xs text-zinc-500">{g.total}</span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </nav>

        {/* Botón de DESCARGAS (código web · despliegue) — SOLO en desarrollo:
            en producción no se expone el código fuente al público */}
        {ES_DEV && (
          <a
            href="#/descargas"
            onClick={(e) => {
              e.preventDefault();
              navegar("/descargas");
            }}
            aria-label="Descargas del proyecto ANIMAX"
            aria-current={ruta.vista === "descargas" ? "page" : undefined}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-zinc-400 outline-none transition-colors hover:bg-zinc-900 hover:text-zinc-100 data-[active=true]:text-red-400"
            data-active={ruta.vista === "descargas"}
          >
            <Download className="h-5 w-5" aria-hidden="true" />
          </a>
        )}

        {/* Sorpréndeme: abre un título al azar */}
        <button
          type="button"
          onClick={sorprender}
          aria-label="Sorpréndeme: abrir un anime al azar"
          title="Sorpréndeme: abrir un anime al azar"
          className="hidden h-11 w-11 shrink-0 items-center justify-center rounded-md text-zinc-400 outline-none transition-colors hover:bg-zinc-900 hover:text-red-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-500 sm:flex"
        >
          <Dices className="h-5 w-5" aria-hidden="true" />
        </button>

        {/* Instalar como app (solo si el navegador ofrece el prompt PWA) */}
        {instalable && (
          <button
            type="button"
            onClick={() => void eventoInstalableRef.current?.prompt()}
            aria-label="Instalar ANIMAX como app"
            title="Instalar ANIMAX como app"
            className="hidden h-11 w-11 shrink-0 items-center justify-center rounded-md text-zinc-400 outline-none transition-colors hover:bg-zinc-900 hover:text-zinc-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-500 sm:flex"
          >
            <MonitorDown className="h-5 w-5" aria-hidden="true" />
          </button>
        )}

        {/* Preferencia global de idioma (idea 33) */}
        <DropdownMenu>
          <DropdownMenuTrigger
            aria-label="Preferencia de idioma"
            title={OPCIONES_IDIOMA.find((o) => o.valor === idiomaPreferido)?.ayuda ?? "Preferencia de idioma"}
            className="hidden h-11 items-center gap-1 rounded-md px-2 text-xs font-medium text-zinc-400 outline-none transition-colors hover:bg-zinc-900 hover:text-zinc-100 data-[state=open]:bg-zinc-900 sm:flex"
          >
            <Languages className="h-5 w-5" aria-hidden="true" />
            <span className="hidden lg:inline">
              {idiomaPreferido === "solo_latino" ? "Latino" : idiomaPreferido === "priorizar_latino" ? "Prior. latino" : "Todo"}
            </span>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56 border-zinc-800 bg-zinc-900">
            <DropdownMenuLabel className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              Preferencia de idioma
            </DropdownMenuLabel>
            {OPCIONES_IDIOMA.map((o) => (
              <DropdownMenuItem
                key={o.valor}
                onClick={() => {
                  guardarIdiomaPreferido(o.valor);
                  toast.info(`Idioma: ${o.etiqueta}`);
                }}
                className="cursor-pointer text-zinc-300 focus:bg-zinc-800 focus:text-zinc-100"
              >
                <span className="flex w-full items-center justify-between gap-2">
                  <span>{o.etiqueta}</span>
                  {idiomaPreferido === o.valor && (
                    <Check className="h-4 w-4 text-red-400" aria-hidden="true" />
                  )}
                </span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>

        {/* Campana de avisos "ya salió en latino" (idea 31) */}
        <DropdownMenu>
          <DropdownMenuTrigger
            aria-label={`Avisos de doblaje latino${avisos.length > 0 ? ` (${avisos.length} nuevos)` : ""}`}
            title="Avisos: animes que estrenaron doblaje latino"
            className="relative hidden h-11 w-11 shrink-0 items-center justify-center rounded-md text-zinc-400 outline-none transition-colors hover:bg-zinc-900 hover:text-zinc-100 data-[state=open]:bg-zinc-900 sm:flex"
          >
            <Bell className="h-5 w-5" aria-hidden="true" />
            {avisos.length > 0 && (
              <span
                className="absolute right-1.5 top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold text-white"
                aria-hidden="true"
              >
                {avisos.length}
              </span>
            )}
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-72 border-zinc-800 bg-zinc-900">
            <DropdownMenuLabel className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              Ya salieron en latino
            </DropdownMenuLabel>
            {avisos.length === 0 && (
              <div className="px-3 py-3 text-xs text-zinc-500">
                Sin avisos por ahora. Suscríbete desde una ficha con el botón
                "Avisarme en latino".
              </div>
            )}
            {avisos.map((a) => (
              <DropdownMenuItem
                key={a.slug}
                onClick={() => navegar(`/anime/${encodeURIComponent(a.slug)}`)}
                className="cursor-pointer text-zinc-300 focus:bg-zinc-800 focus:text-zinc-100"
              >
                <span className="flex w-full items-center gap-2.5 py-1">
                  {a.portada && (
                    <ImgPortada
                      src={a.portada}
                      alt=""
                      width={28}
                      height={40}
                      className="h-10 w-7 shrink-0 rounded object-cover"
                    />
                  )}
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium">{a.titulo}</span>
                    <span className="block text-[10px] text-red-400">Doblaje latino disponible</span>
                  </span>
                </span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>

        {/* Tema claro/oscuro */}
        <button
          type="button"
          onClick={alternarTema}
          aria-label="Cambiar tema claro/oscuro"
          title={tema === "claro" ? "Cambiar a tema oscuro" : "Cambiar a tema claro"}
          className="hidden h-11 w-11 shrink-0 items-center justify-center rounded-md text-zinc-400 outline-none transition-colors hover:bg-zinc-900 hover:text-zinc-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-500 sm:flex"
        >
          {tema === "claro" ? (
            <Sun className="h-5 w-5" aria-hidden="true" />
          ) : (
            <Moon className="h-5 w-5" aria-hidden="true" />
          )}
        </button>

        {/* Buscador */}
        <div ref={contenedorRef} className="relative ml-auto w-full max-w-xs sm:max-w-sm">
          <form
            role="search"
            onSubmit={(e) => {
              e.preventDefault();
              if (indice >= 0 && resultados[indice]) irAResultado(indice);
              else irABusqueda();
            }}
          >
            <label htmlFor="animax-buscador" className="sr-only">
              Buscar anime, doramas, películas y series
            </label>
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500"
              aria-hidden="true"
            />
            <Input
              ref={inputBuscadorRef}
              id="animax-buscador"
              type="search"
              role="combobox"
              aria-expanded={abierto || historialAbierto}
              aria-controls="animax-autocompletado"
              aria-autocomplete="list"
              aria-activedescendant={
                historialAbierto
                  ? indice >= 0 && busquedas[indice]
                    ? `animax-historial-${indice}`
                    : undefined
                  : indice >= 0 && resultados[indice]
                    ? `animax-opcion-${indice}`
                    : undefined
              }
              autoComplete="off"
              placeholder={
                modoIA
                  ? "Pide lo que quieras ver: «one piece en latino»… (pulsa /)"
                  : "Busca y encuentra todo… (pulsa /)"
              }
              value={consulta}
              onChange={(e) => {
                setConsulta(e.target.value);
                setIndice(-1);
              }}
              onKeyDown={alTeclar}
              onFocus={() => setEnfocado(true)}
              className={`h-11 rounded-full bg-zinc-900 pl-9 pr-10 text-sm text-zinc-100 placeholder:text-zinc-500 focus-visible:border-red-600 focus-visible:ring-red-600/30 ${
                modoIA ? "border-red-800/70" : "border-zinc-800"
              }`}
            />
            {/* Toggle Modo IA (estilo Seekee): interpreta lo que quieres ver */}
            <button
              type="button"
              onClick={() => setModoIA((m) => !m)}
              aria-pressed={modoIA}
              aria-label="Búsqueda con IA"
              title={modoIA ? "Modo IA activado: pide lo que quieras ver" : "Activar búsqueda con IA"}
              className={`absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-500 ${
                modoIA ? "text-red-400" : "text-zinc-500"
              }`}
            >
              <Sparkles className="h-4 w-4" aria-hidden="true" />
            </button>
          </form>

          {/* Dropdown: autocompletado (consulta >= 2), historial o tendencias (vacía) */}
          {(abierto || historialAbierto || tendenciasAbierto) && (
            <ul
              id="animax-autocompletado"
              role="listbox"
              aria-label={
                historialAbierto
                  ? "Búsquedas recientes"
                  : tendenciasAbierto
                    ? "Tendencias del momento"
                    : "Sugerencias de búsqueda"
              }
              className="absolute left-0 right-0 top-[calc(100%+8px)] z-50 max-h-96 overflow-y-auto rounded-xl border border-zinc-800 bg-zinc-900 py-1 shadow-2xl shadow-black/60"
            >
              {tendenciasAbierto ? (
                <>
                  <li className="sticky top-0 z-10 flex items-center gap-2 bg-zinc-900 px-3 py-2">
                    <Flame className="h-3.5 w-3.5 text-red-500" aria-hidden="true" />
                    <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                      Tendencias · lo que se está viendo
                    </span>
                  </li>
                  {(tendencias.data?.tendencias ?? []).map((t, i) => (
                    <li key={t.slug + i} role="option" aria-selected={false}>
                      <button
                        type="button"
                        onClick={() => {
                          setEnfocado(false);
                          navegar(`/anime/${encodeURIComponent(t.slug)}`);
                        }}
                        className="flex w-full items-center gap-3 px-3 py-2 text-left transition-colors hover:bg-zinc-800/70"
                      >
                        <span className="w-5 shrink-0 text-center text-xs font-black text-zinc-600">
                          {i + 1}
                        </span>
                        <span className="truncate text-sm text-zinc-200">{t.titulo}</span>
                      </button>
                    </li>
                  ))}
                </>
              ) : historialAbierto ? (
                <>
                  <li className="sticky top-0 z-10 flex items-center justify-between gap-2 bg-zinc-900 px-3 py-2">
                    <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                      Búsquedas recientes
                    </span>
                    <button
                      type="button"
                      onClick={() => borrarBusquedas()}
                      className="inline-flex h-8 items-center rounded-md px-2 text-xs font-medium text-zinc-500 transition-colors hover:bg-zinc-800 hover:text-red-400"
                    >
                      Limpiar
                    </button>
                  </li>
                  {busquedas.map((b, i) => (
                    <li
                      key={b}
                      id={`animax-historial-${i}`}
                      role="option"
                      aria-selected={i === indice}
                    >
                      <button
                        type="button"
                        onClick={() => irABusquedaGuardada(b)}
                        className={`flex w-full items-center gap-3 px-3 py-2 text-left transition-colors ${
                          i === indice ? "bg-zinc-800" : "hover:bg-zinc-800/70"
                        }`}
                      >
                        <Clock className="h-3.5 w-3.5 shrink-0 text-zinc-500" aria-hidden="true" />
                        <span className="truncate text-sm text-zinc-400">{b}</span>
                      </button>
                    </li>
                  ))}
                </>
              ) : (
                <>
                  {/* Sello TURBO: ms reales del motor RAM en cada tecla */}
                  {msTurbo !== undefined && (
                    <li
                      className="sticky top-0 z-10 flex items-center gap-2 bg-zinc-900 px-3 py-1.5"
                      aria-live="polite"
                    >
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                          msTurbo < 30
                            ? "bg-emerald-500/15 text-emerald-400"
                            : "bg-amber-500/15 text-amber-400"
                        }`}
                      >
                        ⚡ Turbo {msTurbo} ms
                      </span>
                      <span className="text-[10px] text-zinc-500">
                        índice RAM · resultados instantáneos
                      </span>
                    </li>
                  )}
                  {(turbo.isLoading || busqueda.isLoading) && resultados.length === 0 && (
                    <li className="space-y-2 px-3 py-2" aria-live="polite">
                      {Array.from({ length: 3 }, (_, i) => (
                        <div key={i} className="flex items-center gap-3">
                          <div className="h-14 w-10 shrink-0 animate-pulse rounded bg-zinc-800" />
                          <div className="flex-1 space-y-1.5">
                            <div className="h-3.5 w-3/4 animate-pulse rounded bg-zinc-800" />
                            <div className="h-2.5 w-1/4 animate-pulse rounded bg-zinc-800" />
                          </div>
                        </div>
                      ))}
                    </li>
                  )}
                  {resultados.map((r, i) => (
                    <li
                      key={r.slug}
                      id={`animax-opcion-${i}`}
                      role="option"
                      aria-selected={i === indice}
                    >
                      <button
                        type="button"
                        onClick={() => irAResultado(i)}
                        className={`flex w-full items-center gap-3 px-3 py-2 text-left transition-colors ${
                          i === indice ? "bg-zinc-800" : "hover:bg-zinc-800/70"
                        }`}
                      >
                        <ImgPortada
                          src={r.portada}
                          alt={`Portada de ${r.titulo}`}
                          loading="lazy"
                          width={40}
                          height={56}
                          className="h-14 w-10 shrink-0 rounded object-cover"
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium text-zinc-100">
                            {r.titulo}
                          </span>
                          <span className="mt-1 block">
                            <BadgeIdioma idioma={r.idioma} />
                          </span>
                        </span>
                      </button>
                    </li>
                  ))}
                </>
              )}
            </ul>
          )}
        </div>

        {/* Nav móvil (hamburguesa) — visible hasta xl */}
        <div className="xl:hidden">
          <DropdownMenu>
            <DropdownMenuTrigger
              aria-label="Abrir menú de navegación"
              className="flex h-11 w-11 items-center justify-center rounded-md text-zinc-300 outline-none transition-colors hover:bg-zinc-900 hover:text-zinc-100 data-[state=open]:bg-zinc-900"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52 border-zinc-800 bg-zinc-900">
              {ENLACES.map((enlace) => (
                <DropdownMenuItem
                  key={enlace.hash}
                  onClick={() => navegar(enlace.hash)}
                  className={`cursor-pointer ${
                    activo(enlace.hash) ? "text-red-400 focus:bg-zinc-800" : "text-zinc-300 focus:bg-zinc-800 focus:text-zinc-100"
                  }`}
                >
                  {enlace.etiqueta}
                </DropdownMenuItem>
              ))}
              {ES_DEV && (
                <DropdownMenuItem
                  onClick={() => navegar("/descargas")}
                  className={`cursor-pointer ${
                    ruta.vista === "descargas"
                      ? "text-red-400 focus:bg-zinc-800"
                      : "text-zinc-300 focus:bg-zinc-800 focus:text-zinc-100"
                  }`}
                >
                  Descargas
                </DropdownMenuItem>
              )}
              {listaGeneros.length > 0 && (
                <>
                  <DropdownMenuSeparator className="bg-zinc-800" />
                  <DropdownMenuLabel className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                    Géneros
                  </DropdownMenuLabel>
                  {listaGeneros.slice(0, 8).map((g) => (
                    <DropdownMenuItem
                      key={g.nombre}
                      onClick={() => navegar(`/genero/${encodeURIComponent(g.nombre)}`)}
                      className="cursor-pointer text-zinc-300 focus:bg-zinc-800 focus:text-zinc-100"
                    >
                      {g.nombre}
                    </DropdownMenuItem>
                  ))}
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    </header>
  );
}
