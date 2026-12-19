/* ================================================================
   UltraPlugin · sites/flmsfree.js — 123FlmsFree
   ================================================================
   Prefijo ww1/ww2…: el dominio rota por bloqueos; el plugin intenta también ww2 y ww3 si ww1 falla.

   Motor común: https://ww1.123flmsfree.com/es/detail/{drama|movie}/{123flmsfree}/{ep?}
   La ficha por ID se construye en engine.js; este archivo aporta las
   constantes y los quirks propios del dominio. Cualquier cambio que
   detectes en la web se corrige AQUÍ, no en el motor.
   ================================================================ */
"use strict";

const MIRRORS = ["ww1.123flmsfree.com","ww2.123flmsfree.com","123flmsfree.com"];

module.exports = {
  id: "123flmsfree",
  name: "123FlmsFree",
  host: "ww1.123flmsfree.com",
  base: "https://ww1.123flmsfree.com",
  cats: ["movie","drama"],
  mirrors: MIRRORS,
  // patrón de búsqueda interna (el motor prueba variantes si esta falla)
  search: { path: "/es/search?q={q}" },
  // el ID universal de este ecosistema: /es/detail/{drama|movie}/{123flmsfree}
  detailPattern: "/es/detail/{drama|movie}/{id}/{ep?}",
  note: "Prefijo ww1/ww2…: el dominio rota por bloqueos; el plugin intenta también ww2 y ww3 si ww1 falla.",
  // gancho por si el dominio necesita retoques a la ficha parseada
  fixDetail(d) { return d; }
};
