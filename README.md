# RxPro Server v9.3 — ARSENAL de 160+ sitios + resolvedor rápido + catálogo gigante

El servidor **NO transmite ni un byte de vídeo**: solo RESUELVE. Encuentra la
URL reproducible + los headers que el CDN exige y se los entrega a la app (la
app transmite el vídeo ella misma con su LocalProxy inyectando
Referer/UA/Range directo al CDN). El servidor manda, como mucho, JSON pequeño.

## Qué hay nuevo en la v9.3 (EL ARSENAL — portado del servidor ANIMAX 2.2.0)

| Novedad | Qué hace |
|---|---|
| **160+ sitios de búsqueda** | Portado del arsenal de ANIMAX: **63 espejos DooPlay** (pelisplus/pelisfree/pelispop/cuevana…), **25 clones AnimeFLV**, **12 Fenix**, **30 sitios de anime LATINO** (animelatinohd, animedlatino, animemovil, shuu, solo-latino, latinatime…) y **18 sub**, más los sitios dedicados con buscador propio (tioanime `/directorio?q=`, monoschinos, animefenix.tv, animeblix…). Cuando un dominio muere, otro espejo de la misma familia responde. Medido: **26/162 vivas incluso desde una IP China**; desde Render o tu teléfono, muchas más. |
| **Sonda de salud (la «ultraronda»)** | Al arrancar se sondean las 160+ en paralelo (25 s) y el motor usa las **VIVAS primero** + una muestra rotante de las muertas (los espejos reviven). Refresco cada 30 min. Estado: `GET /api/v1/arsenal` · re-sondar: `POST /api/v1/arsenal/probe`. |
| **Diccionario latino (273 entradas)** | Portado del ANIMAX: «ataque a los titanes»→Shingeki no Kyojin, «caballeros del zodiaco»→Saint Seiya, incluso personajes («tanjiro»→Kimetsu no Yaiba). El usuario busca en español y los sitios indexan por romaji: el diccionario une ambos mundos (variantes de búsqueda + juez anti-confusión). |
| **Fichas de TODOS los sitios** | El crawler ya no solo tiene Pelisplus: lista AnimeLatinoHD, AnimeDLatino, AnimeBlix, AnimeMovil, AnimeOnline, Shuu, SoloLatino, TioAnime, MonosChinos, AnimeFenix, LatAnime… (probado e2e: «Ataque a los Titanes» 1x1 → HLS latino validado y recomendado). |
| **Deploy en Render** | Incluye `render.yaml` (plan free, health check en `/api/v1/health`): conéctalo al repo y deploy. La sonda adapta las semillas a la IP de Render (EE. UU.: muchas más vivas que desde un teléfono bloqueado). |

## Qué hay de la v9.2 (velocidad y catálogo gigante)

| Novedad | Qué hace |
|---|---|
| **META 15 s: salida temprana** | La búsqueda se cierra EN CUANTO aparece un vídeo validado en el idioma pedido (chequeo cada 300 ms) — ya no espera a que mueran las semillas lentas. Medido: la misma búsqueda pasó de 65 s a 37 s desde una IP de datacenter China (la peor IP del mundo para sitios latinos); desde tu teléfono la cadena es 5-10× más corta. Repetida: **1 ms** (caché). Cada `done` reporta `ms_total`, `capa_ganadora` y `meta_15s: cumplida/excedida`. |
| **Todo EN PARALELO** | Semillas + ola 1 web desde t=0, ola 2 (variantes) a los +12 s, ola 3 (genéricas) a los +28 s — todas viviendo a la vez (antes: la web esperaba a las semillas y las olas corrían en serie: un título difícil pagaba 65 s + 3×60 s). |
| **Prefetch predictivo** | El crawler (6ª tarea) pre-resuelve en background el episodio 1 de lo más buscado — lo popular se entrega en 0 ms. |
| **Catálogo GIGANTE de fábrica** | El zip trae **1 841 títulos** con póster (1 256 anime + 198 películas + 126 series + 81 doramas + 180 +18), y al primer arranque calienta en background más páginas de AniList (popularidad 5-24 + trending) si aún no llega a 1 600. Las fichas de los sitios se indexan desde el primer minuto y el crawler arranca a los **5 s** (no a los 90). |

