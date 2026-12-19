# Servidor Rx MEGA 2.0.0 (v5) — referencia de la API (solo JSON, nada visual)

El plugin maestro TODO-en-uno: anime, series y películas **100% latino**,
resolve infinito verificado (si una web falla, sale a buscar más hasta
encontrar el vídeo) y extractores de reproductores en el propio servidor
(filemoon con su PoW + AES, dood, streamwish, mp4upload, voe, vimeos).

## Novedades v5 — inteligente, avanzado, profesional

- **GUARD ANTI-TRÁILER**: mide la duración REAL del vídeo (HLS EXTINF / MP4
  mvhd / duración del embed). Película < 55 min o capítulo < 12 min =
  descartado. Si solo hay tráilers, responde `soloTrailer: true` con un
  mensaje honesto en vez de entregar el promo.
- **SLUG DIRECTO UNIVERSAL**: 18 fuentes integradas desde el arranque con su
  patrón de URL (`/pelicula/{slug}`, `/ver/{slug}-latino-episodio-{N}`…),
  variantes de slug (reordenaciones, sufijos -latino) y buscador interno de
  cada web. Fan-out en paralelo a todas + traducción EN→ES de títulos
  ("Pokémon I Choose You!" → "pokemon-te-elijo-a-ti").
- **SABE QUÉ ANIME ESTÁ DOBLADO**: base curada de 120 títulos
  (`/v1/dub?q=…` → latino | sub_only | desconocido) y el resolve devuelve
  `dub` en cada respuesta.
- **CACHÉ RÁPIDO**: los aciertos se guardan 3 h (memoria + disco); la 2ª
  petición del mismo título+capítulo responde en milisegundos.
- **VALIDACIÓN DE TÍTULO**: si una página resulta ser otra obra
  ("B: The Beginning" cuando pediste "Dragon Ball"), se descarta y sigue.
- **MODE EMBED**: CDNs que firman desde el navegador (vimeos) se devuelven
  como `mode:"embed"` + `playerUrl` — la app carga el reproductor del CDN
  en un iframe y el guard firma client-side.
- **CRECIMIENTO AUTÓNOMO**: motor de descubrimiento cada 2 h (más rondas a
  mano con /v1/discover) + sistema de puntuación que jubila webs caídas.

Resolutor de Rx Pro: recibe «encuentra este capítulo» y devuelve JSON con
el vídeo reproducible. Sin base de datos, sin páginas web: endpoints puros.


## Arrancar

```bash
node server.js                 # puerto 8787, webs de serie (PelisPlus)
node server.js config.json     # con tus propias webs
```

Variables de entorno (nube/Render): `PORT` (puerto asignado),
`RX_TOKEN` (token de acceso), `RX_CONFIG` (ruta del config.json),
`DDG_URL`, `METADATA_URL`.

En Render no hace falta nada más: `render.yaml` + `package.json` ya
configuran build (`npm install --omit=dev`), arranque (`node server.js`)
y health-check (`/v1/health`). Guía completa: **GUIA-RENDER.md**.

## UltraPlugin v1.0 (nuevo en v6.1) — las 9 webs del ecosistema `/es/detail/{tipo}/{ID}`

Un solo ID sirve en 9 webs (SoloLatino, PlaySpelis, FlixLat, 123FlmsFree,
PeliculaPlay, 321MoviesFree, 123Pelicula, Cuevana4BR, DramasFree). Del ejemplo:

```
https://latino.solo-latino.com/es/detail/drama/MdpUkP2oMneAfFppRBkY4-One-Piece/1
→ id = MdpUkP2oMneAfFppRBkY4-One-Piece   (con o sin slug)
```

Código multi-archivo en `plugins/ultraplugin/` (net móvil, parse en cascada,
motor común, 9 sites, resolve) — detalles y ejemplos en **ULTRAPLUGIN.md**,
prueba en vivo con `node test-ultra.js`.

## Endpoints (todos GET, todos devuelven JSON)

