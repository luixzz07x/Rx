# PUENTE v6.2.2 — el servidor encuentra la URL exacta aunque el WAF lo bloquee

**El problema real** (comprobado a fondo): las 9 webs del ecosistema
(`/es/detail/{tipo}/{ID}`) usan Cloudflare con bloqueo **por IP** contra
servidores. Desde una IP de datacenter (Render) NO pasa nada: ni fetch, ni
Chromium real, ni proxies CORS públicos (todos devuelven 403/520/521), y los
buscadores no tienen indexadas las fichas. Lo ÚNICO que pasa el WAF es la
**IP del móvil del usuario** — justo lo que tu app ya hace al abrir páginas.

**La solución PUENTE** son 4 estrategias en cascada (`/v1/ultra/find`):

| Modo | Cuándo | Qué devuelve |
|---|---|---|
| `index` | El servidor ya conoce el título (su índice `ultra-index.json`) | La URL exacta **en 0 ms, sin tocar ninguna web** |
| `direct` | El servidor corre con IP que pasa el WAF (Termux, casa) | Fichas encontradas en las 9 webs |
| `serp` | Un buscador tuvo indexada la ficha | URL del ecosistema |
| `puente` | Todo lo anterior falla (Render bloqueado, título nuevo) | El **plan**: la app abre UNA búsqueda con su IP, le pasa el HTML al servidor y este devuelve las URLs exactas — y las **graba en el índice para siempre** |

El flujo que pediste («que el servidor me dé la URL completa y mi app la
abra con su IP») funciona así:

```
APP                                 SERVIDOR                          WEB
 │ GET /v1/ultra/find?q=rent a girlfriend&ep=1 │
 │────────────────────────────────────────────>│
 │            (modo index → listo, salta al paso 4)
 │            (modo puente → plan con la URL de búsqueda)
 │◄────────────────────────────────────────────│
 │                                              │
 │ 1. WebView oculta abre la búsqueda con TU IP │
 │─────────────────────────────────────────────────────────────>│
 │ 2. HTML de la página (con los enlaces /es/detail/…)          │
 │◄─────────────────────────────────────────────────────────────│
 │                                              │
 │ POST /v1/ultra/parse-search {q, host, html, ep}              │
 │────────────────────────────────────────────>│
 │                                              │ parsea, puntúa,
 │                                              │ graba en el índice
 │ 3. items[0].url = https://latino.solo-latino.com/es/detail/drama/FHlVhWt6O4KFZJnoMQejq-Rent-a-Girlfriend/1
 │◄────────────────────────────────────────────│
 │                                              │
 │ 4. Tu WebView visible abre esa URL con TU IP │
 │─────────────────────────────────────────────────────────────>│
 │    → tu motor de detección hace el resto     │
```

A partir de la primera vez, ese título responde en modo `index`: el
servidor ya NO necesita a la app ni a la web.

## Endpoints nuevos

### `GET /v1/ultra/find?q=<título>&ep=N`
Devuelve SIEMPRE algo utilizable:

```json
{
  "ok": true, "q": "rent a girlfriend", "mode": "index", "ep": 1,
  "items": [{
    "title": "Rent a Girlfriend", "kind": "drama",
    "id": "FHlVhWt6O4KFZJnoMQejq-Rent-a-Girlfriend",
    "url": "https://latino.solo-latino.com/es/detail/drama/FHlVhWt6O4KFZJnoMQejq-Rent-a-Girlfriend/1",
    "urls": { "sololatino": "https://…/1", "playspelis": "https://…/1", "flixlat": "…", "cuevana4br": "…",
              "dramasfree": "…", "flmsfree": "…", "moviesfree": "…", "pelicula": "…", "peliculaplay": "…" },
    "score": 100, "match": true,
    "abrirEn": "WebView de la app (tu IP móvil pasa el WAF)"
  }]
}
```

* `items[0].url` — **la URL completa con episodio**, lista para tu WebView.
* `items[0].urls` — lo mismo en las 9 webs (el ID es universal): si una
  falla, prueba la siguiente sin volver a buscar.
* Si `mode == "puente"`: sigue `plan` (abajo) para conseguir el HTML.

### `POST /v1/ultra/parse-search`
Body JSON `{ "q": "rent a girlfriend", "host": "latino.solo-latino.com", "html": "<html…>", "ep": 1 }`
(o el HTML crudo en el body con `?q=&host=&ep=` en la URL).

Respuesta: los items con `url`/`urls` exactas + `recorded` (cuántos títulos
quedaron grabados en el índice del servidor). Si la app manda por error la
página de bloqueo de Cloudflare, responde 400 explicándolo.

### `GET /v1/ultra/index`
Estado del índice: cuántos títulos responde ya el servidor solo y cuáles.

## El código para tu app (copia y pega)

### Opción A — Java en MainActivity.java (recomendada: WebView oculta)

