# Rx Server v8.4 — «SEEKEE VÍDEO DIRECTO EN ESPAÑOL» 🎬🇪🇸

## ⚡ La novedad de v8.4: el vídeo, directamente

Antes (v8.3) el canal Seekee solo daba las **tarjetas** de resultados y la
ficha jugable se buscaba en la familia. Ahora el servidor va más adentro del
sistema de Seekee/MovieBox y saca **el MP4 firmado directamente, en
doblaje español** — sin anuncios, sin extraer páginas, sin esperas:

```
escribes «cars» (o «one piece», «jujutsu kaisen»…)
 │
 ├─ búsqueda Seekee (instantánea) → tarjetas con título/póster
 ├─ el servidor lee los DOBLAJES de la ficha (¡cada idioma es una
 │  entrada propia!) y elige: esla dub (latino) → Spanish dub
 │  (castellano) → Spanish sub (vose) → original
 ├─ pide el stream: MP4 firmado 360p/480p/720p, sin VIP
 └─ la app recibe:  items[0].url = http://TU-SERVIDOR/v1/seekee/
    v/<ficha>/<N>.mp4?se=1
       · la app lo ve como un «stream» de episodios (N cambia) y lo
         reproduce DIRECTO: cada capítulo se firma fresco al pedirlo
       · el vídeo fluye por /v1/proxy del servidor → funciona siempre
```

**Probado en vivo (desde el propio servidor):** Cars (latino 360p), One
Piece S1E1/S1E2/S1E61/S2E5 (latino 720p), Jujutsu Kaisen (latino 720p),
Demon Slayer (latino), Shrek (latino 720p), Attack on Titan (latino 720p),
Spider-Man (latino 720p). Y si un título no tiene doblaje español en esa
plataforma (p. ej. Naruto o el Dragon Ball de 1986), la búsqueda **cae
sola** al flujo clásico de la familia → ficha latina igualmente.

### Cómo se hace (el hallazgo)

1. `GET h5-api.aoneroom.com/wefeed-h5api-bff/detail?detailPath=…` →
   `data.subject.dubs[]` (idiomas) + `data.resource.seasons[]` (temporadas).
2. `GET movieboxhd.net/wefeed-h5api-bff/subject/play?subjectId=<idDelDub>&se=&ep=&detailPath=…&streamSignType=1`
   → `data.streams[]` con los MP4 firmados.
   **Las dos cabeceras clave** (las manda su propia web en cada fetch y sin
   ellas la API devuelve streams vacíos a partir del episodio 2):
   `X-No-High-Risk-Restrict: 0` y `x-request-lang: en`.
3. Endpoint de vídeo: `GET /v1/seekee/v/<detailPath>/<ep>.mp4?se=N`
   → 302 a `/v1/proxy` (por defecto, el vídeo pasa POR tu servidor: a
   prueba de firmas por IP) o `&direct=1` (302 directo al CDN, más rápido).

> El reproductor web `video.playspelis.com` está tras Cloudflare y bloquea
> IPs de servidor — no importa: la API pública entrega el mismo vídeo sin
> pasar por allí.

---

# (historial) Rx Server v8.1 — «NUMÉRICO + BÚSQUEDA INSTANTÁNEA» 🔢⚡

La versión que nació de **TU descubrimiento**: pusiste `26766-S` en la URL
de Rent-a-Girlfriend… y la página cargó. Eso cambió todo el sistema.

> **No necesitas saber ningún ID.** Escribe el título —en español, inglés o
> romaji— y el servidor hace el resto. El ID (`26766-S`) es ahora la placa
> de matrícula que el servidor gestiona por dentro; si algún día quieres
> saltar directo, también puedes.

```
npm install        → nada, NO tiene dependencias
node server.js     → arranca en :8787 (PORT del entorno para Render)
node test-v8.js    → batería de 28 comprobaciones (28 ✓)
```

## Cómo funciona la búsqueda instantánea (v8.1)

```
escribes «la vida diaria del rey inmortal»
 │
 ├─ 1) CATÁLOGO local (catalog.jsonl, con alias en español de AniList)
 │     → si está: 0 ms, INSTANTÁNEO ✅
 │
 ├─ 2) SERP VIVA: el servidor busca el título en DuckDuckGo (vía el
 │     PROXY DE GOOGLE, que también pasa los bloqueos) → DDG tiene
 │     indexadas las fichas de la web con sus URLs → se resuelven por
 │     el canal directo → se APRENDEN en el catálogo con TODOS sus
 │     alias (español/inglés/romaji) → se responden   (~10 s)
 │
 └─ 3) la PRÓXIMA búsqueda del mismo título → vuelve al paso 1:
       INSTANTÁNEA para siempre ✅
```

