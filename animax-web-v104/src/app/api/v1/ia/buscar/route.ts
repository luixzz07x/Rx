// GET /api/v1/ia/buscar?q={consulta en lenguaje natural}
// BÚSQUEDA INTELIGENTE (estilo Seekee): la IA interpreta QUÉ quieres
// ver ("quiero one piece en latino", "algo de romance divertido",
// "peliculas de naruto") y lo encuentra en todas las fuentes.
//  - La IA devuelve: interpretación + idioma + tipo + géneros + consultas
//  - Se ejecuta la búsqueda multi-fuente real con esas consultas
//  - Fallback heurístico si la IA no responde en 14 s
// z-ai-web-dev-sdk SOLO en backend (nunca en cliente).
import { NextRequest, NextResponse } from "next/server";
import ZAI from "z-ai-web-dev-sdk";
import { db } from "@/lib/db";
import { buscarHibrido } from "@/lib/animax/descubrimiento";
import { conCache, invalidar } from "@/lib/animax/cache";
import { franquiciasUnificadas } from "@/lib/animax/franquicias";
import type { AnimeCard, Idioma } from "@/lib/animax/types";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** ¿El idioma incluye latino o dual? (español disponible) */
function esLatino(idioma: string): boolean {
  const n = idioma.toLowerCase();
  return n.includes("lat") || n.includes("dual");
}

/* ── Contexto del catálogo para la IA ── */

interface ContextoCatalogo {
  titulos: string[];
  franquicias: string[];
  generos: string[];
}

let zaiInstancia: Awaited<ReturnType<typeof ZAI.create>> | null = null;

async function zai() {
  if (!zaiInstancia) zaiInstancia = await ZAI.create();
  return zaiInstancia;
}

let contextoCacheado: ContextoCatalogo | null = null;

async function contextoCatalogo(): Promise<ContextoCatalogo> {
  if (contextoCacheado) return contextoCacheado;
  try {
    const animes = await db.anime.findMany({
      select: { titulo: true, generos: true },
      take: 400,
      orderBy: { actualizado: "desc" },
    });
    const titulos = animes.map((a) => a.titulo).slice(0, 300);
    const setGeneros = new Set<string>();
    for (const a of animes) {
      for (const g of a.generos.split(",").map((x) => x.trim().toLowerCase()).filter(Boolean)) {
        setGeneros.add(g);
      }
    }
    const franquicias: string[] = [];
    try {
      // v2 VELOCIDAD: las franquicias se construyen con scraping en vivo y
      // en frío pueden tardar >25 s — NO bloquean la primera búsqueda IA.
      // Se espera máx. 3 s (caché caliente = al instante); si está fría,
      // se sigue SIN franquicias (el contexto de títulos/géneros de la BD
      // basta) y el caché se llena en background para las próximas.
      const f = await Promise.race([
        franquiciasUnificadas(),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 3000)),
      ]);
      if (f) {
        for (const fr of f.data?.franquicias ?? []) {
          franquicias.push(fr.nombre);
          for (const e of fr.entradas) franquicias.push(e.titulo);
        }
        contextoCacheado = {
          titulos: Array.from(new Set([...franquicias, ...titulos])).slice(0, 380),
          franquicias,
          generos: Array.from(setGeneros).slice(0, 40),
        };
        return contextoCacheado;
      }
      // Frío: contexto básico YA; el completo se cachea al terminar el build
      void franquiciasUnificadas()
        .then((f2) => {
          const fr: string[] = [];
          for (const r of f2.data?.franquicias ?? []) {
            fr.push(r.nombre);
            for (const e of r.entradas) fr.push(e.titulo);
          }
          contextoCacheado = {
            titulos: Array.from(new Set([...fr, ...titulos])).slice(0, 380),
            franquicias: fr,
            generos: Array.from(setGeneros).slice(0, 40),
          };
        })
        .catch(() => undefined);
    } catch {
      /* sin franquicias el contexto sigue siendo válido */
    }
    contextoCacheado = {
      titulos: Array.from(new Set([...franquicias, ...titulos])).slice(0, 380),
      franquicias,
      generos: Array.from(setGeneros).slice(0, 40),
    };
    return contextoCacheado;
  } catch {
    return { titulos: [], franquicias: [], generos: [] };
  }
}

/* ── Interpretación IA ── */

interface Interpretacion {
  interpretacion: string;
  idioma: "latino" | "sub" | null;
  tipo: "pelicula" | null;
  generos: string[];
  consultas: string[];
}

