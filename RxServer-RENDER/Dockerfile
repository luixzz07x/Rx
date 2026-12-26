# ═══════════════════════════════════════════════════════════════
# RxServer-Fusion-ANIMAX · VERSIÓN DEFINITIVA PARA RENDER (gratis)
#
# - No compila NADA en Render: el build de producción ya viene hecho
#   dentro de ./app (Next.js standalone + node_modules trazados).
#   El despliegue en Render son solo capas COPY → listo en ~2-3 min.
# - Pensado para el plan FREE (512 MB / 0.1 CPU): heap limitado a 384 MB
#   y todo el índice horneado en la imagen (la BD vive en disco
#   efímero, así que va DENTRO del contenedor).
# - Puerto: Render inyecta PORT (10000); server.js de Next standalone
#   ya lo respeta y escucha en 0.0.0.0.
# ═══════════════════════════════════════════════════════════════
FROM node:24-slim

# El proxy de streaming usa curl como fallback (pasa el filtro TLS de
# varios CDN donde undici recibe 403) — node:24-slim no lo trae.
RUN apt-get update \
 && apt-get install -y --no-install-recommends curl ca-certificates \
 && rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production
# 512 MB de RAM (medido en pruebas: ~358 MB en reposo, +3 MB por stream):
# heap limitado a 256 MB para que V8 compacte y nunca pase de ~420 MB
ENV NODE_OPTIONS=--max-old-space-size=256
# Evita que Prisma/better-sqlite3 escriban fuera del contenedor
ENV TMPDIR=/tmp

WORKDIR /app
COPY app/ ./

EXPOSE 3000
CMD ["node", "server.js"]
