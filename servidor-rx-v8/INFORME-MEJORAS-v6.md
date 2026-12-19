# Informe de mejoras — Servidor Rx MEGA v6.0

**Fecha:** 19-12-2026 · **Para:** Sofía · **Base:** servidor-rx-MEGA-v5-UNIVERSAL.zip

---

## 1. Diagnóstico del servidor v5 (probado en vivo)

| Prueba | Resultado v5 | Resultado v6 |
|---|---|---|
| Naruto cap 1 (anime) | ✅ 10 s (doodstream, 23 min, latino) | ✅ ~20 s |
| Interestelar (película) | ✅ 38 s (vimeos HLS, 169 min) | ✅ ~45 s |
| One Piece cap 1 | — | ✅ 21 s (uqload HLS) |
| Dragon Ball Z cap 50 | ❌ sin vídeo | ✅ 33 s (mp4upload) |
| Frieren cap 1 | ❌ sin vídeo | ✅ ~40 s (streamwish HLS vía EMBED69) |
| Breaking Bad cap 1 | ❌ solo tráilers | ⚠️ falla por contenido (ver §4) |

**Fallos encontrados en la v5:**

1. **Fan-out secuencial**: probaba páginas UNA a UNA → solo ~17-19 páginas en 75 s.
2. **403 intermitentes** de Cloudflare (pelisplushd, seriesmetro…) sin reintentos ni cookies.
3. **`tryPage("")`** fallaba con "Failed to parse URL" cuando solo se pasa `?q=` sin `url=`.
4. **Hosts sin extractor**: luluvdo (caído), listeamed, nupload, hglink, morencius → "sin extractor".
5. **Resultados basura** del buscador (fulltv, formulatv, apple.com, plex.tv…) que quemaban tiempo.
6. **Caché de 3 h** con enlaces HLS firmados que expiran en ~1 h → servía enlaces muertos.
7. **`slice(0,10)` en el fan-out**: las fuentes al final de la lista (seriesflixhd) nunca se sondeaban.
8. **Fuentes muertas**: pelisflix2.my aparcada, pelisplus2.ai/cinemitas/seriesmetro tras Cloudflare.

## 2. Mejoras aplicadas en la v6

### Red
- **`rawGetRetry`**: 3 intentos con espera exponencial contra 403/429/503 intermitentes.
- **Cookie jar por host**: conserva cookies de sesión entre peticiones (anti-Cloudflare).
- **Headers de navegador completos** (sec-ch-ua, sec-fetch…) en peticiones de páginas.
  - Ojo: los CDNs de vídeo reciben los headers clásicos (algunos CDN rechazan sec-fetch-dest: document).

### Resolve infinito
- **Pool de concurrencia (3 workers)**: las candidatas se prueban en paralelo; la primera con
  vídeo verificado gana y cancela el resto. Cobertura: de 19 → **150+ páginas** por resolve.
- **Round-robin por web** en el fan-out: cada fuente aporta su 1ª candidata antes de que
  cualquier web aporte su 2ª — todas las fuentes tienen turno.
- **Sinónimos JP/romaji**: "Frieren" también busca "Sousou no Frieren", "Attack on Titan" →
  "Shingeki no Kyojin", etc. (25 mapeos).
- **kind-aware**: series/películas occidentales ya no se buscan en webs de anime puro.
- **Cadena serie→temporada→episodio**: soporte para seriesflixhd (`/serie/` → `/temporada/x-1/` → `/episodio/x-1x1/`).
- Fix: `?q=` sin `url=` ya no revienta.

### Extractores nuevos (16 en total)
- **EMBED69 (red cuevana/cuevanapro)**: los enlaces van cifrados en `dataLink`
  (AES-256-CBC, IV = primeros 16 bytes). La clave es SHA-256(LINK_CHALLENGE + LINK_SALT),
  ambos viajan en el propio HTML → se descifran en el servidor y salen vidhide/voe/streamwish
  **con idioma (LAT primero)**. Integrado además con la API privada
  `/api/episodio/{type}/{slug}/{season}/{episode}` de cuevanapro para fichas con episodios
  en anclas `#s1-e1`.
- **nupload (nupload.my)**: player con URL partida en array base64-ofuscado
  (`atob(v) - K` → fromCharCode). Nombres de variables rotativos → detección por patrón.
- **voe con espejos**: sigue el redirect JS de voe.sx a dominios espejo aleatorios.
- **unpackJs v6**: soporta el formato nuevo `('payload',A,C,'keys'.split('|'))` de swhoi/streamwish.
- **Extractor genérico** de último recurso: sigue redirects JS con cookies y busca
  m3u8/mp4 en el player (listeamed, streamsb, vidmoly…).
- **Des-envoltura de wrappers**: `nupload.my/iframe/?url=<embed>` → embed real.
- **hglink.to** añadido al regex de streamwish.

### Caché
- TTL de 3 h → **40 min** (los HLS firmados de dood/streamwish/uqload mueren a la hora).
- Entradas con >25 min se **re-verifican** antes de servirse; si el enlace murió, se
  re-resuelve desde cero.

### Fuentes (auditadas 19-12-2026)
- **Fuera**: pelisflix2.my (aparcada), pelisplus2.ai, cinemitas (Cloudflare).
- **Dentro**: seriesflixhd.homes (series, funciona), gnula, repelis24, repelis28, cuevanapro
  (con su API de episodios), y las que ya funcionaban (latanime, henaojara, otakustv, cinecalidad…).
- **Filtro anti-basura ampliado**: fulltv, formulatv, apple, plex, pluto, betaseries, iq.com,
  plataformas de pago, prensa…

## 3. Lo que NO se puede prometer (y por qué)

Ningún servidor —ni este, ni los de Seekee o Zuper TV— puede garantizar el 100%:

1. **Contenido borrado**: Breaking Bad 1x1 existe en seriesflixhd pero TODOS sus uploads
   de nupload están borrados por DMCA y los voe son placeholders. Si nadie tiene el archivo,
   no hay link que resolver. El servidor ahora prueba 150+ páginas y 14 extractores, así que
   si está en cualquier rincón, lo encuentra.
2. **Captcha del lado del player**: algunos espejos de voe piden ALTCHA ("confirm you're
   human"). Eso requiere navegador real; el servidor ya lo salta probando otros servidores
   de la misma ficha (streamwish/vidhide suelen bastar).
3. **Cloudflare duro**: pelisplushd/seriesmetro bloquean datacenter IPs. Sin navegador
   headless (no cabe en el free tier de Render) no pasan; por eso hay fuentes alternativas.
4. **Enlaces que expiran**: por eso la caché ahora vive 40 min y re-verifica.

## 4. Cómo usar la v6

Igual que la v5 — la API no cambió:

```
node server.js                      # local
/v1/master/resolve?q=naruto&kind=anime&ep=1
/v1/master/search?q=interestelar&kind=movie
/v1/resolve?url=…                   # clásico
/v1/stream?url=…                    # proxy con Range
/v1/health                          # estado (v 6.0.0)
```

En Render: subir la carpeta igual que la v5 (render.yaml incluido). Config igual
(`RX_TOKEN`, `PORT`, `config.json`).

**Nota:** la app RxPro (web/) no necesita cambios: usa `/v1/resolve`, `/v1/search`,
`/v1/trending` y `/v1/proxy`, todos intactos.
