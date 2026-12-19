/* ================================================================
   UltraPlugin · engine.js — fábrica de sitios (motor común)
   ================================================================
   Las 9 webs del UltraPlugin usan el MISMO motor de detalle:

       https://{host}/es/detail/{drama|movie}/{ID}-{slug}/{ep?}

   El ID es la clave universal: "MdpUkP2oMneAfFppRBkY4-One-Piece"
   funciona (o debería) en cualquiera de los 9 dominios, igual que un
   ID de tmdb sirve en todos los plugins de Stremio. Este motor:

     1. construye la URL de detalle en CADA dominio con el ID que le
        dan (con slug, sin slug, y variantes de respaldo),
     2. descarga la página en paralelo desde el celular (UA móvil),
     3. la pasa por parse.js (auto-detección),
     4. construye la URL del EPISODIO pedido y saca sus reproductores,
     5. entrega los embeds al resolve.js para extraer el vídeo real.

   Cada archivo sites/*.js solo declara sus constantes y quirks; el
   comportamiento compartido vive aquí — un solo lugar que mantener.
   ================================================================ */
"use strict";

const net = require("./net");
const parse = require("./parse");
const browser = require("./browser");

/* ---------- fetch con respaldo de NAVEGADOR REAL (v6.2) ----------
   Si el cliente HTTP plano cae en el WAF/reto de Cloudflare, la misma
   URL se abre en Chromium en modo celular; el navegador cosecha las
   cookies (cf_clearance) a la jar compartida de net.js, así que las
   siguientes peticiones planas entran limpias. Con opts.browser=false
   (o extra.noBrowser) se desactiva para sondeos rápidos. */
async function fetchSmart(url, ms, extra) {
  extra = extra || {};
  const r = await net.fetchText(url, ms, extra);
  if (r.ok) return r;
  if (extra.noBrowser || optsNoBrowser(extra)) return r;
  const bl = net.looksBlocked(r.html, r.status);
  const netFail = !r.status && (r.error || "").includes("sin respuesta");
  if (!bl && !netFail) return r;
  const b = await browser.get(url, { ms: 30000 });
  if (b.ok) return { ok: true, html: b.html, status: b.status, url: b.url, via: "browser" };
  // ni plano ni navegador: devolvemos el fallo ORIGINAL (plano) enriquecido
  return { ...r, error: (r.error || "bloqueo HTTP " + r.status) + (b.error ? " · navegador: " + b.error : "") };
}
function optsNoBrowser(extra) {
  return Object.keys(extra).some(k => k.toLowerCase() === "no-browser" || k.toLowerCase() === "nobrowser");
}

/* ---------- variantes de URL de detalle (se prueban en orden) ---------- */
function detailUrlVariants(host, kind, id, ep) {
  const cleanId = String(id || "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 80);
  const v = [];
  const k = kind === "movie" ? "movie" : "drama";
  // el ID tal cual lo dio la web (con slug incluido)
  v.push(`https://${host}/es/detail/${k}/${cleanId}`);
  // página del episodio N (los dramas: /es/detail/drama/ID/3)
  const n = parseInt(ep, 10);
  if (n > 0) v.push(`https://${host}/es/detail/${k}/${cleanId}/${n}`);
  // variante con /1 (primer episodio, común para descubrir el total)
  if (n <= 0) v.push(`https://${host}/es/detail/${k}/${cleanId}/1`);
  return v;
}

/* ---------- sinónimos para el buscador interno de cada web ---------- */
function searchPaths(site) {
  const s = site.search || {};
  const paths = [];
  if (s.path) paths.push(s.path);                       // ej "/es/search?q={q}"
  paths.push("/es/search?q={q}");                       // patrón del motor común
  paths.push("/es/search/{q}");                         // variante path
  paths.push("/?s={q}");                                // variante WordPress clásica
  return [...new Set(paths)].map(p => p.replace("{q}", encodeURIComponent(s._q || "")));
}

/* ---------- fábrica: convierte una config en un sitio vivo ---------- */
function makeSite(cfg) {
  const site = Object.assign({}, cfg);

  /* ficha por ID en ESTE dominio. Devuelve {ok, detail, attempts} */
  site.detail = async function detail(kind, id, ep, opts) {
    opts = opts || {};
    const variants = detailUrlVariants(site.host, kind, id, ep);
    const attempts = [];
    let lastHtml = "", lastStatus = 0;
    for (const u of variants) {
      // sondeo: 1 intento por variante (rápido); si el WAF bloquea,
      // fetchSmart sube a navegador real en modo celular (v6.2)
      const r = await fetchSmart(u, opts.ms || 12000, Object.assign({ _tries: opts.tries != null ? opts.tries : 1 }, opts.extra));
      attempts.push({ url: u, status: r.status, ok: r.ok, bytes: (r.html || "").length });
      lastHtml = r.html; lastStatus = r.status;
      if (!r.ok || !r.html) continue;
      const d = parse.parseDetail(r.html, u);
      // guard: si la página es una redirección al home sin ficha, sigue
      if (!d.found) continue;
      // si pedimos episodio y la ficha lo tiene resuelto, pedimos SU página
      const epNum = parseInt(ep, 10);
      if (epNum > 0 && d.kind !== "movie" && d.episodes.length) {
        const target = d.episodes.find(e => e.n === epNum) || d.episodes[epNum - 1] || d.episodes[d.episodes.length - 1];
        if (target && target.url) {
          const r2 = await net.fetchText(target.url, opts.ms || 15000);
          if (r2.ok && r2.html) {
            const d2 = parse.parseDetail(r2.html, target.url);
            d2.embeds = d2.embeds.length ? d2.embeds : d.embeds;
            d2.episodes = d.episodes.length ? d.episodes : d2.episodes;
            d2.title = d2.title || d.title;
            d2.poster = d2.poster || d.poster;
            return { ok: true, detail: d2, attempts };
          }
        }
      }
      return { ok: true, detail: d, attempts };
    }
    return { ok: false, detail: null, attempts, error: `sin ficha en ${site.host} (último HTTP ${lastStatus})`, html: lastHtml.slice(0, 4000) };
  };

  /* búsqueda interna (probamos los patrones conocidos en orden) */
  site.search = async function search(q, opts) {
    opts = opts || {};
    const paths = searchPaths({ ...site.search, _q: q });
    for (const path of paths) {
      const u = `https://${site.host}${path}`;
      const r = await fetchSmart(u, opts.ms || 12000, { _tries: 1 });
      if (!r.ok || !r.html) continue;
      const res = parse.parseSearchResults(r.html, u);
      if (res.length) return res.map(x => ({ ...x, via: site.name, host: site.host }));
    }
    return [];
  };

  /* ANIME NUEVO (v6.2): últimos agregados, leídos por el navegador real
     en modo celular. opts.baseUrl permite apuntar a un servidor local (tests). */
  site.latest = async function latest(opts) {
    return browser.latest(site, opts || {});
  };

  /* reproductores de la página actual (película: embed directo en la ficha) */
  site.embeds = async function embeds(pageUrl, opts) {
    const r = await net.fetchText(pageUrl, (opts && opts.ms) || 15000);
    if (!r.ok) return { ok: false, embeds: [], error: r.error };
    const d = parse.parseDetail(r.html, pageUrl);
    return { ok: true, embeds: d.embeds, detail: d };
  };

  /* quirk por sitio (cada sites/*.js puede sobreescribirlo) */
  site.fixDetail = cfg.fixDetail || (d => d);

  return site;
}

module.exports = { makeSite, detailUrlVariants, searchPaths };
