/* ================================================================
   UltraPlugin · sites/playspelis.js — PlaySpelis
   ================================================================
   Variante video.* del motor: las fichas movie traen el embed directo en la ficha.

   Motor común: https://video.playspelis.com/es/detail/{drama|movie}/{playspelis}/{ep?}
   La ficha por ID se construye en engine.js; este archivo aporta las
   constantes y los quirks propios del dominio. Cualquier cambio que
   detectes en la web se corrige AQUÍ, no en el motor.
   ================================================================ */
"use strict";

const MIRRORS = ["video.playspelis.com"];

module.exports = {
  id: "playspelis",
  name: "PlaySpelis",
  host: "video.playspelis.com",
  base: "https://video.playspelis.com",
  cats: ["movie","drama"],
  mirrors: MIRRORS,
  // patrón de búsqueda interna (el motor prueba variantes si esta falla)
  search: { path: "/es/search?q={q}" },
  // el ID universal de este ecosistema: /es/detail/{drama|movie}/{playspelis}
  detailPattern: "/es/detail/{drama|movie}/{id}/{ep?}",
  note: "Variante video.* del motor: las fichas movie traen el embed directo en la ficha.",
  // gancho por si el dominio necesita retoques a la ficha parseada
  fixDetail(d) { return d; }
};
