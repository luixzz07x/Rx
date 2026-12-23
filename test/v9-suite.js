#!/usr/bin/env node
/**
 * test/v9-suite.js — PRUEBAS DE LA v9.1 (en vivo contra :8787):
 *
 *   1. La RAÍZ es la web (no el JSON de antes)
 *   2. Secciones listas: dramas/películas/series tienen contenido al empezar
 *   3. Paginación de secciones (API ?page=)
 *   4. +18 DESACTIVADO POR DEFECTO: nada existe sin activarlo (sección 403,
 *      verificación 403, búsqueda 403, web «desactivada», pestaña oculta)
 *   5. Activación desde «configuraciones» (POST /api/v1/adult/settings)
 *   6. Verificación de edad: menor rechazado, mayor aceptado, token funciona
 *   7. Con sesión: sección hentai 200, búsqueda incluye +18, hentai-search OK
 *   8. Logout cierra la sesión; desactivar cierra TODAS las sesiones
 *   9. Rate-limit de verificaciones
 * Al final deja el modo +18 ACTIVADO (estado listo para producción).
 */
const BASE = 'http://127.0.0.1:8787';
let pass = 0, failc = 0;
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; console.log(`  ✓ ${name}${extra ? '  — ' + extra : ''}`); }
  else { failc++; console.log(`  ✗ ${name}${extra ? '  — ' + extra : ''}`); }
};

async function req(method, path, { body, headers = {} } = {}) {
  const r = await fetch(BASE + path, {
    method,
    headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers },
    body: body !== undefined ? JSON.stringify(body) : undefined,
    redirect: 'manual',
  });
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch (_) { }
  return { status: r.status, headers: r.headers, text, json };
}

