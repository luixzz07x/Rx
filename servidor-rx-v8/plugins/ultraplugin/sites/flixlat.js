/* ================================================================
   UltraPlugin · sites/flixlat.js — FlixLat
   ================================================================
   Catálogo latino de cine; títulos en español neutral y mexicano.

   Motor común: https://flixlat.com/es/detail/{drama|movie}/{flixlat}/{ep?}
   La ficha por ID se construye en engine.js; este archivo aporta las
   constantes y los quirks propios del dominio. Cualquier cambio que
   detectes en la web se corrige AQUÍ, no en el motor.
   ================================================================ */
"use strict";

const MIRRORS = ["flixlat.com"];

module.exports = {
  id: "flixlat",
  name: "FlixLat",
  host: "flixlat.com",
  base: "https://flixlat.com",
  cats: ["movie","drama"],
  mirrors: MIRRORS,
  // patrón de búsqueda interna (el motor prueba variantes si esta falla)
  search: { path: "/es/search?q={q}" },
  // el ID universal de este ecosistema: /es/detail/{drama|movie}/{flixlat}
  detailPattern: "/es/detail/{drama|movie}/{id}/{ep?}",
  note: "Catálogo latino de cine; títulos en español neutral y mexicano.",
  // gancho por si el dominio necesita retoques a la ficha parseada
  fixDetail(d) { return d; }
};
