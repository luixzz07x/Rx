# Tu servidor Rx en Render — desde el teléfono, gratis, en ~30 minutos

Esto es lo que vas a conseguir: un servidor en la nube que la app usa sola,
sin botones ni ajustes. Le das a un capítulo → la app le dice «búscalo» →
él rastrea la web y devuelve el vídeo reproducible. Tú solo lo despliegues
una vez y se acabó.

**Todo cuesta 0 € y no necesitas PC** — solo el navegador de tu teléfono.

| Qué hace cada uno | |
| --- | --- |
| **La app** | catálogo vivo (AniList + Jikan = todo MyAnimeList: decenas de miles de animes que crecen solos cada día), plugin PelisPlus oculto, y lee las webs con Cloudflare usando SU WebView |
| **Tu Render** | el servidor **MEGA v2.0**: plugin maestro TODO-en-uno — anime, series y películas **100% latinas**. Busca en SearXNG+DDG+Bing y en 6 webs latinas verificadas, junta TODAS las fuentes en una sola tarjeta, y su **resolve infinito** abre cada reproductor (filemoon, dood, streamwish, mp4upload, voe), lo resuelve EN el servidor (con el PoW y el descifrado AES de filemoon incluidos), VERIFICA que el vídeo responde (Range 206 / #EXTM3U) y si no hay, sale a buscar MÁS páginas hasta dar con el vídeo reproducible. Nunca sub, siempre latino. **Todo JSON, nada visual** |

## Paso 1 — GitHub desde el móvil (10 min)

Render despliega desde un repositorio de GitHub, así que primero subes ahí
los archivos del servidor.

1. En el navegador del teléfono entra a **github.com** y crea una cuenta
   (gratis, solo correo).
2. Toca **+** (arriba a la derecha) → **New repository** → nombre
   `rx-server` → marca **Private** → **Create repository**.
3. Dentro del repo: **Add file → Upload files**. Sube desde tus
   Descargas, tras descomprimir `servidor-rx.zip`, **como mínimo estos 3**:
   - `server.js` (el servidor completo)
   - `package.json` (le dice a Render que es Node)
   - `render.yaml` (configura Render solo)

   También puedes subir `config.example.json` y las guías, si quieres.
   Si el botón de subir archivos no aparece, activa **«Sitio de escritorio»**
   en el menú ⋮ del navegador.
4. **Commit changes** (abajo) → los archivos quedan en tu repo.

## Paso 2 — Render (10 min)

1. Entra a **render.com** → **Get Started for Free** (con el correo o con
   tu cuenta de GitHub). **El plan Free no pide tarjeta**; si en algún
   paso te pide una, es que elegiste un plan de pago — vuelve y elige Free.
2. Conecta GitHub si te lo pide (permite ver tu repo privado).
3. Panel → **New +** → **Web Service** → selecciona tu repo `rx-server`.
4. Render lee el `render.yaml` y lo rellena todo solo. Si algo queda
   vacío, ponlo a mano:
   - **Runtime**: Node
   - **Build Command**: `npm install --omit=dev`
   - **Start Command**: `node server.js`
   - **Instance Type**: **Free**
5. **Deploy Web Service** y espera 2-5 min (verás el log en vivo).
   Al terminar te da tu URL: `https://rx-server-XXXX.onrender.com`.

## Paso 3 — El token (2 min, importante)

Tu URL es **pública**: cualquiera que la conozca podría usar tu servidor.
Con el token eso es imposible.

1. En tu servicio de Render: pestaña **Environment** →
   **Add Environment Variable**:
   - **Key**: `RX_TOKEN`
   - **Value**: pulsa **Generate Value** (o inventa una frase larga y
     rara, p. ej. `mi-gato-3Blue-2026-no-la-adivinas`)
2. El servicio se reinicia solo con el nuevo valor.

A partir de ahora: `/v1/health` y la raíz quedan abiertos (para el
keep-alive), y **el resto de la API exige el token**. Si alguien sin token
llama, recibe `401 token requerido` y ya.

## Paso 4 — Probar (1 min)

En el navegador del teléfono abre:

```
https://TU-SERVICIO.onrender.com/v1/health
```

Tienes que ver JSON puro: `{"ok":true,"app":"rx-server","token":true,...}`.
La raíz `/` también es JSON: el índice de la API. Nada visual, tal como
querías. También prueba:
`https://TU-SERVICIO.onrender.com/TU-TOKEN/v1/search?q=naruto`

## Paso 5 — Conectar la app (1 min, una sola vez)

**Opción rápida (recomendada para empezar):**

1. Rx Pro → **Ajustes → Servidores de búsqueda** → añade:
   `https://TU-SERVICIO.onrender.com/TU-TOKEN`
2. **Probar** → tiene que salir `✓ … 1 web(s)`. Listo: queda guardado
   para siempre en el teléfono.

**Opción «de fábrica» (la que va incrustada en el código):** en `RxPro.html`
(o en `web/app1.js` del fuente) busca la línea:

```js
const RX_RENDER_URL = "";
```

y pon tu URL con token:

```js
const RX_RENDER_URL = "https://rx-server-XXXX.onrender.com/Mi-Token";
```

Guardas y ya está **para siempre, oculto, sin botones**: la app lo usa
siempre el primero. Si además corres Termux en el teléfono, se suma solo;
el orden de búsqueda es siempre: **Render (o tus servidores) → plugin
PelisPlus → AniList → DuckDuckGo**. Nunca se queda en blanco.

## Paso 6 — Que no se duerma: tu «cron job» gratis (5 min)

El plan Free de Render apaga el servidor tras **~15 min** sin visitas y
tarda **30-60 s** en despertarlo (los cron jobs nativos de Render son de
pago). El truco gratis que lo evita:

1. Entra a **cron-job.org** (gratis, solo correo) → **Create cronjob**.
2. **URL**: `https://TU-SERVICIO.onrender.com/v1/health`
3. **Schedule**: cada 10 minutos (Advanced → `*/10` en minutos, o el
   preset «Every 10 minutes»).
4. **Create**. Listo: cada 10 min «toca el timbre», Render nunca lo
   duerme, y tu primera búsqueda del día es tan rápida como siempre.

cron-job.org te manda correo si falla, gratis — aviso temprano si algo
cae. 10 min < 15 min, así que siempre llega antes de que se apague.

## Tus webs favoritas también en Render

¿Quieres que tu Render busque en tus webs de siempre además de
DuckDuckGo? En el repo, junto a `server.js`, crea `config.json`:

```json
{
  "sites": [
    { "name": "MiWeb", "base": "https://mi-web-favorita.to", "search": "/?s={q}", "latino": true, "deep": true }
  ]
}
```

Luego en Render → **Environment** → nueva variable
`RX_CONFIG` = `./config.json` → **Manual Deploy → Deploy latest commit**.
Cada vez que cambies `config.json` en GitHub, Render redespliega solo.

## Límites del plan Free — sin sorpresas

| Límite | Qué significa para ti |
| --- | --- |
| 750 h/mes | Da para 24/7 (un mes son ~744 h) ✓ |
| Se duerme a los 15 min | **Solucionado** con cron-job.org (paso 6) |
| 512 MB RAM | Sobra para JSON. Sin puppeteer/Chromium (y no hace falta: las webs con Cloudflare las lee tu app con su WebView, que es lo que Cloudflare respeta) |
| 100 GB de salida/mes | Los metadatos JSON son nada. Solo cuenta si un día mandas mucho vídeo por `/v1/proxy`; lo normal es que el reproductor pire el stream directo |
| 1 solo servicio free por región | Te sobra: es uno |

**Honestidad técnica:** las webs con Cloudflare (pelisplushd incluida)
suelen responder **403 a los servidores de la nube** — a Render más aún
que a un teléfono. Por eso el diseño es: tu app lee esas páginas con su
propio WebView (desde tu IP de casa, Cloudflare lo trata como Chrome
normal) y tu Render hace todo lo demás: DuckDuckGo, abrir y resolver
páginas sin Cloudflare, contar capítulos, proxy. Cada uno en lo que
gana. Si una web cae o cambia, la app sigue buscando por las otras
rutas: no se queda en blanco.

## Si algo falla

- **401 token requerido** → el token está mal pegado. La URL completa es
  `https://…onrender.com/TU-TOKEN` (o `?token=TU-TOKEN`).
- **Tarda ~1 min en responder la primera vez** → estaba dormido; revisa
  que cron-job.org esté activo y con la URL correcta.
- **502 / Deploy failed** → pestaña **Logs** o **Events** en Render: casi
  siempre es un `server.js` mal subido o el repo vacío.
- **La app dice ✗ al Probar** → abre `/v1/health` en el navegador del
  teléfono: si ahí funciona, revisa que pegaste la URL con el token
  incluido.
- **Una web da 403** → Cloudflare contra la nube; esa web la leerá la app
  sola con su WebView. Normal y esperado.

## ¿Y sin nube?

Todo esto también puede correr **en tu propio teléfono** con Termux, sin
cuentas ni GitHub: es la guía **GUIA-GRATIS.md** (plan B, mismo servidor).
Render gana en comodidad (no depende de tu móvil); Termux gana en
simplicidad. El servidor es el mismo archivo `server.js` en ambos casos.
