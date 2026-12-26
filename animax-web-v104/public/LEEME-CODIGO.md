# ANIMAX v11 · «LA SEÑAL» — Código fuente completo

Aplicación de streaming de anime reconstruida **desde cero**: negro absoluto +
naranja-rojo incandescente, cortes en diagonal, tipografía black italic.

## Qué hay dentro

| Pieza | Qué es |
|---|---|
| **ANIMAX-MEGA [LATINO] / [SUB]** | Los 2 servidores principales. Todo lo demás está OCULTO: el usuario solo ve el mega + el título del capítulo. Ambos funcionan al 100% en el mismo anime y capítulo (préstamo automático mientras la caza de doblaje sigue). |
| **Jerarquía anidada** | 2 MEGA × 11 ANIMAX-ULTRA × 50 Animax-Normal × 80 Animax = **88.000 páginas hoja** («servidores dentro de servidores dentro de servidores»). |
| **Red de indexadores** | **88.000 indexadores** (uno por página) organizados en **5 grupos funcionales**: BÚSQUEDA (17.600), CAPÍTULOS (17.600), TEMPORADA (17.600), IDIOMAS (17.600), CALIDADES (17.600). Ver `/api/v1/indexadores`. |
| **Animax Reproductor v2** | Reproductor propio: **descarga por adelantado 90-300 s** (HLS hls.js / MP4 calentador de fondo), **vigilante de congelamiento** (nudge + recarga + failover, nunca se queda colgado), gestos ±10 s, PiP, calidad, velocidad. |
| **UltraSearch** | Búsqueda de 2 rondas: resultados ya + ultraronda que sondea TODO el pool (50+ fuentes). |
| **Descarga directa** | `/api/v1/descargar/enlaces?slug=…&ep=…` → todos los links REALES del CDN (urlDirecta / urlProxy / urlDescarga MP4). Botón «Descargas directas» en el reproductor. |
| **Caza doblaje latino** | Si el anime tiene doblaje, lo encuentra «sin importar cómo»: sondas de slug con alias, packs `-latino`, fuentes multi-temporada, fallback por título. |
| **Proxy de streaming** | Mini-servicio :3031 (Bun) + ruta Next.js: referer correcto, huella rotante, Range/206, **detección de páginas de error disfrazadas (401/403 HTML → 502 inmediato → failover)**. |

## Estructura

```
├── src/
│   ├── app/
│   │   ├── page.tsx               # punto de entrada (la app vive en /)
│   │   └── api/v1/
│   │       ├── buscar, anime, servidores, carrera     # núcleo
│   │       ├── mega                # jerarquía 2×11×50×80
│   │       ├── indexadores         # los 88.000 por grupos
│   │       ├── descargar/enlaces   # links directos del CDN
│   │       ├── stream              # proxy de video (fallback del :3031)
│   │       └── turbo, red, salud, ia, telegram…
│   ├── components/ultra/           # la app entera (todo reescrito)
│   │   ├── AnimaxReproductor.tsx   # EL REPRODUCTOR v2
│   │   ├── VistaReproductor.tsx    # mega + título, failover invisible
│   │   ├── UltraApp.tsx            # carcasa + router hash
│   │   ├── estilo.ts               # design tokens «LA SEÑAL»
│   │   └── nucleo.tsx, tarjetas.tsx, Vista*.tsx, api.ts, usuario.ts
│   └── lib/animax/
│       ├── mega.ts                 # árbol MEGA/ULTRA/Normal/Animax
│       ├── indexadores.ts          # red de 88.000 indexadores
│       ├── registro.ts             # resolución unificada + caza latina
│       ├── carrera.ts              # motor de carrera (1er frame gana)
│       ├── extractores.ts          # mp4/m3u8/mpd/embeds
│       ├── scrapers/               # ~34 fuentes + superpool (148 dominios)
│       └── doblaje.ts, turbo.ts, descubrimiento.ts…
├── mini-services/
│   ├── streaming/    → :3031  proxy de bytes (video sin cortes)
│   ├── agregador/    → :3033  2ª puerta de extracción
│   ├── red/          → :3034  descubridor de dominios vivos
│   └── verificador/  → :3035  verificación masiva del catálogo
└── apk-animax/                    # proyecto Capacitor (APK Android)
```

## Cómo correrla

```bash
bun install
bun run dev            # web en :3000
cd mini-services/streaming && bun run dev   # :3031
cd mini-services/agregador && bun run dev   # :3033
cd mini-services/red && bun run dev         # :3034
cd mini-services/verificador && bun run dev # :3035
```

## Endpoints clave

```
GET /api/v1/indexadores                        # 88.000 indexadores por grupos
GET /api/v1/indexadores?grupo=idiomas&pagina=1 # listado paginado
GET /api/v1/indexadores?slug=…&ep=…            # latido vivo por episodio
GET /api/v1/mega?slug=…&ep=…&nivel=megas       # estado de los 2 MEGA
GET /api/v1/descargar/enlaces?slug=…&ep=…      # LINKS DIRECTOS del CDN
GET /api/v1/servidores/{slug}/{ep}             # servidores resueltos
GET /api/v1/carrera/resolver?slug=…&ep=…&idioma=latino
```

## Nota

Todo se guarda en el navegador del usuario (favoritos, progreso, vistos): sin
cuentas, sin nube. La PWA se instala desde el menú del navegador.
