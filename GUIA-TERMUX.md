# RxPro Server v9.3 en Termux — paso a paso

Tu teléfono hace de servidor: la IP del móvil pasa páginas que bloquean
datacenters, y la app habla con el servidor por `127.0.0.1:8787` (cero latencia).
Render queda de respaldo (prioridad 2, con `render.yaml` incluido). Mismo código.

## Novedades de la v9 que se notan en el teléfono

| Novedad | Cómo se usa |
|---|---|
| **ARSENAL: 160+ sitios** | Portado del servidor ANIMAX: 63 espejos DooPlay + 25 clones AnimeFLV + 12 Fenix + 30 sitios de anime LATINO + 18 sub + los dedicados (tioanime, monoschinos, animefenix…). La sonda de salud (cada 30 min) mide cuáles viven desde TU IP y el motor usa esas primero. Estado: `GET /api/v1/arsenal`. |
| **Búsqueda en español** | Diccionario de 273 nombres: «ataque a los titanes», «caballeros del zodiaco», incluso «tanjiro» — el servidor los traduce al título que los sitios sí indexan. |
| **Motor rápido (meta 15 s)** | La búsqueda entrega EN CUANTO valida un vídeo en tu idioma — no espera a los sitios lentos. Todo en paralelo: semillas + 3 olas de web a la vez. |
| **Catálogo gigante de fábrica** | El zip trae 1 841 títulos con póster; al arrancar calienta más AniList en background, indexa fichas de TODOS los sitios del arsenal (ya no solo Pelisplus) y el crawler arranca a los 5 s. |
| **Prefetch** | El crawler pre-resuelve en background lo más buscado → lo popular se entrega en 0 ms. |
| **La raíz es la web** | `http://<ip-de-tu-teléfono>:8787/` desde cualquier dispositivo de tu red abre la PÁGINA del catálogo (antes era un JSON). JSON: `/?json=1`. |
| **Modo +18 (vídeos, no solo anime) DESACTIVADO por defecto** | Incluye hentai latino/sub y tubos de vídeo +18. Viene apagado de fábrica: el usuario lo activa en las configuraciones de la app (`POST /api/v1/adult/settings {"habilitar":true}`) o arrancando con `RXPRO_ADULT_ENABLED=true`; al activarlo, la pestaña Hentai pide el año de nacimiento (sesión de 24 h con cookie HttpOnly) — un menor no puede pasar, con rate-limit (10 intentos/hora) y auditoría. Al desactivarlo se cierran todas las sesiones al instante. |
| **Reproductor web** | En cada ficha, «▶ Buscar capítulo» resuelve el capítulo con el mismo motor que la app y lo reproduce en el navegador del dispositivo que esté viendo la página. |
| **Sin anuncios** | Las redes publicitarias de las páginas se descartan automáticamente: solo queda el contenido. |

## 1. Instalar Termux y Node

Instala Termux **desde F-Droid** (la de Play Store está anticuada y da problemas):
https://f-droid.org/packages/com.termux/

Abre Termux y ejecuta UNA VEZ:

```bash
pkg update -y && pkg upgrade -y
pkg install -y nodejs-lts curl git zip
node --version   # debe decir v22.x (node:sqlite necesita 22.5+)
```

> `node:sqlite` viene dentro de Node 22.5+. Si tu Node es menor, actualiza:
> `pkg install -y nodejs` (rama más nueva).

## 2. Copiar el servidor al teléfono

Opción A — desde este proyecto (pass-the-zip):

```bash
# copia rxpro-server/ a tu teléfono (cable, SD, o git clone de tu repo)
# dentro de Termux:
cd ~
cp /sdcard/Download/rxpro-server.zip .   # o donde lo dejaste
unzip rxpro-server.zip && cd rxpro-server
npm install --no-audit --no-fund   # dependencias reales: undici, cheerio, p-queue, iconv-lite, fast-xml-parser
```

Opción B — con git (si subiste el proyecto a un repo tuyo):

```bash
cd ~ && git clone <tu-repo>/rxpro-server.git && cd rxpro-server
```

## 3. Arrancar con un solo comando

```bash
node server.js
```

Verás:

```
[RxPro Server v2.0.0] termux · escuchando en 8787 · DB /data/.../rxpro.db · catálogo: en la app
```

Prueba rápida (en Termux):

```bash
curl http://127.0.0.1:8787/api/v1/health
```

## 4. Que no se muera: arranque automático + wake lock

### 4.1 Script de arranque

