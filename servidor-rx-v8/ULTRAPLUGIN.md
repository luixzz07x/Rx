# UltraPlugin v1.0 — las 9 webs del ecosistema `/es/detail/{tipo}/{ID}` en un plugin

El UltraPlugin une en un solo plugin las 9 webs que comparten el MISMO motor
de fichas (`/es/detail/drama/ID` y `/es/detail/movie/ID`), al estilo de los
servidores de Seekee y ZUPER. Con **solo el ID** de una ficha el plugin la
busca en los 9 dominios a la vez, arma los episodios y entrega el vídeo
reproducible usando los 16 extractores del servidor Rx.

## Las 9 webs

| Plugin | Dominio | Espejos | Especialidad |
| --- | --- | --- | --- |
| SoloLatino | `latino.solo-latino.com` | — | dramas, anime y cine (web bandera) |
| PlaySpelis | `video.playspelis.com` | — | cine y dramas |
| FlixLat | `flixlat.com` | — | cine latino |
| 123FlmsFree | `ww1.123flmsfree.com` | ww2, base | cine y dramas |
| PeliculaPlay | `peliculaplay.com` | — | dramas y cine |
| 321MoviesFree | `ww20.321moviesfree.com` | ww19, ww1, base | cine y dramas |
| 123Pelicula | `ver.123pelicula.com` | base | dramas y cine |
| Cuevana4BR | `es.cuevana4br.com` | — | anime doblado y cine |
| DramasFree | `www3.dramasfree.com` | www2, base | dramas asiáticos |

## Cómo se usa: SOLO con el ID

De cualquier URL del ecosistema, copia la parte del ID:

```
https://latino.solo-latino.com/es/detail/drama/MdpUkP2oMneAfFppRBkY4-One-Piece/1
                                                 └──────────── ID ────────────┘
```

El ID sirve con slug o sin slug, y el plugin lo prueba en los 9 dominios
(igual que un ID de tmdb sirve en todos los plugins de Stremio).

## Endpoints (todos GET, JSON)