- Si escribiste en español y la web titula en inglés, AniList dice cuál
  es el canónico («La vida diaria del rey inmortal» ↔ «The Daily Life of
  the Immortal King») → la SERP busca con el inglés y la ficha aprendida
  queda indexada con **ambos nombres**.
- La app NO cambia: sigue llamando a `/v1/anime/find?q=`. Todo el
  aprendizaje pasa en el servidor.

## Qué significa tu truco (verificado en vivo)

La web del ecosistema acepta **IDs NUMÉRICOS con sufijo arbitrario**:

```
https://latino.solo-latino.com/es/detail/drama/26766-S      → ficha completa
https://latino.solo-latino.com/es/detail/drama/26766-S/3    → capítulo 3
https://latino.solo-latino.com/es/detail/drama/26766-x      → ¡también vale!
```

El router se queda con la parte numérica (`26766`) e ignora el resto. Y cada
ID del **1 al ~150.000** apunta a una ficha real: anime, doramas, series,
películas. En resumen:

| Descubrimiento | Qué nos da |
|---|---|
| `{ID}-S` resuelve la ficha | **No hace falta conocer el slug exacto**: la URL se construye con el número a secas |
| El espacio es enumerable (1…~150.000) | El catálogo ENTERO de las 9 webs se puede cosechar ID por ID |
| Las 9 webs comparten catálogo (26766-S = Rent-a-Girlfriend en flixlat, playspelis, peliculaplay…) | Una sola cosecha sirve para todo el ecosistema |
| `/_next/data/{buildId}/…json` devuelve el JSON puro (38 KB) | Fichas más rápidas de leer que el HTML (100 KB) |
| El host `…-solo--latino-com.translate.goog` responde DIRECTO | Canal sin pasar por translate.google.com (menos CAPTCHA), con reintento/retirada cuando Google pide calma |

## Qué trae la v8 sobre tu v7

| Novedad | Qué hace |
|---|---|
| **gt2.js — canal directo `.translate.goog`** | Lee las fichas por la ruta JSON `_next/data` (más ligera), autodescubre el `buildId`, reintenta con retirada si Google muestra `/sorry`, y cae al traductor clásico (gt.js) como respaldo. |
| **`/v1/anime/find?q=26766-S`** | EL salto directo por ID (tu truco como endpoint): devuelve la ficha con su URL numérica, temporadas y doblajes. La app también lo acepta en su cuadro de búsqueda (v2.1). |
| **`catalog.jsonl` + índice en memoria** | El catálogo cosechado de las webs: títulos reales con ID numérico, año, episodios, póster, temporadas y doblajes. `find` y `search` lo usan **primero**: fichas garantizadas de esas páginas. |
| **`harvest-v8.js`** | El cosechador. En **Render/sandbox** va por el canal Google (lento pero seguro). En **Termux** va DIRECTO a la web con tu IP (la que pasa el WAF, como tú demostraste) a toda velocidad → **así se cosecha TODO**. |
| **`/v1/catalog`** | El catálogo paginado: TODO lo cosechado, hoja a hoja (`?q=` filtra por título). |
| **`/v1/harvest/status`** | Cuántas fichas hay, hasta dónde se cosechó y el comando exacto para completarlo. |
| **La ficha que se consulta se aprende** | `/v1/anime/detail` graba cada ficha nueva en `catalog.jsonl` → el catálogo crece solo con el uso. |
| **BÚSQUEDA INSTANTÁNEA (v8.1)** | Título en español/inglés/romaji → catálogo (0 ms) o SERP viva que **aprende** la ficha con sus alias: la próxima vez sale al instante. No hace falta saber ningún ID. |
| **`seed-populares.js`** | Siembra los anime más populares de AniList (con su título en español) en el catálogo, para que la búsqueda sea instantánea desde el primer día. Reanudable. |
| **Mantiene TODO lo de la v6.2.3 y v7** | Puente app⇄servidor, extractores, ultra endpoints, AniList (5.005 títulos), token `RX_TOKEN`, guard SSRF, caché, autodescubrimiento… |

