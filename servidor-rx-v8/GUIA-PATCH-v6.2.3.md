# PARCHE v6.2.3 «PUENTE» — guía para Sofi

Fecha: 19 de diciembre de 2026 · Basado en: servidor-rx-v6.2.2-PUENTE + RxPro v1.5

---

## 1. Por qué veías TODO EN BLANCO (el diagnóstico)

Probé tu servidor y tu app a fondo, y el problema NO era el WAF. Era esto:

> **Tu app nunca llamaba a los endpoints del PUENTE.**
> El servidor v6.2.2 ya sabía responder `/v1/ultra/find` (URL exacta) y
> `/v1/ultra/parse-search` (la app le pasa el HTML y él responde), pero la
> app Rx Pro v1.5 solo usaba `/v1/search`, `/v1/master/search` y
> `/v1/resolve`. Para las 9 webs del ecosistema el servidor sale desde una
> IP que el WAF bloquea → no encuentra nada → la app muestra blanco.

También comprobé a fondo que NO hay otra salida (no es que tu servidor esté mal programado):

| Fuente | Resultado real de la prueba |
|---|---|
| Bing (`site:solo-latino.com/es/detail/`) | **0 resultados indexados** |
| Google desde datacenter | captcha / nada indexado |
| Wayback Machine y Common Crawl | inaccesibles (y sin fichas archivadas) |
| Los IDs (`FHlVhWt6O4KFZJnoMQejq…`) | son **IDs opacos de base de datos**: no se pueden calcular a partir del título ni de TMDB (lo verifiqué con hashes) |

**Conclusión**: la única IP que pasa el WAF es la del teléfono. El diseño
PUENTE era la respuesta correcta — solo faltaba conectar la app. Eso es
exactamente lo que hace este parche.

---

## 2. Qué trae el parche

### 2.1 La APP (la parte importante: ya está listo, solo copiar archivos)

`web/app1.js`, `apk/assets/index.html` y `RxPro.html` traen ahora el
**cliente del puente**:

```
usuario busca «rent a girlfriend»
        │
        ▼
webCandidates()  ──►  ultraCandidates(q)
        │                   │
        │        GET /v1/ultra/find?q=…&ep=…   (al servidor)
        │                   │
        │        ┌──────────┴───────────┐
        │     mode index            mode puente
        │   (el servidor sabe       (el servidor no sabe
        │    la URL exacta)           la URL todavía)
        │        │                       │
        │        │              la WebView OCULTA de la app
        │        │              abre la búsqueda con la IP
        │        │              DEL MÓVIL (pasa el WAF)
        │        │                       │
        │        │              POST /v1/ultra/parse-search
        │        │              con el HTML  →  URLs exactas
        │        │                       │
        ▼ ◄──────┴───────────────────────┘
  las fichas /es/detail/…/1 salen PRIMERAS en los resultados
        │
        ▼
la app abre esa URL con su IP (como ya sabía hacer) y su motor
de detección saca el vídeo. El servidor GRABÓ el título en su
índice: la próxima búsqueda la responde él solo, en 0 ms.
```

- Sin cambios de Java: la WebView oculta que ya tenía tu app
  (`RxNative.extractPage`) devuelve el HTML — el parche la reutiliza.
- Si lo normal ya encontró resultados, no espera más de 9 s al puente;
  si no encontró nada, espera hasta 18 s. Aunque el usuario cancele, el
  puente sigue en background y el título queda grabado para la próxima.

### 2.2 El SERVIDOR (v6.2.3 — copia la carpeta completa)

| Cambio | Por qué |
|---|---|
| **FAIL-FAST del find**: directo 5 s, SERP 4 s (antes 20+15) | Con la IP de Render bloqueada, el find tardaba **16,7 s** en caer al modo puente: la app se quedaba sin el plan. Ahora responde el plan en ~10-13 s |
| **Guard SSRF** en `/v1/proxy` y `/v1/stream` | Cualquiera podía usar tu proxy para leer IPs internas (lo comprobé: se consultaba a sí mismo). Ahora 403 para IPs privadas y el bloque de metadatos 169.254.x |
| **Rotación de UA real** (net.js) | La rotación anunciada nunca rotaba (devolvía siempre el primer perfil) |
| **Limpieza del cookie jar viva** (server.js) | Era código muerto al arranque: en procesos largos la jar crecía sin límite |
| **Respaldo de películas arreglado** (resolve.js) | Evaluaba `net.embedsFetch`, que no existe: nunca se ejecutaba |
| **harvest.js + top-anime.json** (¡nuevo!) | Pre-siembra el índice con 834 títulos (los animes más buscados de Kitsu + series/películas de Cinemeta) desde una IP que pase el WAF. Ver §4 |
| **mock-eco.js + test-puente-app.js** (¡nuevo!) | Prueba TODO el flujo del puente sin internet, en 20 comprobaciones |
| test-bridge a prueba de zombis | Si una corrida anterior dejó el servidor vivo en 8788, ahora avisa en vez de fallar raro |

---

## 3. Probarlo TODO en 2 minutos (sin internet, en tu PC)

```bash
cd servidor-rx-v6.2.3
node test-bridge.js       # → PUENTE: 29 ✓ · 0 ✗
node test-puente-app.js   # → PUENTE-APP: 20 ✓ · 0 ✗  (incluye harvest.js)
```

