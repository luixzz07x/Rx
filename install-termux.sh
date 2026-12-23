#!/data/data/com.termux/files/usr/bin/bash
# RxPro Server v9.0 — instalador para Termux
set -e
echo "== RxPro Server v9.0 — instalación en Termux =="
pkg update -y && pkg install -y nodejs-lts
cd "$(dirname "$0")"
npm install --omit=dev --no-audit --no-fund
echo ""
echo "== Listo. Arranca el servidor con: =="
echo "   node server.js"
echo "   (la app RxPro lo detecta sola en http://127.0.0.1:8787)"
echo ""
echo "Desde tu red Wi-Fi, la WEB del catálogo está en la RAÍZ:"
echo "   http://<ip-de-este-teléfono>:8787/"
echo ""
echo "El catálogo ya viene poblado (anime, pelis, series, dramas y hentai +18"
echo "con verificación de edad); el crawler lo hace crecer solo. Todo vive en"
echo "rxpro.db (tu teléfono). Para desactivar la sección +18:"
echo "   RXPRO_ADULT_ENABLED=false node server.js"
