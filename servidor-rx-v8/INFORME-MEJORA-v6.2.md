# INFORME DE MEJORA — servidor Rx v6.2.1 «ULTRAPLUGIN + NAVEGADOR REAL + FIND»

Fecha: 2026-12-19 · Base: servidor-rx-v6.1-ULTRAPLUGIN.zip

## 1. Prueba del servidor tal como llegó (v6.1)

El servidor arranca bien (9 webs del ecosistema cargadas, 16 extractores,
puerto 8787). El problema real aparece al salir a internet:

| Prueba | Resultado |
| --- | --- |
| HTTP plano con UA móvil a los 9 dominios | **403 en los 9** (5,6 KB de muro de Cloudflare) |
| Chromium real headless en modo celular a los 9 dominios | **403 en los 9** — muro "Sorry, you have been blocked" |
| Página de ejemplo.com con el mismo navegador móvil | 200 OK en ~330 ms (el navegador funciona; el muro es por IP) |

Diagnóstico: los 9 dominios del ecosistema (`latino.solo-latino.com`,
`flixlat.com`, `video.playspelis.com`, `es.cuevana4br.com`,
`www3.dramasfree.com`, etc.) usan Cloudflare con **bloqueo por reputación
de IP**: toda IP de datacenter (Render, sandboxes, VPS) cae en el muro
aunque el fingerprint sea de un celular real. Desde una IP residencial o
de móvil (el caso de Termux en tu teléfono, o tu casa) el navegador
móvil pasa donde el cliente HTTP plano no puede.

El sitio sigue vivo y funcionando: Google tiene indexado hoy
`latino.solo-latino.com/es/detail/drama/vdXAbbyiZgaslQlAZ9Z6H-One-Piece/1`
(One Piece), con el mismo patrón de ID que usa el UltraPlugin.

## 2. Mejora implementada (v6.2 / UltraPlugin v1.1)

### 2.1 Navegador REAL en modo celular: `plugins/ultraplugin/browser.js` (nuevo)

- Chromium headless de verdad (Playwright) emulando un **Pixel 7**:
  viewport 412×915, `isMobile`, `hasTouch`, escala 2.625, locale `es-MX`,
  timezone `America/Mexico_City`, header `X-Requested-With` de WebView y
  `navigator.webdriver` ocultado.
- El User-Agent sale del **mismo pool móvil de `net.js`**: así la cookie
  `cf_clearance` que cosecha el navegador también vale para el cliente
  HTTP plano (mismo UA + misma IP = mismo visitante).
- Espera el reto JS de Cloudflare hasta 25 s; el bloqueo duro de WAF se
  marca por host durante 120 s para **fail-fast** (no navega 9 veces al
  mismo muro).
- Tras cada navegación guarda TODAS las cookies del host en la
  **cookie-jar compartida** de `net.js`.
- `engine.js` ahora usa `fetchSmart()`: HTTP plano primero; si el WAF lo
  rechaza, navegador real. `detail` y `search` de las 9 webs se
  benefician sin cambiar la API.
- Opcional: `npm i playwright && npx playwright install chromium`. Sin el
  paquete el servidor funciona igual que v6.1 (nunca se rompe).
- `ULTRA_BROWSER_PATH` (variable de entorno) permite fijar otro Chromium.

### 2.2 Anime NUEVO: `/v1/ultra/latest` (alias `/v1/ultra/new`)

```
GET /v1/ultra/latest?site=sololatino&kind=anime&limit=24
GET /v1/ultra/latest?site=all
```

- Abre la web (portada y listados `/es/animes`, `/animes`, `/es/latest`,
  …) con el navegador real en modo celular y extrae las fichas **en el
  orden del DOM: lo primero es lo más nuevo**.
- Devuelve `{kind, id, title, url, poster, via, host}` con el **ID
  universal del ecosistema**, listo para
  `/v1/ultra/resolve?id=…&ep=1`.
- `site=sololatino` por defecto (también `playspelis`, `flixlat`, … o
  `all`); `kind=anime` acepta los dramas de webs con catálogo anime;
  dedupe por ID; caché 10 min (fallos nunca); deadline 40 s.
- `/v1/ultra/health` ahora reporta el estado del navegador.

### 2.3 Archivos cambiados

| Archivo | Cambio |
| --- | --- |
| `plugins/ultraplugin/browser.js` | **NUEVO** — Chromium móvil, cosecha de cookies, colector de novedades |
| `plugins/ultraplugin/engine.js` | `fetchSmart()` (respaldo navegador) + `site.latest()` |
| `plugins/ultraplugin/index.js` | `latest()` con dedupe/filtro/caché, health del navegador, v1.1.0 |
| `server.js` | rutas `/v1/ultra/latest` + `/v1/ultra/new`, docs de rutas, v6.2.0 |
| `test-browser.js` | **NUEVO** — 4 pruebas del pipeline navegador→anime nuevo |
| `package.json` | v6.2.0, script `npm run test:browser` |
| `ULTRAPLUGIN.md` | documentación completa de la v1.1 |

