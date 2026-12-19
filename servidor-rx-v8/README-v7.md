# Rx Server v7.0 — «TRADUCTOR» 🌐

El servidor de Rx Pro que **encuentra cualquier anime por su título** y le
devuelve a la app la **URL exacta** de la ficha… y de propina el vídeo.

```
npm install        → nada, NO tiene dependencias
node server.js     → arranca en :8787 (PORT del entorno para Render)
node test-v7.js    → batería de 28 comprobaciones (28 ✓)
```

## Qué trae la v7 sobre tu v6.2.3

| Novedad | Qué hace |
|---|---|
| **gt.js — proxy traductor de Google** | TU TRUCO, verificado y automatizado: `translate.google.com/translate?sl=auto&tl=es&u=<web>` pasa el WAF de Cloudflare **desde la IP de Render** (los servidores de Google son los que visitan la web). Las fichas `/es/detail/{tipo}/{ID}/{ep}` llegan COMPLETAS (SSR) con episodios, temporadas y **m3u8 directos firmados**. |
| **`/v1/anime/search?q=`** | Cualquier título de anime → tarjetas (póster, año, episodios, sinopsis) del catálogo local **anime-db.json (5.005 títulos de AniList)** + búsqueda viva en AniList. Antes: 844 animes. Ahora: 5.005, y si no está, se busca al momento en AniList. |
| **`/v1/anime/find?q=&ep=`** | EL endpoint para la app: título → `items[].url` EXACTAS `/es/detail/{tipo}/{ID}/{ep}` (índice propio) + `cards` del catálogo + `plan` del puente si es primera vez. Mantiene los 4 modos de la v6 (index/direct/serp/puente). |
| **`/v1/anime/detail?id=&ep=`** | La ficha completa del capítulo vía proxy traductor: título, póster, temporadas, episodios, doblaje (es/ja/pt) y **m3u8 VERIFICADOS** (`#EXTM3U` comprobado). La app puede reproducir directo, sin abrir la web. |
| **`/v1/anime/verify?id=&ep=`** | ¿El m3u8 del capítulo sigue vivo? (los enlaces firman ~1 h). |
| **seed-index.js** | Pre-siembra `ultra-index.json` **sin tu teléfono**: cosecha temporadas y doblajes desde las semillas por el traductor. Ya trae las 5 temporadas de Rent-a-Girlfriend (es/sub/pt) y One Piece en 5 idiomas (20 fichas). |
| **Limitador de ritmo** | Google manda a `/sorry/` (CAPTCHA) si aprietas. gt.js encola TODAS las peticiones con ≥2,6 s de separación, reintenta con otro idioma de traducción y degrada con mensajes claros. |

Sigue siendo **100% JSON** (la raíz no tiene nada visual), sin dependencias,
con token opcional (`RX_TOKEN`), guard SSRF, caché y TODO lo de la v6.2.3
(puente app⇄servidor, extractores, ultra endpoints, autodescubrimiento…).

## La prueba real (hecha desde una IP de datacenter)

```
GET /v1/anime/detail?id=FHlVhWt6O4KFZJnoMQejq-Rent-a-Girlfriend&ep=1
→ { ok:true, title:"Rent-a-Girlfriend", dub:"latino", totalEps:12,
    seasons:[5], media:[{720P, verified:true},{540P ✓},{360P ✓}] }
```
y el m3u8 de 720P reproduce (24:27 min, `#EXTM3U`) — **sin tocar tu IP**.

## Cómo fluye la app (Rx Pro v2.0)

```
APP (móvil)                      SERVIDOR v7                     WEB (WAF)
 escribes "rent a girlfriend"
 │ GET /v1/anime/search?q=…      │
 │──────────────────────────────>│ catálogo 5.005 títulos → tarjetas
 │ 🌸 Rent-a-Girlfriend 2020     │
 │ tocas la tarjeta              │
 │ GET /v1/anime/find&q=&ep=1    │
 │──────────────────────────────>│ índice propio → URL exacta
 │  items[0].url = …/es/detail/drama/ID/1
 │◄──────────────────────────────│
 │ GET /v1/anime/detail&id=&ep=1 │  ← vía PROXY TRADUCTOR (IP Google)
 │──────────────────────────────>│──────────────────────────────────>│
 │  m3u8 720P VERIFICADO         │         ficha + mediaInfoList     │
 │◄──────────────────────────────│◄──────────────────────────────────│
 │ ▶ reproduce INSTANTÁNEO       │
 (si el servidor no lo conoce: modo PUENTE de la v6 → tu WebView oculta
  abre UNA búsqueda con TU IP, el servidor parsea el HTML y lo aprende)
```

El servidor **solo manda JSON**: la app lleva el catálogo, las portadas y
el reproductor — tal como lo pediste.

## Desplegar en Render (gratis, sin PC)

1. Crea un servicio **Web Service** → sube esta carpeta (o conéctala a un
   repo de GitHub).
2. Build: `npm install --omit=dev` (no instala nada) · Start: `node server.js`.
3. `render.yaml` ya trae la config. Variables opcionales:
   - `RX_TOKEN=TuClaveSecreta` → las rutas piden `?token=` o van incrustadas
     `https://tu-servicio.onrender.com/TOKEN/v1/…` (la forma que usa la app).
4. En la app: **Ajustes → Servidores de búsqueda** → pega
   `https://tu-servicio.onrender.com/TOKEN` (o edita `RX_RENDER_URL` en
   `web/app1.js` y recompila).

> Nota honesta: el índice (`ultra-index.json`) vive en memoria + archivo.
> En Render el disco es efímero: cada título nuevo se re-aprende con 1 puente
> la primera vez que alguien lo busca. Para congelar los aprendidos, baja
> `ultra-index.json` (endpooint `/v1/ultra/index`) y súbelo al repo antes de
> redesplegar. En Termux persiste solo.

## En Termux (tu teléfono, sin PC)

```bash
pkg install nodejs -y
cd servidor-rx-v7
node server.js          # la app lo detecta sola (localhost:8787)
node test-v7.js         # 28 ✓
node seed-index.js --max 60    # siembra más fichas cuando quieras
```
Desde Termux la IP pasa el WAF, así que TODO sale en modo `direct` y el
índice crece solo con cada búsqueda.

## Archivos nuevos de la v7

```
gt.js            el proxy traductor (limitador de ritmo, caché, verify)
seed-index.js    pre-siembra del índice (temporadas + doblajes)
anime-db.json    5.005 títulos AniList (3,6 MB, pósters incluidos)
ultra-index.json 20 fichas sembradas (crece solo)
test-v7.js       batería de 28 comprobaciones
```
