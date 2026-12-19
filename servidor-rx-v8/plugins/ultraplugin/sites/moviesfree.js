/* ================================================================
   UltraPlugin · sites/moviesfree.js — 321MoviesFree
   ================================================================
   Prefijo ww20: numeración alta de espejos; se listan los espejos conocidos como fallback.

   Motor común: https://ww20.321moviesfree.com/es/detail/{drama|movie}/{321moviesfree}/{ep?}
   La ficha por ID se construye en engine.js; este archivo aporta las
   constantes y los quirks propios del dominio. Cualquier cambio que
   detectes en la web se corrige AQUÍ, no en el motor.
   ================================================================ */
"use strict";

const MIRRORS = ["ww20.321moviesfree.com","ww19.321moviesfree.com","ww1.321moviesfree.com","321moviesfree.com"];

module.exports = {
  id: "321moviesfree",
  name: "321MoviesFree",
  host: "ww20.321moviesfree.com",
  base: "https://ww20.321moviesfree.com",
  cats: ["movie","drama"],
  mirrors: MIRRORS,
  // patrón de búsqueda interna (el motor prueba variantes si esta falla)
  search: { path: "/es/search?q={q}" },
  // el ID universal de este ecosistema: /es/detail/{drama|movie}/{321moviesfree}
  detailPattern: "/es/detail/{drama|movie}/{id}/{ep?}",
  note: "Prefijo ww20: numeración alta de espejos; se listan los espejos conocidos como fallback.",
  // gancho por si el dominio necesita retoques a la ficha parseada
  fixDetail(d) { return d; }
};