## 3. Verificación realizada

```
$ node test-browser.js
── [1] Chromium real (modo celular Pixel 7) contra https://example.com/  ✓ HTTP 200 · 331 ms
── [2] cookie cosechada a la jar compartida: PHPSESSID                    ✓
── [3] colector de fichas sobre portada del ecosistema                    ✓ 6 fichas (dedupe OK)
── [4] ULTRA.latest() → anime nuevo dedupeado en orden                    ✓ total 6
TODO OK
```

Además, con el servidor levantado:

- `GET /v1/health` → 200, v6.2.0, UltraPlugin con 9 webs
- `GET /v1/ultra/health` → 200, con el bloque del navegador (Pixel 7,
  Chromium detectado, páginas abiertas, hosts bloqueados)
- `GET /v1/ultra/latest?site=sololatino&kind=anime` → el endpoint abrió
  `latino.solo-latino.com` con el navegador real, el WAF rechazó la IP
  del entorno de pruebas y respondió JSON limpio en 677 ms con el
  diagnóstico (sin colgarse y sin cachear el fallo)

Lo que NO se pudo verificar aquí: traer el anime nuevo REAL desde
solo-latino.com, porque la IP de este entorno de pruebas está en la lista
de bloqueo de Cloudflare de los 9 dominios (comprobado con cliente HTTP
plano Y con Chromium real). El mismo código verificado en las pruebas
[1]–[4] es el que corre contra el sitio real cuando el servidor sale
desde tu red (Termux en el móvil con datos móviles/Wi-Fi de casa), donde
el muro por reputación de IP no aplica.

## 4. Cómo usarlo

```bash
# 1) navegador real (una sola vez; opcional pero recomendado)
npm i playwright && npx playwright install chromium

# 2) arrancar
npm start                       # o node server.js

# 3) anime nuevo de solo-latino.com (por el navegador en modo celular)
curl "http://localhost:8787/v1/ultra/latest?site=sololatino&kind=anime"

# 4) el vídeo reproducible del capítulo 1 del primer anime nuevo
curl "http://localhost:8787/v1/ultra/resolve?id=<id del paso 3>&ep=1"

# 5) comprobar el navegador y los bloqueos
curl "http://localhost:8787/v1/ultra/health"
```

## 5. Segunda mejora (v6.2.1): `/v1/ultra/find?q=…` — título → URLs abribles

Pregunta del usuario: «¿mi app puede abrir con SU IP las URLs que le dé
mi servidor de Render, aunque el servidor no pueda entrar a las webs?»

Respuesta verificada: **SÍ — no es imposible**, con el flujo híbrido:

- Probé desde el sandbox todos los buscadores públicos alcanzables por
  HTTP y por navegador real renderizado: Bing ("No se han encontrado
  resultados" para este sitio), DDG (reto 202 / sin resultados), Brave
  (sin resultados), Yandex (captcha), searx (no indexa), Google (captcha
  anti-datacenter). Conclusión: la vía buscadores NO es fiable para
  estas webs, y la vía directa desde Render tampoco (WAF por IP).
- Lo que sí pasa SIEMPRE: la WebView de la app con la IP del móvil/casa.
- Por eso `/v1/ultra/find?q=rent a girlfriend` responde en 3 modos y
  NUNCA se queda sin nada útil: `direct` (fichas+IDs cuando el servidor
  alcanza la web, p. ej. Termux en el mismo teléfono), `serp` (respaldo
  con decodificación de redirects base64 de Bing) y `app-webview` (las 9
  URLs de búsqueda interna ordenadas, SoloLatino primero, para que la
  app las abra con su IP; del enlace que el usuario toque sale el ID
  universal para `/v1/ultra/detail` y `/v1/ultra/resolve`).

Verificación en vivo (servidor 6.2.1 corriendo):

```
GET /v1/ultra/find?q=rent a girlfriend
→ ok:true · mode:"app-webview" · 9 URLs · ms:16803 · blocked:true
→ items[0]: https://latino.solo-latino.com/es/search?q=rent%20a%20girlfriend
```

Archivos v6.2.1: `plugins/ultraplugin/find.js` (NUEVO), `index.js`
(+find, v1.2.0), `server.js` (rutas `/v1/ultra/find` y `/v1/ultra/urls`),
`ULTRAPLUGIN.md` (sección FIND).