```java
/* ═══ PUENTE: el servidor no puede buscar (WAF), el teléfono sí ═══
   Devuelve la URL exacta /es/detail/{tipo}/{ID}/{ep} vía el servidor. */
private void puenteBuscar(String titulo, int ep) {
    String SERVIDOR = "http://TU-SERVICIO.onrender.com/TOKEN"; // tu servidor Rx
    String busqueda = "https://latino.solo-latino.com/es/search?q="
            + android.net.Uri.encode(titulo);

    // 1) WebView OCULTA: abre la búsqueda con la IP del móvil (pasa el WAF)
    runOnUiThread(() -> {
        WebView wv = new WebView(MainActivity.this);
        wv.getSettings().setJavaScriptEnabled(true);
        wv.getSettings().setUserAgentString(
            "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36");
        wv.setWebViewClient(new WebViewClient() {
            @Override public void onPageFinished(WebView v, String url) {
                v.postDelayed(() -> {
                    // 2) saca el HTML ya renderizado (con los enlaces /es/detail/)
                    v.evaluateJavascript(
                        "(function(){return document.documentElement.outerHTML})()",
                        html -> puenteEnviarAlServidor(
                            SERVIDOR + "/v1/ultra/parse-search", titulo, "latino.solo-latino.com",
                            quitarComillas(html), ep));
                }, 3000); // 3 s: espera a que el JS de la web pinte resultados
            }
        });
        wv.loadUrl(busqueda);
        // la WebView oculta vive fuera de pantalla: no se ve nada
        ((android.view.ViewGroup) getWindow().getDecorView()).addView(wv, 1, 1);
    });
}

// 3) el HTML viaja al servidor, que parsea, responde y RECUERDA el título
private void puenteEnviarAlServidor(String endpoint, String q, String host, String html, int ep) {
    new Thread(() -> {
        try {
            org.json.JSONObject body = new org.json.JSONObject()
                    .put("q", q).put("host", host).put("html", html).put("ep", ep);
            java.net.HttpURLConnection c = (java.net.HttpURLConnection)
                    new java.net.URL(endpoint).openConnection();
            c.setRequestMethod("POST");
            c.setRequestProperty("Content-Type", "application/json");
            c.setDoOutput(true);
            c.getOutputStream().write(body.toString().getBytes("UTF-8"));
            String resp = new java.util.Scanner(c.getInputStream()).useDelimiter("\\A").next();
            org.json.JSONObject r = new org.json(resp);
            if (r.optBoolean("ok")) {
                String urlExacta = r.getJSONArray("items").getJSONObject(0).getString("url");
                runOnUiThread(() -> abrirEnWebViewVisible(urlExacta)); // ← tu flujo normal
            }
        } catch (Exception e) { Log.e("RxPro", "puente: " + e); }
    }).start();
}

private String quitarComillas(String s) { // evaluateJavascript devuelve "«html»" entre comillas
    if (s != null && s.length() > 2 && s.startsWith("\"")) s = s.substring(1, s.length() - 1);
    return s != null ? s.replace("\\\"", "\"").replace("\\n", "\n").replace("\\/", "/") : "";
}
```

### Opción B — JS puro (si prefieres hacerlo desde tu assets/index.html)

Mismo flujo con `fetch` desde Java (CORS: llámalo en el lado nativo, no
desde el WebView de la app). El servidor acepta el HTML crudo:

```
POST https://TU-SERVICIO.onrender.com/TOKEN/v1/ultra/parse-search?q=rent+a+girlfriend&host=latino.solo-latino.com&ep=1
Content-Type: text/html

<todo el HTML de la búsqueda, tal cual lo devolvió document.documentElement.outerHTML>
```

## Cómo reacciona la app a cada modo (lógica completa)

```js
const r = await serverFetch("/v1/ultra/find?q=" + encodeURIComponent(q) + "&ep=" + ep);
if (r.mode === "index" || r.mode === "direct" || r.mode === "serp") {
  abrirEnWebView(r.items[0].url);            // URL exacta, directo al grano
} else if (r.mode === "puente") {
  // primera vez que alguien busca este título: 30 líneas de Java (Opción A)
  // … tras el POST, items[0].url también llega lista
}
```

## Notas honestas

* **El índice vive en `ultra-index.json`** junto al servidor. En Termux/PC
  persiste para siempre. En Render el disco es efímero (se reinicia al
  redesplegar o tras dormir): los títulos se re-aprenden con 1 puente cada
  vez. Si quieres congelarlo, copia el `ultra-index.json` grown al repo y
  redespliega — el servidor lo carga al arrancar.
* **La primera búsqueda de cada título tarda ~4-6 s** (WebView + POST);
  las siguientes, **0 ms** en modo `index`.
* Si tu servidor corre en **Termux en el mismo teléfono**, todo sale en
  modo `direct` (la IP ya pasa el WAF) y ni siquiera necesitas el puente.
* El parser del HTML (`bridge.js → parseSearchHtml`) acepta cualquier web
  de las 9 como `host`, y también HTML de buscadores: manda el que sea.

## Test

```bash
node test-bridge.js     # 29 comprobaciones del flujo completo (sin internet)
```