## El flujo de la app (Rx Pro v2.1)

```
APP (móvil)                      SERVIDOR v8                     WEB (WAF)
 escribes "rent a girlfriend"  o  "26766-S"   ← tu truco
 │ GET /v1/anime/search?q=…      │
 │ GET /v1/anime/find?q=…&ep=1   │ catálogo cosechado → URL exacta
 │  items[0].url = …/es/detail/drama/26766-S/1
 │◄──────────────────────────────│
 │ GET /v1/anime/detail&id=26766-S&ep=1
 │──────────────────────────────>│  ← CANAL DIRECTO .goog (JSON puro)
 │  m3u8 720P/540P/360P ✓        │──────────────────────────────────>│
 │◄──────────────────────────────│◄──────────────────────────────────│
 │ ▶ reproduce INSTANTÁNEO       │
```

## Cómo completar el catálogo (TODO LO DE ESAS PÁGINAS)

El catálogo llega sembrado con lo cosechado desde este sandbox (limitado por
el ritmo de Google). **Desde tu Termux no hay límite** — tu IP de móvil pasa
el WAF directamente (lo comprobaste tú con 26766-S):

```bash
pkg install nodejs -y
cd servidor-rx-v8
# TODO el catálogo, drama + película, a máxima velocidad:
node harvest-v8.js --mode direct --from 1 --to 150000 --types drama,movie --concurrency 12

# ver cómo va (en otra pestaña):
node -e 'console.log(require("fs").readFileSync("catalog.jsonl","utf8").split("\n").filter(Boolean).length + " fichas")'
```

- Es **reanudable**: si lo cortas, al volver a ejecutarlo sigue donde iba.
- Con concurrencia 12 desde tu móvil, el catálogo completo (decenas de miles
  de fichas) se cosecha en unas horas; puedes dejarlo de noche.
- El servidor **recarga** el catálogo al arrancar: cada ficha nueva queda
  indexada y searchable al instante.
- En Render (IP de datacenter) úsalo solo en modo `goog` (lento, con calma):
  `node harvest-v8.js --mode goog --from 1 --to 150000 --step 30`.

### Sembrar los anime populares (búsqueda instantánea desde el día 1)

```bash
node seed-populares.js --minutes 30        # 30 min sembrando los más populares
node seed-populares.js --from-rank 400     # reanudable: sigue donde iba
```

Cada título sembrado queda con sus alias en español («Ataque a los
Titanes»…) → buscas como hablas y sale en 0 ms. El sembrador combina
DDG (directo, rápido) con el proxy de Google (respaldo) y solo acepta
coincidencias reales entre el título y la ficha.

> Nota honesta: el índice vive en `catalog.jsonl` (archivo). En Render el
> disco es efímero: al redesplegar se pierde lo aprendido — bájalo y súbelo
> al repo (o cosecha en Termux, donde persiste solo).

## Desplegar en Render (gratis, sin PC)

1. Crea un servicio **Web Service** → sube esta carpeta (o conéctala a un
   repo de GitHub).
2. Build: `npm install --omit=dev` (no instala nada) · Start: `node server.js`.
3. `render.yaml` ya trae la config. Variables opcionales:
   - `RX_TOKEN=TuClaveSecreta` → las rutas piden `?token=` o van incrustadas
     `https://tu-servicio.onrender.com/TOKEN/v1/…` (la forma que usa la app).
4. En la app: **Ajustes → Servidores de búsqueda** → pega
   `https://tu-servicio.onrender.com/TOKEN`.

## En Termux (tu teléfono, sin PC)

```bash
pkg install nodejs -y
cd servidor-rx-v8
node server.js          # la app lo detecta sola (localhost:8787)
node test-v8.js         # 26 ✓
node harvest-v8.js --mode direct --from 1 --to 150000 --types drama,movie --concurrency 12
```

## Archivos nuevos de la v8

```
gt2.js           el canal directo .translate.goog + índice del catálogo
harvest-v8.js    el cosechador (modo goog lento / modo Termux directo rápido)
catalog.jsonl    el catálogo cosechado (crece solo y con el uso)
harvest-state.json  progreso del cosechador (reanudable)
test-v8.js       batería de 28 comprobaciones en vivo
seed-populares.js  siembra los anime populares con alias (reanudable)
```