```bash
mkdir -p ~/.rxpro && cat > ~/.rxpro/server.sh <<'EOF'
#!/data/data/com.termux/files/usr/bin/bash
# RxPro server — arranque con wake lock
termux-wake-lock 2>/dev/null || true
cd ~/rxpro-server
exec node server.js
EOF
chmod +x ~/.rxpro/server.sh
pkg install -y termux-api   # para termux-wake-lock
```

Arranca siempre con:

```bash
~/.rxpro/server.sh
```

### 4.2 Arrancar al encender el teléfono

```bash
pkg install -y termux-services
mkdir -p $PREFIX/var/service/rxpro
cat > $PREFIX/var/service/rxpro/run <<'EOF'
#!/data/data/com.termux/files/usr/bin/sh
termux-wake-lock 2>/dev/null || true
cd ~/rxpro-server
exec node server.js 2>&1
EOF
chmod +x $PREFIX/var/service/rxpro/run
sv up rxpro
```

### 4.3 Que Android no lo mate (solo una vez, en Android):

1. Ajustes → Batería → **sin restricciones para Termux**
   (Ajustes → Aplicaciones → Termux → Batería → «Sin restricciones»).
2. Notificación de Termux → botón **ACQUIRE WAKELOCK** (está en la
   notificación expandible; también lo hace `termux-wake-lock`).

La APP RxPro además arranca un servicio en primer plano (wake lock propio)
mientras la usas, y le hace un `GET /health` cada 30 s: doble seguro.

## 5. La app, configurada para Termux

En la app: **Configuración → Servidores** (por defecto ya viene):

1. **Termux** → `http://127.0.0.1:8787` (prioridad 1)
2. **Render** → `https://tu-servidor.onrender.com` (prioridad 2; pon tu URL)

La app prueba Termux primero; si no responde en ~3,5 s pasa a Render
automáticamente. Si Render está dormido, la app muestra «despertando servidor»
y reintenta ~75 s.

## 6. Llegar desde el OTRO dispositivo (misma Wi-Fi o Tailscale)

### Misma red Wi-Fi

```bash
# en Termux: averigua la IP del teléfono
ifconfig wlan0 | grep inet     # p. ej. 192.168.1.50
```

En la app del OTRO teléfono: Configuración → Servidores → editar «Termux» →

```
http://192.168.1.50:8787
```

### Tailscale (fuera de casa, gratis)

```bash
pkg install -y tailscale    # en ambos teléfonos
tailscale up
tailscale ip -4             # IP 100.x.y.z de ESTE teléfono
```

En el otro dispositivo, servidor Termux → `http://100.x.y.z:8787`.

## 7. Diagnóstico: compara Termux vs Render

En la app: **Configuración → Diagnóstico → Benchmark (3 capítulos)**. Busca
Tensura 1x5, Rent 1x1 y Frieren 1x1 en el servidor activo y muestra ms reales
por fuente. Hazlo con Termux activo, y luego cambia la prioridad a Render y
repite: ahí tienes tu comparativa real. (El servidor guarda `last-benchmark.json`.)

## 8. Actualizar el servidor

```bash
cd ~/rxpro-server && git pull        # o descomprime el zip nuevo encima
sv restart rxpro                     # o Ctrl+C y ~/.rxpro/server.sh
```

## 9. Problemas típicos

| Síntoma | Causa | Solución |
|---|---|---|
| `node: command not found` | Node no instalado | `pkg install -y nodejs-lts` |
| `Cannot find module 'node:sqlite'` | Node < 22.5 | `pkg install -y nodejs` |
| La app no encuentra 127.0.0.1:8787 | Termux cerrado | abre Termux y ejecuta `~/.rxpro/server.sh` |
| Funcionaba y se durmió | batería/buenas noches | wakelock + «Sin restricciones» (paso 4) |
| 403 en las fuentes | IP del teléfono bloqueada por un sitio | normal en algunos; el motor pasa a la siguiente capa |
| En Render todo «requiere_webview» | datacenter bloqueado | así funciona el diseño: Termux primero, Render de respaldo |

## 10. ¿Y Render?

v3.0 es Termux-first: todo el flujo (recetas, buscadores, extractores, puente)
corre mejor con la IP de tu teléfono, que no está bloqueada por Cloudflare ni
por los CDNs de vídeo. Render ya no se necesita ni se configura.

Si un día quieres respaldo en la nube, el mismo código funciona (render.yaml
incluido), pero nota real medida: las webs latinas responden 403 a las IPs de
datacenter — por eso Termux es el camino principal y la app usa la WebView
oculta (capa 3) como puente cuando hace falta.