(async () => {
  console.log('\n== 1) LA RAÍZ ES LA WEB ==');
  const root = await req('GET', '/');
  ok('raíz / devuelve HTML (no JSON)', root.status === 200 && /<html/i.test(root.text) && /RXSERVER/i.test(root.text));
  const rootJson = await req('GET', '/?json=1');
  ok('/?json=1 mantiene el JSON para la app', rootJson.json && rootJson.json.service === 'rxpro-server');
  const health = await req('GET', '/api/v1/health');
  ok('health v9.3 con catálogo', health.json.version === '9.3.0' && health.json.catalogo > 1000, `catálogo=${health.json.catalogo}`);
  ok('health reporta adultos DESACTIVADOS por defecto', health.json.adultos && health.json.adultos.habilitado === false);

  console.log('\n== 2) SECCIONES LISTAS PARA EMPEZAR ==');
  for (const [slug, min] of [['dramas', 30], ['peliculas', 80], ['series', 40], ['anime', 500]]) {
    const r = await req('GET', `/api/v1/catalog/section/${slug}`);
    ok(`sección ${slug}: ${min}+ títulos al empezar`, r.status === 200 && r.json.items.length >= Math.min(min, 20) && r.json.total >= min, `total=${r.json && r.json.total}`);
  }
  const secs = await req('GET', '/api/v1/catalog/sections');
  ok('sections NO lista hentai con el modo desactivado', secs.json.adultos_habilitado === false && !secs.json.secciones.some((s) => s.adult));

  console.log('\n== 3) PAGINACIÓN ==');
  const p1 = await req('GET', '/api/v1/catalog/section/anime?page=1');
  const p2 = await req('GET', '/api/v1/catalog/section/anime?page=2');
  ok('página 2 trae otros títulos', p1.status === 200 && p2.status === 200 && p1.json.items[0].title !== p2.json.items[0].title);
  const webPage = await req('GET', '/web/anime?page=2');
  ok('web /web/anime?page=2 funciona con paginador', webPage.status === 200 && /class="pager"/.test(webPage.text));

  console.log('\n== 4) +18 DESACTIVADO POR DEFECTO (no existe nada) ==');
  const st = await req('GET', '/api/v1/adult/status');
  ok('/adult/status: habilitado=false + cómo activarlo', st.status === 200 && st.json.habilitado === false && /adult\/settings/.test(st.json.como_activar || ''));
  const gateOff = await req('GET', '/web/hentai');
  ok('web /web/hentai muestra «Sección desactivada»', gateOff.status === 200 && /DESACTIVADO/i.test(gateOff.text) && /Sección desactivada/i.test(gateOff.text));
  ok('la web NO muestra la pestaña Hentai desactivada', !/Hentai \(\+18\)/.test(gateOff.text));
  const sHentai = await req('GET', '/api/v1/catalog/section/hentai');
  ok('API sección hentai → 403 adultos_desactivado', sHentai.status === 403 && sHentai.json.error.code === 'adultos_desactivado');
  const verOff = await req('POST', '/api/v1/adult/verify', { body: { nacimiento: 1990, confirma: true } });
  ok('verificar edad con modo desactivado → 403 adultos_desactivado', verOff.status === 403 && verOff.json.error.code === 'adultos_desactivado');
  const epOff = await req('POST', '/api/v1/sources/search', { body: { title: 'x', kind: 'hentai' } });
  ok('search kind=hentai desactivado → 403 adultos_desactivado', epOff.status === 403 && epOff.json.error.code === 'adultos_desactivado');
  const searchNo = await req('GET', '/api/v1/catalog/search?q=hentai&limit=40');
  const leakNo = (searchNo.json.resultados || []).filter((x) => x.isAdult).length;
  ok('búsqueda general: 0 títulos +18 (doble seguro)', leakNo === 0);

  console.log('\n== 5) ACTIVACIÓN DESDE LAS CONFIGURACIONES ==');
  const badSet = await req('POST', '/api/v1/adult/settings', { body: { habilitar: 'si' } });
  ok('settings rechaza valores que no son boolean', badSet.status === 400 && badSet.json.error.code === 'falta_habilitar');
  const on = await req('POST', '/api/v1/adult/settings', { body: { habilitar: true } });
  ok('settings {habilitar:true} → activado', on.status === 200 && on.json.habilitado === true);
  const secsOn = await req('GET', '/api/v1/catalog/sections');
  ok('sections ahora SÍ lista hentai', secsOn.json.adultos_habilitado === true && secsOn.json.secciones.some((s) => s.adult));
  const webOn = await req('GET', '/web');
  ok('la web muestra la pestaña Hentai al activarse', /class="[^"]*adult-tab[^"]*">Hentai</.test(webOn.text));
  const gateOn = await req('GET', '/web/hentai');
  ok('web /web/hentai ahora muestra el GATE de edad', /Verificación de edad/.test(gateOn.text) && /Año de nacimiento/.test(gateOn.text));
  ok('el gate NO contiene ningún título hentai', !/class="card"/.test(gateOn.text));
  const sH2 = await req('GET', '/api/v1/catalog/section/hentai');
  ok('API sección hentai → 403 adult_session_requerida (activado, sin sesión)', sH2.status === 403 && sH2.json.error.code === 'adult_session_requerida');

  console.log('\n== 6) VERIFICACIÓN DE EDAD ==');
  const minor = await req('POST', '/api/v1/adult/verify', { body: { nacimiento: 2012, confirma: true } });
  ok('menor de 14 años RECHAZADO', minor.status === 403 && minor.json.error.code === 'menor_de_edad');
  const nochk = await req('POST', '/api/v1/adult/verify', { body: { nacimiento: 1990 } });
  ok('sin casilla de confirmación → rechazado', nochk.status === 403 && nochk.json.error.code === 'falta_confirmacion');
  const badyear = await req('POST', '/api/v1/adult/verify', { body: { nacimiento: 'xxxx', confirma: true } });
  ok('año inválido → rechazado', badyear.status === 403 && badyear.json.error.code === 'año_invalido');
  const major = await req('POST', '/api/v1/adult/verify', { body: { nacimiento: 1990, confirma: true } });
  ok('adulto (1990) verificado → token', major.status === 200 && /^adult_[0-9a-f]{48}$/.test(major.json.token));
  const token = major.json.token;
  const formMinor = await fetch(BASE + '/web/adult/verify', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'nacimiento=2011&confirma=1&next=/web/hentai', redirect: 'manual',
  });
  ok('formulario web menor → 403 con gate de nuevo', formMinor.status === 403 && /Verificación de edad/.test(await formMinor.text()));
  const formMajor = await fetch(BASE + '/web/adult/verify', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'nacimiento=1995&confirma=1&next=/web/hentai', redirect: 'manual',
  });
  const setCookie = formMajor.headers.get('set-cookie') || '';
  ok('formulario web mayor → 303 + cookie HttpOnly', formMajor.status === 303 && /rx18=adult_/.test(setCookie) && /HttpOnly/i.test(setCookie));
  const webCookie = (setCookie.match(/rx18=([^;]+)/) || [])[1];

  console.log('\n== 7) CON SESIÓN +18 TODO FUNCIONA ==');
  const withH = await req('GET', '/api/v1/catalog/section/hentai', { headers: { 'X-Adult-Token': token } });
  ok('sección hentai 200 con token (X-Adult-Token)', withH.status === 200 && withH.json.items.length > 0 && withH.json.total >= 60, `total=${withH.json.total}`);
  const withC = await req('GET', '/api/v1/catalog/section/hentai', { headers: { Cookie: `rx18=${webCookie}` } });
  ok('sección hentai 200 con cookie de la web', withC.status === 200 && withC.json.items.length > 0);
  const webHentai = await req('GET', '/web/hentai', { headers: { Cookie: `rx18=${webCookie}` } });
  ok('web /web/hentai con cookie muestra catálogo +18', /class="card"/.test(webHentai.text) && /MODO \+18 ACTIVO/.test(webHentai.text));
  const searchYes = await req('GET', '/api/v1/catalog/search?q=hentai&limit=40', { headers: { 'X-Adult-Token': token } });
  const leakYes = (searchYes.json.resultados || []).filter((x) => x.isAdult).length;
  ok('búsqueda CON sesión: sí salen títulos +18', leakYes > 0, `${leakYes} de ${searchYes.json.resultados.length}`);
  const fakeTok = await req('GET', '/api/v1/catalog/section/hentai', { headers: { 'X-Adult-Token': 'adult_' + 'a'.repeat(48) } });
  ok('token inventado NO pasa', fakeTok.status === 403);
  const epOk = await req('POST', '/api/v1/sources/search', { body: { title: 'Itadaki! Seieki', kind: 'hentai' }, headers: { 'X-Adult-Token': token } });
  ok('search kind=hentai CON token → 202 searchId', epOk.status === 202 && !!epOk.json.searchId);

  console.log('\n== 8) LOGOUT Y DESACTIVACIÓN ==');
  const out = await req('POST', '/api/v1/adult/logout', { headers: { 'X-Adult-Token': token } });
  ok('logout revoca la sesión', out.status === 200);
  const afterOut = await req('GET', '/api/v1/catalog/section/hentai', { headers: { 'X-Adult-Token': token } });
  ok('tras logout el token ya NO pasa', afterOut.status === 403);
  const off = await req('POST', '/api/v1/adult/settings', { body: { habilitar: false } });
  ok('settings {habilitar:false} → desactivado', off.status === 200 && off.json.habilitado === false);
  const verOff2 = await req('POST', '/api/v1/adult/verify', { body: { nacimiento: 1990, confirma: true } });
  ok('con el modo apagado, verificación vuelve a 403 adultos_desactivado', verOff2.status === 403 && verOff2.json.error.code === 'adultos_desactivado');
  // re-activar para el rate-limit test y dejar el servidor ACTIVADO al final
  await req('POST', '/api/v1/adult/settings', { body: { habilitar: true } });

  console.log('\n== 9) RATE-LIMIT DE VERIFICACIONES ==');
  let lastCode = '';
  for (let i = 0; i < 12; i++) {
    const r = await req('POST', '/api/v1/adult/verify', { body: { nacimiento: 2001, confirma: true } });
    lastCode = r.json && r.json.error ? r.json.error.code : 'ok';
    if (lastCode === 'demasiados_intentos') break;
  }
  ok('rate-limit: demasiados intentos tras varios', lastCode === 'demasiados_intentos');

  console.log(`\n== v9.1 SUITE: ${pass} OK, ${failc} FALLO(S) ==`);
  process.exit(failc ? 1 : 0);
})().catch((e) => { console.error('ERROR:', e); process.exit(1); });
