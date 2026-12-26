/* RxServer · Service Worker mínimo y seguro
 * - Pre-cacha el shell (página principal) para instalación PWA
 * - NUNCA intercepta /api/ (streaming y búsquedas siempre en vivo)
 * - Estáticos same-origin: red primero, caché como respaldo (offline)
 */
const CACHE = "animax-shell-v1";
const SHELL = ["/", "/manifest.webmanifest", "/icons/icon-192.png", "/icons/icon-512.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches
      .open(CACHE)
      .then((c) => Promise.allSettled(SHELL.map((u) => c.add(u))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((claves) => Promise.all(claves.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  // API y streaming: siempre red (jamás cachear video ni resultados)
  if (url.pathname.startsWith("/api/")) return;
  // Navegación: red primero, shell cacheado como respaldo offline
  if (req.mode === "navigate") {
    e.respondWith(
      fetch(req).catch(() =>
        caches.match("/").then((r) => r ?? new Response("Sin conexión", { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } }))
      )
    );
    return;
  }
  // Estáticos: red primero con caché de respaldo
  e.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) {
          const copia = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copia)).catch(() => undefined);
        }
        return res;
      })
      .catch(() => caches.match(req).then((r) => r ?? Response.error()))
  );
});