## Qué hay de la v9.1

| Novedad | Qué hace |
|---|---|
| **Motor que NO se rinde (3 olas)** | La app pregunta → el servidor revisa si ya lo tiene (índice + caché: milisegundos) → si no, busca en TODA la web: ola 1 = 28 semillas latinas + buscadores abiertos; ola 2 = variantes del título (español/inglés/romaji); ola 3 = genéricas. No para hasta entregar vídeo validado en el idioma pedido. |
| **Modo +18 de TODO (vídeos), desactivado por defecto** | No solo anime hentai: hentai latino/sub (hentaila + hentaihaven + hentai.tv) y tubos de vídeo +18 (xvideos, xnxx, pornhub, redtube). **Viene DESACTIVADO de fábrica**: se activa en las configuraciones de la app (`POST /api/v1/adult/settings {"habilitar":true}`) o con `RXPRO_ADULT_ENABLED=true`; al activarlo sigue exigiendo verificación de edad por año de nacimiento; al desactivarlo se cierran TODAS las sesiones al instante. |
| **Latino ante todo** | La capa web se explora mientras falte vídeo **en el idioma pedido** (si encontró sub pero pediste latino, sigue buscando el latino), y las queries usan las frases exactas de los sitios latinos («audio latino», «español latino») + los alias verificados de cada título. |

## Qué hay de la v9

| Novedad | Qué hace |
|---|---|
| **La raíz es la web** | Al abrir `http://<ip>:8787/` desde cualquier dispositivo de tu red aparece la PÁGINA del catálogo (antes era un JSON). El JSON sigue en `/?json=1`. |
| **Sesión +18 con protección de menores** | Con el modo activado, la sección +18 exige verificación de edad: año de nacimiento + confirmación, token firmado en cookie HttpOnly (web) o `X-Adult-Token` (app), expira en 24 h, rate-limit 10 intentos/hora por IP, auditoría de intentos. Sin sesión: ni títulos, ni pósters, ni sinopsis viajan. |
| **Páginas listas al comenzar** | 1 841 títulos de fábrica (ver arriba); sin red: pelis/series/dramas vienen con póster y año reales en `seed/seed-extra.json`. |
| **Crawler de 6 tareas** | Arranca a los 5 s y rota cada 90 s: AniList (hasta 300 páginas) → fichas de sitios → sitios nuevos → hentai (si el modo +18 está activado) → enriquecer pósters → prefetch. El catálogo crece solo en TODAS las secciones. |
| **Filtro anti-anuncios** | Las redes publicitarias (adtng/exoclick/juicyads/popalars…) se descartan por host, path, etiqueta («Ads 300x250») y tamaño ANTES de gastar una petición. Solo queda el anime/película. |
| **Reproductor web** | En cada ficha: «▶ Buscar capítulo» resuelve el capítulo con el MISMO motor que la app y lo reproduce en el navegador (hls.js con fallback nativo). Los capítulos ya mapeados son clicables. |
| **🎲 Al azar** | `/web/al-azar` y `/api/v1/catalog/random` — «¿qué veo hoy?». Respeta la sesión +18. |
| **Motor más ancho** | Descubre **URLs construidas en JS** (players SPA tipo dotanborito: el HTML está vacío pero el bundle revela la plantilla del m3u8), navega episodios `/media/<slug>/1` y `/video12345/` (tubos), juzga el título de la página parte por parte (título, og:title, h1, JSON-LD) y usa los alias latinos («Aquella vez que me convertí en slime») como variantes de búsqueda. |
| **Nunca en blanco** | Si las semillas y las 3 olas no validan vídeo, entrega las fichas indexadas del catálogo como `solo_web` (la app las abre con SU red). Recomendado: si no hay vídeo en el idioma pedido, se recomienda el mejor disponible con aviso de idioma. |