| Endpoint | Qué hace |
| --- | --- |
| `/` | índice de la API: versión, endpoints, webs activas |
| `/v1/health` | estado: uptime, webs, token activo (siempre abierto) |
| `/v1/trending?limit=16` | qué está de moda (AniList+Jikan, cacheado 6 h) |
| `/v1/search?q=naruto&limit=10` | busca páginas de serie: tus webs (config) + DuckDuckGo |
| `/v1/resolve?url=…` | abre esa página y saca `.m3u8`/`.mp4` (+ resuelve embeds: filemoon/dood/streamwish/mp4upload/voe) |
| `/v1/master/trending?kind=movie\|series\|anime` | tendencias por tipo (Cinemeta / AniList) |
| `/v1/master/search?q=…&kind=…` | TODO en una tarjeta: fichas + webs latinas + multi-buscador; cada tarjeta lleva TODAS sus fuentes |
| `/v1/master/resolve?url=…&q=…&kind=…&ep=…` | **RESOLVE INFINITO**: abre la página, resuelve TODOS los reproductores, VERIFICA el vídeo (Range 206 / #EXTM3U) y si no hay, busca más páginas del título hasta dar con el vídeo. Sin dedupe restrictivo |
| `/v1/master/sources` | índice de la red: 118 plugins Kino/ZUPER + extractores + webs verificadas |
| `/v1/stream?url=…` | proxy CORS **binario** con soporte Range (HLS/MP4 de verdad) |
| `/v1/proxy?url=…` | proxy CORS propio (tope 10 MB por respuesta) |
| `/v1/master/trending?kind=movie\|series\|anime` | lo de moda en TODO: cine (Cinemeta), series (Cinemeta) o anime (AniList) |
| `/v1/master/search?q=&kind=` | búsqueda de TODO con **dedupe**: una tarjeta por título con TODAS sus fuentes juntas |
| `/v1/master/resolve?url=&q=&kind=` | resolve con **failover**: si esa página no da vídeo, prueba las demás fuentes del mismo título |
| `/v1/master/sources` | índice de la red: los 118 plugins Kino/ZUPER + fuentes verificadas |
| `/v1/ultra/ids` | **UltraPlugin**: los 9 dominios del ecosistema `/es/detail/{tipo}/{ID}` con espejos |
| `/v1/ultra/detail?id=…&kind=drama\|movie&ep=N` | ficha por ID UNIVERSAL en los 9 dominios a la vez (paralelo): título, póster, episodios, reproductores |
| `/v1/ultra/resolve?id=…&ep=N` | vídeo REPRODUCIBLE del capítulo: extractores del servidor + verificación + embeds de respaldo (`&embed=1` = solo embeds para WebView) |
| `/v1/ultra/search?q=…` | búsqueda interna en las 9 webs, deduplicada por ID |
| `/v1/ultra/health` | estado del UltraPlugin y últimos intentos por dominio |

El maestro junta: **Cinemeta** (catálogo oficial de Stremio — películas y
series con póster, año, rating e id de IMDb, gratis y sin clave, funciona
desde la nube), **AniList** (anime), **DuckDuckGo** + tus webs, y el índice
del ecosistema de plugins (kino-index.json, extraído del repositorio público
github.com/kinotvapp/kino-plugins — el origen del directorio
addons.zupertv.online).

Ejemplo de `/v1/resolve`:

```json
{ "src": "https://…/master.m3u8", "quals": ["1080","720","480"],
  "title": "Naruto", "poster": "https://…jpg",
  "totalEps": 220, "seasons": 5, "movie": false, "cache": true }
```

Los embeds detectados (streamwish/voe/streamtape…) se devuelven como
candidatos cuando la página no tiene el stream a simple vista; con
`"headless": true` + `npm i puppeteer` se resuelven con un Chromium real
(no disponible en el free tier de Render: no caben 512 MB — la app lee
esas páginas con su propio WebView, que es el camino que funciona).

## Token (recomendado en nube)

Con `RX_TOKEN` puesto, los datos exigen el token en una de dos formas
(health y raíz quedan abiertos para el keep-alive):

```
https://srv.onrender.com/v1/search?q=naruto&token=MI-TOKEN
https://srv.onrender.com/MI-TOKEN/v1/search?q=naruto    ← la que usa la app
```

Sin `RX_TOKEN` (uso local/Termux) todo queda abierto, como siempre.

## config.json — tus webs

```json
{
  "sites": [
    { "name": "MiWeb", "base": "https://mi-web-favorita.to",
      "search": "/?s={q}", "latino": true, "deep": true }
  ]
}
```

- `search`: la URL de buscar de esa web, con `{q}` donde va lo buscado.
- `latino: true`: dobla todo al español → sus resultados salen primero.
- `deep: true`: el servidor abre la página de cada serie y devuelve una
  candidata por temporada con sus capítulos contados.
- `sites` vacío o sin config → webs de serie (PelisPlus) + DuckDuckGo.

## Historial

- **2.0.0 MEGA** — todo en UN plugin: multi-buscador (SearXNG+DDG+Bing),
  6 webs latinas verificadas, extractores EN SERVIDOR (filemoon PoW+AES-GCM,
  dood, streamwish, mp4upload, voe), resolve INFINITO con verificación real
  del vídeo (Range 206 / #EXTM3U) y proxy binario con Range. Sin dedupe
  restrictivo: duplicados también se prueban. 100% latino primero.
- **1.5.0** — plugin maestro: TODO (películas, series, anime) en una API con
  dedupe multi-fuente, failover de resolve, trending unificado e índice de
  los 118 plugins Kino/ZUPER (kino-index.json).
- **1.4.0** — modo Render: token `RX_TOKEN` (2 formas), raíz `/` ahora es
  índice JSON puro (antes era una página HTML), `package.json` +
  `render.yaml` para desplegar en 2 clics, guía GUIA-RENDER.md.
- **1.3.0** — webs de plantilla, deep, embeds, headless opcional, proxy.