| Endpoint | Qué hace |
| --- | --- |
| `/v1/ultra/ids` | los 9 dominios con espejos, categorías y patrón |
| `/v1/ultra/detail?id=…&kind=drama\|movie&ep=N` | ficha en los 9 dominios a la vez (paralelo por tandas): título, póster, año, rating, episodios, reproductores |
| `/v1/ultra/resolve?id=…&kind=…&ep=N` | el vídeo REPRODUCIBLE: extractores del servidor + verificación dura (Range 206 / #EXTM3U) + embeds de respaldo para el WebView de la app |
| `/v1/ultra/resolve?id=…&embed=1` | solo embeds crudos (la app los abre en su WebView y firma client-side) |
| `/v1/ultra/search?q=…&limit=18` | búsqueda interna en las 9 webs, deduplicada por ID |
| `/v1/ultra/health` | estado del plugin y últimos intentos por dominio |

Ejemplos:

```
/v1/ultra/detail?id=MdpUkP2oMneAfFppRBkY4-One-Piece&kind=drama&ep=1
/v1/ultra/detail?url=https://flixlat.com/es/detail/movie/imvOKkSoCXjzxsN3SrYc8-Welcome-to-Paradise
/v1/ultra/resolve?id=imvOKkSoCXjzxsN3SrYc8-Welcome-to-Paradise&kind=movie
/v1/ultra/search?q=konosuba
```

## Cómo funciona por dentro (archivos reales, nada de 1 archivo gigante)

```
plugins/ultraplugin/
  index.js    ← fachada: detail / resolve / search / health (lo que el servidor carga)
  engine.js   ← motor común de los 9 sitios (variantes de URL, tandas paralelas)
  net.js      ← red MÓVIL: UA Android/WebView rotativo, cookie-jar por host,
                reintentos anti-403 ajustables (_tries), detección de reto Cloudflare
  parse.js    ← lectura de páginas en cascada: __NEXT_DATA__ → __INITIAL_STATE__ →
                JSON-LD → data-page (Inertia) → listas de episodios → iframes → OpenGraph
  resolve.js  ← puente a los 16 extractores del servidor + verificación dura
  sites/      ← 1 archivo por web (9 archivos) con dominio, espejos y categorías
```

- **Auto-detección, no parsers frágiles**: si una web cambia su tema, la
  cascada de `parse.js` sigue atajando (estado JS → JSON-LD → HTML → OG).
- **Mobile-first real**: todas las peticiones salen con perfil de celular
  (Android Chrome / WebView / Samsung Internet) y header `X-Requested-With`
  de WebView — nada de modo PC.
- **Nunca se queda sin respuesta**: si un embed no se pudo verificar,
  se devuelve `mode:"embed"` con `playerUrl` para el WebView de la app.
- **Los fallos no se cachean**: un reintento desde otra red vuelve a sondear.
- **Fecha límite de sondeo** (30 s en detail, 35 s en search): aunque TODOS
  los dominios estén caídos, el endpoint responde a tiempo.

## Prueba en vivo

```bash
node test-ultra.js                                  # IDs de ejemplo
node test-ultra.js MdpUkP2oMneAfFppRBkY4-One-Piece drama 1
```

El test arranca SOLO el plugin (sin abrir puerto) y reporta ficha, episodios,
resolve y búsqueda. Si todos los dominios responden 403 desde tu IP
(Cloudflare a IPs de datacenter como Render), el test lo dice claro: la red
móvil o el reintento posterior pasan el reto — por eso el plugin trae
cookie-jar + rotación de UA y no cachea los fallos.

## Arquitectura del ecosistema (v6.1)

```
server.js  ──require──▶  plugins/ultraplugin/index.js
    │                          │ inyecta: rawGet (jar compartido),
    │                          │          extractorFor, verifyVideo, hostOf
    │                          ├── net.js ──▶ 9 dominios + espejos (UA móvil)
    │                          ├── engine.js ──▶ sites/*.js (9 configs)
    │                          ├── parse.js ──▶ auto-detección de fichas
    │                          └── resolve.js ──▶ EXTRACTORS del servidor
    └── /v1/ultra/* ──▶ rutas nuevas en el dispatch (health, ids, detail, resolve, search)
```

El plugin comparte la cookie-jar del servidor por host, así que una
`cf_clearance` que el resolve infinito consiguió también le sirve al Ultra.

# UltraPlugin v1.1 (servidor v6.2) — NAVEGADOR REAL en modo celular + anime nuevo

## Qué se añadió

### 1. `plugins/ultraplugin/browser.js` — Chromium de verdad, emulando un Pixel 7

Cuando el WAF de Cloudflare rechaza al cliente HTTP plano (403
"Sorry, you have been blocked" o reto "Just a moment"), la misma URL se
abre en un **Chromium real headless** con emulación celular completa:

- viewport 412×915 Pixel 7, `isMobile`, `hasTouch`, `deviceScaleFactor 2.625`
- **User-Agent del mismo pool móvil que usa `net.js`** → la cookie
  `cf_clearance` que cosecha el navegador también vale para el cliente
  HTTP plano (mismo UA + misma IP = mismo visitante)
- locale `es-MX`, timezone `America/Mexico_City`, header `X-Requested-With`
  de WebView y `navigator.webdriver` ocultado
- espera el reto JS de Cloudflare hasta 25 s (el bloqueo duro de WAF por
  IP no se espera: se marca el host 120 s y las siguientes llamadas
  fallan rápido en vez de navegar 9 veces al mismo muro)
- tras cada navegación guarda TODAS las cookies del host en la jar
  compartida de `net.js`

`engine.js` ahora usa `fetchSmart()`: cliente HTTP plano primero, y si
cae el WAF, navegador real. El `detail` y el `search` de las 9 webs se
benefician sin cambiar la API.

Requisito opcional (sin él, todo sigue funcionando como v6.1):
```bash
npm i playwright && npx playwright install chromium
```

### 2. `/v1/ultra/latest` — ANIME NUEVO (alias `/v1/ultra/new`)

Los **últimos agregados** de la web, leídos por el navegador real en
modo celular, en el orden del DOM (lo primero = lo más nuevo):

```
/v1/ultra/latest?site=sololatino&kind=anime&limit=24
/v1/ultra/latest?site=all          (las 9 webs a la vez)
```

- `site`: `sololatino` (por defecto), o el id de cualquier web
  (`playspelis`, `flixlat`, …), o `all`
- `kind`: `anime` acepta también los dramas de webs con catálogo anime
  (SoloLatino los lista como drama); `drama` / `movie` filtran exactos
- cada item trae `{kind, id, title, url, poster, via, host}` con el
  **id universal del ecosistema** listo para
  `/v1/ultra/resolve?id=…&ep=1`
- caché 10 min; los fallos nunca se cachean; responde a tiempo aunque
  el sitio esté caído (deadline 40 s)

`/v1/ultra/health` ahora incluye el estado del navegador (activo,
páginas abiertas, hosts bloqueados recientemente, último error).

### 3. Prueba del navegador

```bash
node test-browser.js                        # las 4 pruebas en local
node test-browser.js https://latino.solo-latino.com/   # el navegador contra la web real
```

Las 4 pruebas: (1) Chromium móvil navega y devuelve HTML, (2) las
cookies cosechadas caen en la jar compartida, (3) el colector de fichas
extrae títulos/IDs del patrón del ecosistema, (4) `ULTRA.latest`
devuelve el anime nuevo dedupeado en orden.

NOTA: desde una IP de datacenter (Render, sandboxes) el WAF de estos
sitios puede seguir bloqueando incluso al navegador (bloqueo por
reputación de IP). Desde una IP residencial o de móvil — como la del
teléfono donde corre el servidor en Termux — el navegador en modo
celular pasa donde el cliente HTTP plano no puede.

# FIND (v6.2.1) — `/v1/ultra/find?q=…`: el título → URLs ABRIBLES, nunca "imposible"

## El caso de uso real (Render bloqueado, tu app no)

Las 9 webs bloquean por WAF la IP del SERVIDOR (Render, datacenter), pero
NO la IP del MÓVIL del usuario. Probado a fondo: ningún buscador público
alcanzable desde datacenter indexa estas webs (Bing/DDG/Brave: 0 resultados;
Google: captcha a datacenters). Por eso el flujo correcto es **híbrido**:

```
app ──▶ GET /v1/ultra/find?q=rent a girlfriend  (tu servidor de Render)
        ◀── mode:"app-webview" + 9 URLs de búsqueda interna (SoloLatino primero)
app ──▶ abre https://latino.solo-latino.com/es/search?q=rent a girlfriend
        en SU WebView (IP móvil → el WAF pasa)
usuario → toca el anime → la URL de la ficha es …/es/detail/{drama|movie}/{ID}
app ──▶ (si el servidor puede alcanzar la web, ej. Termux con tu IP):
            GET /v1/ultra/detail?id=<ID>  → ficha completa
            GET /v1/ultra/resolve?id=<ID>&ep=1 → vídeo reproducible
```

## Los 3 modos de respuesta (SIEMPRE responde con algo utilizable)

| mode | cuándo | qué devuelve |
| --- | --- | --- |
| `direct` | el servidor alcanza las webs (IP residencial/móvil/Termux) | fichas dedupeadas con ID universal listas para `/v1/ultra/detail` y `/v1/ultra/resolve` |
| `serp` | los buscadores públicos tienen la ficha indexada | URLs `/es/detail/…` extraídas de Bing/DDG/Brave renderizados con el navegador real |
| `app-webview` | servidor bloqueado por WAF (Render) | las 9 URLs de búsqueda interna (`?q=…`) ordenadas por prioridad + el flujo paso a paso |

```bash
curl "http://TU-RENDER.onrender.com/v1/ultra/find?q=rent a girlfriend"
```

Notas: alias `/v1/ultra/urls`; el modo `direct` reutiliza la búsqueda de
las 9 webs (con respaldo de navegador real); el modo `serp` decodifica
también los redirects base64 de Bing; el modo `app-webview` incluye la
variante `/?s=` como `alternates` por si la web cambia su buscador.