const SISTEMA = `Eres el buscador inteligente de ANIMAX, una web de anime en español (latino y subtitulado). El usuario escribe lo que QUIERE VER en lenguaje natural y tú lo conviertes en búsquedas concretas.

Responde SOLO con un JSON válido, sin markdown ni explicaciones:
{
  "interpretacion": "frase corta y amable en español explicando qué entendió que quiere ver",
  "idioma": "latino" | "sub" | null,
  "tipo": "pelicula" | null,
  "generos": ["genero1", "genero2"],
  "consultas": ["titulo principal", "titulo alternativo"]
}

Reglas:
- "consultas": 1 a 3 títulos REALES de anime que encajen con lo pedido (incluye temporadas o secuelas si pidió "todo" o "todas las temporadas"). Usa los títulos en español/inglés tal como aparecen en las webs de anime.
- "idioma": "latino" solo si pidió latino/doblado/español; "sub" si pidió subtitulado/sub; null si no lo especificó.
- "tipo": "pelicula" si pidió películas; null si no.
- "generos": géneros de anime relevantes en minúsculas (accion, romance, comedia, isekai, shounen...) o [] si no aplican.
- "interpretacion": máximo 140 caracteres, tono cercano. Ej: "Buscándote One Piece completo con todas sus películas, priorizando latino".

Catálogo disponible en ANIMAX (referencia de títulos conocidos):`;

async function interpretarConIA(
  q: string,
  ctx: ContextoCatalogo
): Promise<Interpretacion | null> {
  try {
    const listaTitulos = ctx.titulos.slice(0, 250).join(" · ");
    const controlador = new Promise<never>((_, rechazar) =>
      setTimeout(() => rechazar(new Error("timeout-ia")), 14_000)
    );
    const completion = await Promise.race([
      zai().then((z) =>
        z.chat.completions.create({
          messages: [
            { role: "assistant", content: `${SISTEMA}\n${listaTitulos}` },
            { role: "user", content: q },
          ],
          thinking: { type: "disabled" },
        })
      ),
      controlador,
    ]);
    const crudo = completion.choices[0]?.message?.content ?? "";
    const json = crudo.replace(/```json|```/g, "").trim();
    const coincidencia = json.match(/\{[\s\S]*\}/);
    const parsed = JSON.parse(coincidencia ? coincidencia[0] : json) as Partial<Interpretacion>;
    if (!Array.isArray(parsed.consultas) || parsed.consultas.length === 0) return null;
    return {
      interpretacion:
        typeof parsed.interpretacion === "string" && parsed.interpretacion.trim()
          ? parsed.interpretacion.trim().slice(0, 180)
          : "Esto es lo que encontré para ti",
      idioma: parsed.idioma === "latino" || parsed.idioma === "sub" ? parsed.idioma : null,
      tipo: parsed.tipo === "pelicula" ? "pelicula" : null,
      generos: Array.isArray(parsed.generos)
        ? parsed.generos.filter((g) => typeof g === "string").slice(0, 3)
        : [],
      consultas: parsed.consultas
        .filter((c) => typeof c === "string" && c.trim().length > 0)
        .slice(0, 3),
    };
  } catch {
    return null;
  }
}

/* ── Fallback heurístico (sin IA) ── */

function interpretarHeuristico(q: string): Interpretacion {
  const t = q.toLowerCase();
  const idioma: "latino" | "sub" | null = /latino|doblado|espanol|español|castellano/.test(t)
    ? "latino"
    : /subtitul/.test(t)
      ? "sub"
      : null;
  const tipo: "pelicula" | null = /pelicula|película|movie|film/.test(t) ? "pelicula" : null;

  const MAPA_GENEROS: { patron: RegExp; genero: string }[] = [
    { patron: /romance|amor|romantic/, genero: "romance" },
    { patron: /comedia|divertid|gracios|risa/, genero: "comedia" },
    { patron: /accion|acción|pelea/, genero: "accion" },
    { patron: /isekai|reencarn/, genero: "isekai" },
    { patron: /terror|horror|miedo/, genero: "terror" },
    { patron: /deporte/, genero: "deportes" },
    { patron: /shounen/, genero: "shounen" },
    { patron: /drama/, genero: "drama" },
    { patron: /fantas/, genero: "fantasia" },
  ];
  const generos = MAPA_GENEROS.filter((m) => m.patron.test(t)).map((m) => m.genero);

  // Limpieza: quita las palabras de intención y quédate con lo buscable
  const palabrasRuido =
    /\b(quiero|dame|ver|ver algo|busca|buscame|ensename|muéstrame|enséñame|algo|de|del|la|el|los|las|un|una|en|con|que|me|apetece|gustaria|gustaría|todas?|todos?|temporadas?|sus?|por favor|please|anime)\b/gi;
  let limpio = q.replace(palabrasRuido, " ").replace(/\s+/g, " ").trim();
  if (/latino|doblado|espanol|español|subtitulad/i.test(limpio)) {
    limpio = limpio.replace(/latino|doblado|espanol|español|subtitulad\w*/gi, "").trim();
  }
  if (/peliculas?|películas?|movies?|films?/i.test(limpio)) {
    limpio = limpio.replace(/peliculas?|películas?|movies?|films?/gi, "").trim();
  }
  const consultas = limpio.length >= 2 ? [limpio] : q.trim().length >= 2 ? [q.trim()] : [];

  return {
    interpretacion:
      consultas.length > 0
        ? `Buscando "${consultas[0]}"${idioma === "latino" ? " en latino" : ""}${tipo === "pelicula" ? " (películas)" : ""}`
        : "Esto es lo que encontré",
    idioma,
    tipo,
    generos,
    consultas: consultas.length > 0 ? consultas : [q],
  };
}

