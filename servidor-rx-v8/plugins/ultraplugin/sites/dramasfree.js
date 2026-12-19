/* ================================================================
   UltraPlugin · sites/dramasfree.js — DramasFree
   ================================================================
   Especialista en dramas asiáticos (Tougen Anki Arc); episodios largos por arco.

   Motor común: https://www3.dramasfree.com/es/detail/{drama|movie}/{dramasfree}/{ep?}
   La ficha por ID se construye en engine.js; este archivo aporta las
   constantes y los quirks propios del dominio. Cualquier cambio que
   detectes en la web se corrige AQUÍ, no en el motor.
   ================================================================ */
"use strict";

const MIRRORS = ["www3.dramasfree.com","www2.dramasfree.com","dramasfree.com"];

module.exports = {
  id: "dramasfree",
  name: "DramasFree",
  host: "www3.dramasfree.com",
  base: "https://www3.dramasfree.com",
  cats: ["drama","movie"],
  mirrors: MIRRORS,
  // patrón de búsqueda interna (el motor prueba variantes si esta falla)
  search: { path: "/es/search?q={q}" },
  // el ID universal de este ecosistema: /es/detail/{drama|movie}/{dramasfree}
  detailPattern: "/es/detail/{drama|movie}/{id}/{ep?}",
  note: "Especialista en dramas asiáticos (Tougen Anki Arc); episodios largos por arco.",
  // gancho por si el dominio necesita retoques a la ficha parseada
  fixDetail(d) { return d; }
};
