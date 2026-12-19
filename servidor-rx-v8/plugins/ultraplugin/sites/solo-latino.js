/* ================================================================
   UltraPlugin · sites/solo-latino.js — SoloLatino
   ================================================================
   Web bandera del ecosistema: dramas y anime sub/latino. La /1 final del ejemplo del usuario indica página de episodio 1.

   Motor común: https://latino.solo-latino.com/es/detail/{drama|movie}/{sololatino}/{ep?}
   La ficha por ID se construye en engine.js; este archivo aporta las
   constantes y los quirks propios del dominio. Cualquier cambio que
   detectes en la web se corrige AQUÍ, no en el motor.
   ================================================================ */
"use strict";

const MIRRORS = ["latino.solo-latino.com"];

module.exports = {
  id: "sololatino",
  name: "SoloLatino",
  host: "latino.solo-latino.com",
  base: "https://latino.solo-latino.com",
  cats: ["drama","movie","anime"],
  mirrors: MIRRORS,
  // patrón de búsqueda interna (el motor prueba variantes si esta falla)
  search: { path: "/es/search?q={q}" },
  // el ID universal de este ecosistema: /es/detail/{drama|movie}/{sololatino}
  detailPattern: "/es/detail/{drama|movie}/{id}/{ep?}",
  note: "Web bandera del ecosistema: dramas y anime sub/latino. La /1 final del ejemplo del usuario indica página de episodio 1.",
  // gancho por si el dominio necesita retoques a la ficha parseada
  fixDetail(d) { return d; }
};
