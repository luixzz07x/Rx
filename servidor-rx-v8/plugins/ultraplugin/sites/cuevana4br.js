/* ================================================================
   UltraPlugin · sites/cuevana4br.js — Cuevana4BR
   ================================================================
   Rama latina/brasilera de Cuevana: fuertes en anime doblado (Apothecary Diaries).

   Motor común: https://es.cuevana4br.com/es/detail/{drama|movie}/{cuevana4br}/{ep?}
   La ficha por ID se construye en engine.js; este archivo aporta las
   constantes y los quirks propios del dominio. Cualquier cambio que
   detectes en la web se corrige AQUÍ, no en el motor.
   ================================================================ */
"use strict";

const MIRRORS = ["es.cuevana4br.com"];

module.exports = {
  id: "cuevana4br",
  name: "Cuevana4BR",
  host: "es.cuevana4br.com",
  base: "https://es.cuevana4br.com",
  cats: ["drama","movie","anime"],
  mirrors: MIRRORS,
  // patrón de búsqueda interna (el motor prueba variantes si esta falla)
  search: { path: "/es/search?q={q}" },
  // el ID universal de este ecosistema: /es/detail/{drama|movie}/{cuevana4br}
  detailPattern: "/es/detail/{drama|movie}/{id}/{ep?}",
  note: "Rama latina/brasilera de Cuevana: fuertes en anime doblado (Apothecary Diaries).",
  // gancho por si el dominio necesita retoques a la ficha parseada
  fixDetail(d) { return d; }
};