## Arquitectura (v5-v9, sin cambios para la app)

```
app → POST /api/v1/sources/search {title, season, episode, idioma, kind}
server → 0) índice aprendido (instantáneo) → 1) caché de resoluciones (TTL 25 min
         + stale 6 h) → 2) semillas (28 sitios latinos, estructura descubierta
         al vuelo) ∥ búsqueda web abierta (4 motores) → 3) discovery adaptativo:
         ficha → capítulo → players → extractores/packers/URLs construidas →
         validación REAL (GET + firma HLS/MP4) → ranking por idioma
app → GET /api/v1/sources/search/:id/events (polling o SSE)
server → fuentes: {url, formato, headers, idioma, estado}
app → reproduce directo del CDN con su LocalProxy (o WebView si solo_web)
```

## Modo +18 (para la app)

```
0. (una vez) El usuario lo activa en Configuración de la app:
   POST /api/v1/adult/settings  {"habilitar": true}
   → el servidor guarda el flag y muestra la sección +18 (desactivado = 403 en todo).

1. POST /api/v1/adult/verify  {"nacimiento": 1995, "confirma": true}
   → 200 {"token": "adult_<hex>", "expira_en_ms": 86400000}   (o 403 con el motivo)

2. Llamar con el token:  header X-Adult-Token: adult_<hex>
   - GET  /api/v1/catalog/section/hentai
   - POST /api/v1/sources/search {"title": "...", "kind": "hentai"}
     (el motor busca hentai latino/sub Y tubos de vídeo +18)

3. POST /api/v1/adult/logout (con el token) cierra UNA sesión.
   POST /api/v1/adult/settings {"habilitar": false} apaga el modo
   y cierra TODAS las sesiones +18 al instante.
```

En la web: `/web/hentai` pide el año de nacimiento y pone la cookie `rx18`
(HttpOnly, 24 h). Un menor de 18 no puede crear la sesión (el año se evalúa de
verdad) y los intentos quedan auditados (10/hora por IP).

## Arrancar en Termux

```bash
pkg install -y nodejs-lts curl git zip   # node 22.5+ (node:sqlite)
# copia el zip al teléfono, descomprime y:
npm install --no-audit --no-fund
node server.js        # http://127.0.0.1:8787  (la RAÍZ es la web)
```

La primera vez siembra el catálogo (pelis/series/dramas con póster real) y
calienta AniList; después el crawler lo hace crecer solo. Todo vive en
`rxpro.db` (SQLite en tu teléfono). Ver `GUIA-TERMUX.md` para wake lock,
arranque automático y acceso desde tu red.

Nota honesta: desde IPs de datacenter muchos sitios latinos dan 403; con la IP
de tu teléfono (Latinoamérica) es donde la búsqueda abre todo. El diseño es
Termux-first por eso, y la app tiene la WebView oculta como puente (capa 3).

## Pruebas

```bash
node test/v9-suite.js    # 42/42: default-off, activación, gate +18, verificación, rate-limit…
node test/run.js         # 72/72 + 19/19 anti-confusión (red real)
node test/acceptance.js  # aceptación con validación real de medios
```

## Variables de entorno

| Variable | Default | Qué hace |
|---|---|---|
| `PORT` | 8787 | puerto de escucha |
| `RXPRO_DB` | `./rxpro.db` | ruta de la SQLite |
| `RXPRO_API_KEY` | — | exige `X-Api-Key` en /api/v1 |
| `RXPRO_ADULT_ENABLED` | `false` | `true` = fuerza el modo +18 activado desde el arranque (el usuario también puede activarlo con POST /api/v1/adult/settings) |
