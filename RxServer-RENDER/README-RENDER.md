# RxServer-Fusion-ANIMAX en Render — versión definitiva

Este paquete es la **versión final del servidor, ya compilada**: dentro de
`app/` viaja el build de producción completo (Next.js standalone + la base
de datos con el índice de 3.950 animes + los hosts aprendidos). **Render no
compila nada**: solo copia los archivos a la imagen Docker. Despliegue en
2–4 minutos, una sola vez, y no hay que tocarlo más.

Pensado para el **plan gratis de Render (512 MB RAM · 0.1 CPU)**:

- RAM medida en pruebas: **139 MB al arrancar**, ~360 MB en el peor pico
  (resolviendo episodios), +3 MB por stream → cabe con margen.
- El heap está limitado (`--max-old-space-size=256`) para que nunca
  reviente el contenedor.
- La BD va **horneada dentro de la imagen** (el disco de Render gratis es
  efímero: se borra al reiniciar, por eso todo lo importante viaja dentro).

## 🚀 Despliegue en 4 pasos (una sola vez)

### 1 · Sube esta carpeta a GitHub

Descomprime `RxServer-RENDER.zip` y sube TODO su contenido como repo
(nuevo repo, **privado**). Desde Termux o PC, con git:

```bash
cd RxServer-RENDER
git init
git add .
git commit -m "RxServer definitivo"
git branch -M main
git remote add origin https://github.com/TU-USUARIO/rxserver.git
git push -u origin main
```

(Sin git: en github.com crea el repo y arrastra la carpeta descomprimida
al navegador. Funciona, pero son muchos archivos — mejor con git.)

### 2 · Crea el servicio en Render

1. Entra en **render.com** (regístrate con tu cuenta de GitHub).
2. **New +** → **Web Service**.
3. Conecta tu repo `rxserver`.
4. Render detecta el **Dockerfile** solo — no cambies nada:
   - Language: Docker ✓
   - Instance Type: **Free** ✓
   - (El `render.yaml` ya trae todo preconfigurado si prefieres
     **New + → Blueprint**.)
5. **Deploy** y espera 2–4 minutos (solo copia capas, nada que compilar).

### 3 · Comprueba

Abre `https://TU-SERVICIO.onrender.com/api/v1/salud` → debe devolver
`{"ok":true,...}`. La interfaz web del servidor también funciona
directamente en esa URL.

### 4 · Conecta RxPro

En la app: **Ajustes** → dirección del servidor →
`https://TU-SERVICIO.onrender.com` → **Conectar**. Listo: todo el
catálogo, enlaces cifrados sin rastro del origen, reproductor fullscreen.

## ⚠️ Lo que debes saber del plan gratis

| Cosa | Qué pasa |
| --- | --- |
| **Sueño tras 15 min** | Sin visitas, el servicio se apaga. El primer toque tarda **~1 min** en despertar (la app dirá "sin conexión": espera y vuelve a tocar). Si quieres evitarlo, un ping externo cada 10 min (cron-job.org) lo mantiene despierto. |
| **750 h/mes** | Da para 1 servicio 24/7 (un mes = 720–744 h). No montes varios. |
| **0.1 CPU** | La PRIMERA vez que abres un anime el servidor resuelve las fuentes (10–60 s). Después queda cacheado 6 h y va fluido. |
| **Disco efímero** | Al reiniciar se pierde lo aprendido en caliente; se regenera solo. El índice nunca se pierde (viaja en la imagen). |
| **Ancho de banda** | Cada video consume ancho de salida del plan. Uso personal = sin problema. Uso muy intensivo podría hacer que Render suspenda el servicio gratis (regla de "volumen alto de tráfico"); para uso fuerte, Starter $7/mes. |

## 🔒 ¿Y si quiero cambiar algo?

No hace falta: **no se actualiza cada 2 horas** — `autoDeploy` está
desactivado, así que ni los push ni nada redespliega solo. Si algún día
cambias código y quieres redesplegar: Render → tu servicio → **Manual
Deploy → Deploy latest commit** (vuelve a copiar capas, ~2 min).