`test-puente-app.js` monta un mock de las webs, arranca tu servidor de
verdad y ejecuta el flujo completo que hará la app, incluyendo:

- tu ejemplo «rent a girlfriend» → URL exacta con su ID real ✓
- título desconocido → plan del puente → HTML → POST → URL exacta ✓
- 2ª búsqueda del mismo título → modo index (el servidor ya sabe) ✓
- la página de bloqueo de Cloudflare detectada con mensaje claro ✓
- harvest.js sembrando títulos en lote y el servidor sirviéndolos tras reinicio ✓

---

## 4. «Que pase con TODOS los animes» — la pre-siembra (1 vez, ~15 min)

El índice de tu zip trae 2 títulos. Ejecuta **una vez** el cosechador
desde una IP que pase el WAF (tu teléfono con Termux, o tu casa) y el
servidor se sabrá de memoria los ~800 más buscados:

```bash
# EN TERMUX (recomendado: el servidor corre en el mismo teléfono):
pkg install nodejs -y
cd servidor-rx-v6.2.3
node harvest.js --server http://localhost:8787
#   → cada búsqueda se POSTea al servidor: su índice crece EN VIVO

# o EN TU CASA (PC, sin servidor corriendo):
node harvest.js
#   → escribe ultra-index.json aquí mismo
```

- Salida: `ultra-index.json` con cientos de entradas `{título → ID}`.
- **NO lo ejecutes en Render/VPS**: esa IP está bloqueada y verás 403
  (el script te avisa solo).
- Opciones útiles: `--sites 3` (probar 3 webs por título), `--delay 2000`
  (más pausa si alguna web se queja), `--limit 50` (probar con 50 primero).
- Puedes re-ejecutarlo cuando quieras: no sobrescribe lo aprendido y
  salta lo que ya tiene.

### ¿Y un anime que no esté en los 800?

Ese es el flujo puente normal: la primera persona que lo busque hace el
viaje de una vez (WebView oculta + POST) y queda grabado para siempre.
El índice crece solo con el uso real.

---

## 5. Integrar el parche en la APP (tus 2 opciones)

**Opción A — APK (la buena):** reemplaza `apk/assets/index.html` por el
de `RxPro-v1.5-PARCHE-PUENTE.zip` y recompila tu APK
(`scripts/build.py` de tu proyecto). MainActivity.java **NO necesita
ningún cambio**.

**Opción B — versión web:** reemplaza `web/app1.js` (y `RxPro.html` si lo
usas como página única). Ojo: el modo puente con la búsqueda oculta
requiere la app Android (la IP del navegador de un PC suele pasar el WAF
también, pero el HTML no se puede leer por CORS — por eso el flujo usa la
WebView nativa).

---

## 6. Despliegue a Render (resumen)

1. Copia la carpeta completa del servidor (incluido el `ultra-index.json`
   sembrado por harvest).
2. Activa `RX_TOKEN` (ahora más importante: el proxy ya no deja leer IPs
   internas, pero el token cierra todo lo demás).
3. Verifica: `https://TU-SERVICIO.onrender.com/v1/health` → `"v":"6.2.3"`.

---

## 7. Changelog v6.2.3 completo

**Servidor**
- `server.js` — guard SSRF en `/v1/proxy` + `/v1/stream` (bloquea IPs
  privadas y 169.254.x, también si vienen por DNS); limpieza del cookie
  jar al crear una jar nueva (antes era código muerto al arranque);
  versión 6.2.3.
- `plugins/ultraplugin/bridge.js` — fail-fast del find: modo directo con
  tope de 5 s (antes 20) y SERP con 4 s (antes 15), para que el plan del
  puente llegue a la app a tiempo.
- `plugins/ultraplugin/net.js` — la rotación de UA móvil ahora rota de
  verdad en los reintentos.
- `plugins/ultraplugin/resolve.js` — el respaldo de «película sin embeds»
  funciona: re-descarga la ficha y saca los iframes con `parseIframes`
  (antes evaluaba una función inexistente y nunca corría).
- `harvest.js` (nuevo) — pre-siembra del índice desde Termux/casa.
- `top-anime.json` (nuevo) — 834 títulos (Kitsu popularidad + Cinemeta).
- `mock-eco.js` + `test-puente-app.js` (nuevos) — prueba end-to-end del
  puente sin internet (20 comprobaciones).
- `test-bridge.js` — anti-zombis (avisa si el 8788 está ocupado) y
  SIGKILL al terminar.

**App (web/app1.js · apk/assets/index.html · RxPro.html)**
- `serverPost()` — POST JSON al primer servidor que responda.
- `ultraCandidates(q, ep)` — cliente del puente: `/v1/ultra/find`, y en
  modo puente abre la búsqueda con la WebView oculta (`rxNativeExtract`),
  detecta la página de Cloudflare, POSTea `/v1/ultra/parse-search` y
  devuelve las fichas exactas.
- `webCandidates()` — las fichas del ecosistema salen primeras, con
  tope de espera de 9 s (o 18 s si no hay nada más) y el puente sigue
  en background para grabar el título aunque el usuario cancele.

---

*Consejo final: corre `harvest.js` ANTES de desplegar. Con 800 títulos
pre-sembrados + el flujo puente para los que falten, «todos los animes»
queda cubierto. — Z, con cariño para Rx Pro.* ♥
