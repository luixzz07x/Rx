/* ================================================================
   UltraPlugin · sites/peliculaplay.js — PeliculaPlay
   ================================================================
   Dramas y anime (ejemplo: Black Clover Season 1) más cine.

   Motor común: https://peliculaplay.com/es/detail/{drama|movie}/{peliculaplay}/{ep?}
   La ficha por ID se construye en engine.js; este archivo aporta las
   constantes y los quirks propios del dominio. Cualquier cambio que
   detectes en la web se corrige AQUÍ, no en el motor.
   ================================================================ */
"use strict";

const MIRRORS = ["peliculaplay.com"];

module.exports = {
  id: "peliculaplay",
  name: "PeliculaPlay",
  host: "peliculaplay.com",
  base: "https://peliculaplay.com",
  cats: ["drama","movie"],
  mirrors: MIRRORS,
  // patrón de búsqueda interna (el motor prueba variantes si esta falla)
  search: { path: "/es/search?q={q}" },
  // el ID universal de este ecosistema: /es/detail/{drama|movie}/{peliculaplay}
  detailPattern: "/es/detail/{drama|movie}/{id}/{ep?}",
  note: "Dramas y anime (ejemplo: Black Clover Season 1) más cine.",
  // gancho por si el dominio necesita retoques a la ficha parseada
  fixDetail(d) { return d; }
};
