# ANIMAX v1.0.4 · Monta tu página en Render GRATIS (paso a paso)

Esta carpeta es **toda la app web de ANIMAX, lista para desplegar**.
No necesitas programar nada: solo crear un repo en GitHub y conectarlo
a Render. Total: **~10 minutos**.

---

## ¿Qué hay dentro?

| Carpeta/Archivo | Qué es |
|---|---|
| `src/` | Toda la app: interfaz, API, motor de carrera, scrapers, proxy de video |
| `prisma/` | Esquema de la base de datos (SQLite, se crea sola) |
| `public/` | Iconos, PWA y archivos estáticos |
| `mini-services/` | Servicios extra OPCIONALES (no hacen falta para arrancar) |
| `render.yaml` | Configuración automática de Render |
| `package.json` | Dependencias y comandos |

La web es **autocontenida**: proxy de streaming, anti-ads tipo
AdBlock, extractores de embeds y la carrera "el primer frame gana"
corren TODO dentro del único servicio. Sin nada extra que pagar.

---

## PASO 1 · Subir el código a GitHub (3 min)

1. Descomprime este zip en una carpeta de tu computadora.
2. Entra a **github.com** → botón **New repository** → nombre
   `animax` → **Create repository**.
3. En la página del repo vacío, usa la opción **uploading an existing
   file** (arrastrar archivos) y sube **TODO el contenido de la
   carpeta** (no la carpeta encima: su contenido).
4. Botón **Commit changes** y espera a que suba todo.

> Consejo: si GitHub se atasca con muchos archivos, instala Git y
> haz `git init`, `git add .`, `git commit -m "ANIMAX"`,
> `git remote add origin <URL-de-tu-repo>`, `git push -u origin main`.

## PASO 2 · Crear el servicio en Render (3 min)

1. Entra a **dashboard.render.com** (crea cuenta gratis).
2. Botón **New +** → **Web Service**.
3. Conecta tu cuenta de GitHub y elige el repo `animax`.
4. Render lee el `render.yaml` y llena todo solo. Si te pide
   llenar a mano, copia EXACTAMENTE:

   | Campo | Valor |
   |---|---|
   | Runtime | **Node** |
   | Build Command | `npm install -g bun && bun install && mkdir -p db && bunx prisma generate && bunx prisma db push --accept-data-loss && npm run build` |
   | Start Command | `node .next/standalone/server.js` |
   | Instance Type | **Free** |

5. Pulsa **Create Web Service** y espera ~5 minutos (verás los
   logs de la compilación).
6. Cuando diga **Live**, abre tu URL:
   **https://animax.onrender.com** (o el nombre que hayas puesto).
   ¡Esa es tu página, para siempre!

## PASO 3 · Que NUNCA se duerma (2 min, gratis)

El plan free de Render duerme la web tras 15 min sin visitas y el
primer click tarda ~30 s en despertarla. Solución gratis:

1. Entra a **cron-job.org** (gratis, sin tarjeta).
2. **Create cronjob** → URL:
   `https://TU-ANIMAX.onrender.com/api/v1/keepalive`
3. Cada: **10 minutos** → **Create**.

Con eso la web está siempre despierta.

---

## ¿Y la app Android?

La APK (48 MB) y el código Android se descargan desde la sección
**Ajustes → DESCARGAS** de la web original, o abre directamente:

- `/descargas/ANIMAX-v1.0.1.apk` (release firmada)
- `/descargas/ANIMAX-v1.0.1-debug.apk` (debug, más pesada)

La app Android apunta a la URL del sandbox. Para apuntarla a TU
nueva web en Render: en Android Studio, cambia la constante
`BASE_URL` en `android-app/app/src/main/java/.../MainActivity.kt`
por tu URL de Render y recompila (el código fuente Android también
está en Ajustes → DESCARGAS).

---

## Preguntas rápidas

**¿La DB?** Es SQLite y se crea sola en el primer arranque
(`prisma db push` corre durante el build). Es solo caché: si Render
la borra al redeplegar, se regenera sin perder nada del usuario
(el progreso de episodios se guarda en el navegador/teléfono).

**¿Cuánto cuesta?** $0. El plan Free de Render incluye 750 horas
de servicio web al mes — sobra para 1 servicio siempre encendido
(con el cron del Paso 3).

**¿Puedo actualizarla?** Sí: cada vez que cambies algo en GitHub,
Render redepliega solo (autoDeploy).

**¿El video funciona igual que en el sandbox?** Sí: el proxy de
streaming, el AdBlock, la carrera de fuentes y los extractores
viajan DENTRO de la web. Nada más que configurar.

**¿Error de memoria en el build?** Si el build falla con "Killed",
ve a tu servicio en Render → Settings → Environment → añade
`NODE_OPTIONS` = `--max-old-space-size=2048` y redeploy.