/* ── Ejecución de la búsqueda ── */

function cumpleFiltros(card: AnimeCard, inter: Interpretacion): boolean {
  if (inter.idioma === "latino" && !esLatino(card.idioma)) return false;
  if (inter.idioma === "sub" && !(card.idioma === "sub" || card.idioma === "dual")) return false;
  if (inter.tipo === "pelicula" && !(card.tipo === "pelicula" || /pelicula|movie|film/i.test(card.tipo ?? ""))) {
    return false;
  }
  return true;
}

function puntosRelevancia(card: AnimeCard, inter: Interpretacion): number {
  let puntos = card.fuentes.length * 3;
  if (esLatino(card.idioma)) puntos += 5; // español primero
  if (inter.tipo === "pelicula" && card.tipo === "pelicula") puntos += 3;
  for (const g of inter.generos) {
    if (card.generos.some((cg) => cg.toLowerCase().includes(g))) puntos += 2;
  }
  // Ficha oficial AniList: la puntuación de la comunidad la hace
  // relevante incluso sin fuente hispana (badge FICHA).
  if (typeof card.puntuacion === "number") puntos += Math.round(card.puntuacion / 25);
  return puntos;
}

export async function GET(req: NextRequest) {
  const q = (req.nextUrl.searchParams.get("q") || "").trim();
  if (q.length < 2) {
    return NextResponse.json(
      { ok: false, error: "consulta demasiado corta" },
      { status: 400 }
    );
  }

  const inicio = Date.now();
  const data = await conCache("ia-buscar", q.toLowerCase(), async () => {
    const ctx = await contextoCatalogo();
    const interIA = await interpretarConIA(q, ctx);
    const inter = interIA ?? interpretarHeuristico(q);

    // Búsqueda real HÍBRIDA (máx 3 consultas en paralelo): AniList
    // garantiza la ficha oficial aunque las fuentes hispanas fallen.
    const resultados = await Promise.all(
      inter.consultas.slice(0, 3).map(async (c) => {
        try {
          const r = await buscarHibrido(c);
          return r.data?.resultados ?? [];
        } catch {
          return [] as AnimeCard[];
        }
      })
    );

    // Mezclar, deduplicar por slug y ordenar. Las fichas AniList-only
    // (fuentes vacías) cuentan: el detalle buscará fuentes on-demand.
    const vistos = new Map<string, AnimeCard>();
    for (const lista of resultados) {
      for (const card of lista) {
        const previa = vistos.get(card.slug);
        // gana la versión CON fuentes (enriquecida por el híbrido)
        if (!previa || (previa.fuentes.length === 0 && card.fuentes.length > 0)) {
          vistos.set(card.slug, card);
        }
      }
    }
    const filtrados = Array.from(vistos.values());
    const aplicanFiltro = filtrados.some((c) => c.fuentes.length > 0 && cumpleFiltros(c, inter));
    const finales = (aplicanFiltro ? filtrados.filter((c) => cumpleFiltros(c, inter) || c.fuentes.length === 0) : filtrados)
      .sort((a, b) => puntosRelevancia(b, inter) - puntosRelevancia(a, inter))
      .slice(0, 40);

    return {
      interpretacion: inter.interpretacion,
      ia: interIA !== null,
      resultados: finales,
      ms: Date.now() - inicio,
    };
  });

  // Los resultados VACÍOS no se cachean (igual que buscarUnificado):
  // una fuente lenta o dormida no debe envenenar la búsqueda 10 min.
  if ((data.resultados ?? []).length === 0) {
    invalidar("ia-buscar", q.toLowerCase());
  }

  return NextResponse.json(
    { ok: true, data },
    { headers: { "Cache-Control": "public, max-age=600, stale-while-revalidate=3600" } }
  );
}
