/* ================================================================
   UltraPlugin · sites/pelicula.js — 123Pelicula
   ================================================================
   Prefijo ver.*: dominio de reproducción del motor 123.

   Motor común: https://ver.123pelicula.com/es/detail/{drama|movie}/{123pelicula}/{ep?}
   La ficha por ID se construye en engine.js; este archivo aporta las
   constantes y los quirks propios del dominio. Cualquier cambio que
   detectes en la web se corrige AQUÍ, no en el motor.
   ================================================================ */
"use strict";

const MIRRORS = ["ver.123pelicula.com","123pelicula.com"];

module.exports = {
  id: "123pelicula",
  name: "123Pelicula",
  host: "ver.123pelicula.com",
  base: "https://ver.123pelicula.com",
  cats: ["drama","movie"],
  mirrors: MIRRORS,
  // patrón de búsqueda interna (el motor prueba variantes si esta falla)
  search: { path: "/es/search?q={q}" },
  // el ID universal de este ecosistema: /es/detail/{drama|movie}/{123pelicula}
  detailPattern: "/es/detail/{drama|movie}/{id}/{ep?}",
  note: "Prefijo ver.*: dominio de reproducción del motor 123.",
  // gancho por si el dominio necesita retoques a la ficha parseada
  fixDetail(d) { return d; }
};
