/**
 * lib/webui.js — LA PÁGINA DEL SERVIDOR (v9).
 *
 * «El servidor tiene que tener su propia página web organizada como una
 * página de anime/películas/series/dramas»: aquí está. Es UNA sola página
 * autocontenida (CSS+JS inline, sin build) que el servidor sirve en /web
 * y (v9) TAMBIÉN en la raíz / — al abrir el servidor desde la red aparece
 * la página, no un JSON.
 *
 *   Inicio | Búsqueda | Todo lo que existe | Anime | Películas | Series |
 *   Dramas | Shonen | Hentai (+18) | Romance | Acción | Comedia | …
 *
 * Y lo más importante: todo lo que ves viene del CATÁLOGO LOCAL (SQLite del
 * teléfono). La página se puebla sola con lo que el crawler va indexando —
 * mañana tiene más contenido que hoy, sin tocar el código.
 *
 * v9 — SESIÓN +18: la sección Hentai NO existe sin verificación de edad.
 * Sin cookie de sesión adulta no se envía NI UN byte del contenido: ni
 * títulos, ni pósters, ni sinopsis (la única página es el gate con el
 * formulario de año de nacimiento). Con sesión válida se ve la sección y
 * una insignia «modo +18» con botón para salir.
 */
const lc = require('./localcatalog');
const adult = require('./adult');   // v9.1: el modo +18 viene desactivado por defecto

const escapeHtml = (s) => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const PER_PAGE = 60;

// ---------------- datos que la página necesita (todo local, 0 red) ----------------

function homeData() {
  return {
    tendencias: lc.trending(12),
    anime: lc.listBySection({ kind: 'anime', adult: false, limit: 12 }),
    peliculas: lc.listBySection({ kind: 'movie', adult: false, limit: 12 }),
    series: lc.listBySection({ kind: 'series', adult: false, limit: 12 }),
    dramas: lc.listBySection({ kind: 'drama', adult: false, limit: 12 }),
    shonen: lc.listBySection({ tag: 'Shounen', adult: false, limit: 12 }),
    stats: lc.stats(),
  };
}

function sectionData(slug, { page = 1 } = {}) {
  const sec = lc.sections().find((x) => x.slug === slug);
  if (!sec) return null;
  const adult = sec.adult === true;
  const limit = PER_PAGE;
  const offset = (page - 1) * limit;
  const items = lc.listBySection({
    kind: sec.kind || null, genre: sec.genre || null, tag: sec.tag || null,
    adult, limit, offset,
  });
  const total = lc.countBySection({ kind: sec.kind || null, genre: sec.genre || null, tag: sec.tag || null, adult });
  return { seccion: sec, items, total, page, paginas: Math.max(1, Math.ceil(total / limit)) };
}

function detailData(anilistId) {
  const e = lc.entryByAnilist(anilistId);
  if (!e) return null;
  return {
    entrada: e,
    fichas: lc.fichasOf(e.id),
    episodios: require('./db').rawDb
      .prepare('SELECT season, episode, page_url, resolved, resolved_at, embeds FROM local_episodes WHERE catalog_id=? ORDER BY season, episode LIMIT 200').all(e.id)
      .map((r) => ({ season: r.season, episode: r.episode, page_url: r.page_url, resolved: !!r.resolved, resolved_at: r.resolved_at, embeds: JSON.parse(r.embeds || '[]') })),
  };
}

// ---------------- render: una sola página, JS puebla ----------------

const CSS = `
:root{--bg:#0b0f17;--card:#141b28;--line:#1f2a3c;--txt:#e8edf7;--mut:#8b98ad;--acc:#e50914;--acc2:#2f7bff}
*{box-sizing:border-box;margin:0;padding:0}
body{background:var(--bg);color:var(--txt);font:15px/1.5 system-ui,-apple-system,'Segoe UI',Roboto,sans-serif}
a{color:inherit;text-decoration:none}
header{position:sticky;top:0;z-index:50;background:rgba(11,15,23,.94);backdrop-filter:blur(8px);border-bottom:1px solid var(--line)}
.hwrap{max-width:1200px;margin:0 auto;padding:10px 16px;display:flex;align-items:center;gap:14px;flex-wrap:wrap}
.brand{font-weight:800;font-size:19px;color:var(--acc);letter-spacing:.4px;white-space:nowrap}
.brand small{color:var(--mut);font-weight:600}
nav.tabs{display:flex;gap:2px;flex-wrap:wrap;margin-left:auto}
nav.tabs a{padding:7px 11px;border-radius:8px;color:var(--mut);font-weight:600;font-size:13.5px;white-space:nowrap}
nav.tabs a:hover{background:var(--card);color:var(--txt)}
nav.tabs a.on{background:var(--acc);color:#fff}
nav.tabs a.adult-tab{color:#ff7b7b}
nav.tabs a.adult-tab.on{background:#a41102;color:#fff}
.searchbox{flex:1 1 220px;min-width:180px;display:flex;gap:8px}
.searchbox input{flex:1;background:var(--card);border:1px solid var(--line);color:var(--txt);border-radius:10px;padding:9px 13px;font-size:14.5px;outline:none}
.searchbox input:focus{border-color:var(--acc2)}
.searchbox button{background:var(--acc);color:#fff;border:0;border-radius:10px;padding:9px 16px;font-weight:700;cursor:pointer}
main{max-width:1200px;margin:0 auto;padding:22px 16px 60px}
h1{font-size:clamp(20px,4vw,30px);margin-bottom:6px}
.sub{color:var(--mut);margin-bottom:18px;font-size:14px}
.row{display:flex;gap:18px;overflow-x:auto;padding:4px 2px 14px;scrollbar-width:thin}
.card{flex:0 0 150px;width:150px;background:var(--card);border:1px solid var(--line);border-radius:12px;overflow:hidden;transition:transform .16s,border-color .16s}
.card:hover{transform:translateY(-4px);border-color:var(--acc)}
.poster{position:relative;aspect-ratio:2/3;background:linear-gradient(160deg,#1c2740,#101624);display:block}
.poster img{width:100%;height:100%;object-fit:cover;display:block}
.card .meta{padding:9px 10px 11px}
.card .t{font-weight:700;font-size:13.5px;line-height:1.32;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;min-height:36px}
.card .y{color:var(--mut);font-size:12px;margin-top:3px}
.badge{position:absolute;top:8px;left:8px;background:var(--acc);color:#fff;font-size:10.5px;font-weight:800;padding:3px 7px;border-radius:6px;letter-spacing:.5px}
.badge.adult{background:#a41102;top:auto;bottom:8px}
.badge.pts{background:rgba(0,0,0,.65);color:#ffd54a;font-weight:700}
h2{font-size:19px;margin:26px 0 4px;display:flex;align-items:center;gap:8px}
h2 .n{color:var(--mut);font-size:13px;font-weight:600}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:14px}
.empty{color:var(--mut);padding:40px 0;text-align:center;font-size:15px}
.det{max-width:760px;margin:0 auto}
.det .top{display:flex;gap:18px;flex-wrap:wrap}
.det .poster{flex:0 0 200px;border-radius:14px;overflow:hidden;aspect-ratio:2/3}
.det .info{flex:1;min-width:260px}
.chips{display:flex;flex-wrap:wrap;gap:7px;margin:10px 0}
.chip{background:var(--card);border:1px solid var(--line);color:var(--mut);font-size:12px;font-weight:600;padding:4px 10px;border-radius:99px}
.syn{color:#c6cfdd;font-size:14.5px;margin:12px 0}
.list{border:1px solid var(--line);border-radius:12px;overflow:hidden;margin-top:10px}
.list .li{display:flex;align-items:center;gap:10px;padding:11px 14px;border-bottom:1px solid var(--line);background:var(--card);font-size:14px}
.list .li:last-child{border-bottom:0}
.list .li .host{color:var(--acc2);font-weight:700;font-size:12.5px}
.list .li .st{margin-left:auto;font-size:12px;color:var(--mut)}
.play{display:inline-flex;align-items:center;gap:7px;background:var(--acc);color:#fff;font-weight:800;padding:10px 18px;border-radius:10px;margin-top:14px}
.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:10px;margin:8px 0 26px}
.stats .s{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:12px 14px}
.stats .s b{display:block;font-size:22px}
.stats .s span{color:var(--mut);font-size:12px}
.pager{display:flex;gap:10px;align-items:center;justify-content:center;margin:26px 0 4px;flex-wrap:wrap}
.pager a,.pager span{background:var(--card);border:1px solid var(--line);border-radius:9px;padding:8px 14px;font-weight:700;font-size:14px;color:var(--txt)}
.pager .cur{background:var(--acc);border-color:var(--acc);color:#fff}
.pager .off{opacity:.35}
footer{border-top:1px solid var(--line);margin-top:40px;padding:18px 16px;color:var(--mut);font-size:13px;text-align:center}
/* v9: gate +18 */
.gate{max-width:520px;margin:40px auto;background:var(--card);border:1px solid #3a2328;border-radius:16px;padding:28px 26px}
.gate h1{font-size:24px;display:flex;gap:10px;align-items:center}
.gate .warn{display:inline-block;background:#a41102;color:#fff;font-weight:800;font-size:12px;padding:4px 10px;border-radius:8px;letter-spacing:1px;margin-bottom:12px}
.gate p{color:#c6cfdd;font-size:14.5px;margin:10px 0}
.gate label{display:block;color:var(--mut);font-size:13px;font-weight:600;margin:18px 0 6px}
.gate input[type=number]{width:100%;background:var(--bg);border:1px solid var(--line);color:var(--txt);border-radius:10px;padding:12px 14px;font-size:18px;outline:none;text-align:center}
.gate input[type=number]:focus{border-color:var(--acc)}
.gate .chk{display:flex;gap:10px;align-items:flex-start;margin:16px 0;color:#c6cfdd;font-size:13.5px}
.gate .chk input{width:18px;height:18px;margin-top:2px;accent-color:#e50914}
.gate button{width:100%;background:var(--acc);color:#fff;border:0;border-radius:10px;padding:13px;font-size:16px;font-weight:800;cursor:pointer;margin-top:8px}
.gate button:hover{background:#c40812}
.gate .err{background:rgba(164,17,2,.15);border:1px solid #a41102;color:#ffb3ab;border-radius:10px;padding:10px 14px;font-size:13.5px;margin-top:12px}
.gate .legal{color:var(--mut);font-size:11.5px;margin-top:14px}
.adultbar{display:flex;gap:10px;align-items:center;flex-wrap:wrap;background:rgba(164,17,2,.12);border:1px solid #a41102;border-radius:12px;padding:10px 16px;margin:0 0 18px;font-size:13.5px}
.adultbar b{color:#ff8d84}
.adultbar a{margin-left:auto;background:#a41102;color:#fff;font-weight:700;border-radius:8px;padding:7px 13px;font-size:12.5px}
@media(max-width:640px){.card{flex-basis:132px;width:132px}.det .poster{flex-basis:150px}}
/* v9: reproductor web + botón al azar */
.playerbox{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:14px 16px;margin:16px 0}
.randbtn{font-size:20px;text-decoration:none;background:var(--card);border:1px solid var(--line);border-radius:10px;padding:6px 10px;line-height:1}
.randbtn:hover{border-color:var(--acc)}
`;

const FAVICON = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='7' fill='%23e50914'/%3E%3Cpath d='M9 22V10h7.2c2.9 0 4.8 1.6 4.8 4.1 0 1.8-1 3.1-2.6 3.6L22 22h-3.4l-2.9-3.8H12V22H9zm3-6.2h4c1.4 0 2.2-.7 2.2-1.7s-.8-1.7-2.2-1.7h-4v3.4z' fill='%23fff'/%3E%3C/svg%3E";

// ---------------- v9: reproductor web (busca el capítulo y lo reproduce) ----------------

/** JS del reproductor: POST /sources/search → poll de eventos → <video>.
 *  HLS vía hls.js (CDN) con fallback nativo (Safari/WebView). Si el CDN del
 *  vídeo no permite CORS, avisa y muestra el enlace para abrirlo directo. */
const PLAYER_JS = `
function rxSearchCap(){
  const box=document.getElementById('rx-status'), area=document.getElementById('rx-player'), vid=document.getElementById('rx-video');
  const meta=document.getElementById('rx-title');
  const ep=parseInt(document.getElementById('rx-ep').value||'1',10)||1;
  box.textContent='Buscando capítulo '+ep+'… (semillas latinas + web abierta; hasta ~90 s)';
  fetch('/api/v1/sources/search',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({title:meta.dataset.title,kind:meta.dataset.kind,season:1,episode:ep,idioma:'latino'})})
   .then(r=>r.json()).then(j=>{
     if(!j.searchId){box.textContent='No se pudo iniciar la búsqueda: '+(j.error?j.error.message:'?');return;}
     let tries=0;
     const poll=()=>{
       fetch('/api/v1/sources/search/'+j.searchId+'/events?after=0').then(r=>r.json()).then(ev=>{
         const cov=(ev.events||[]).filter(e=>e.type==='coverage');
         if(cov.length)box.textContent='Buscando… '+cov.filter(c=>c.ok).length+' fuentes respondieron · '+(ev.events||[]).length+' pasos';
         tries++;
         if(!ev.done&&tries<80){setTimeout(poll,2000);return;}
         const srcs=((ev.events||[]).find(e=>e.type==='sources')||{sources:[]}).sources;
         const disp=srcs.filter(s=>s.estado==='disponible');
         if(!disp.length){box.textContent='Sin vídeo validado desde la IP de este servidor. Enlaces solo_web (ábrela la app): '+srcs.filter(s=>s.estado==='solo_web').length;return;}
         const best=disp.find(s=>s.recomendado)||disp[0];
         box.textContent='Encontrado: '+best.host+' · '+(best.idioma||'?')+(best.aviso_idioma?' · '+best.aviso_idioma:'')+' — reproduciendo…';
         area.style.display='block';
         window.rxHeaders=best.headers||{};
         const u=best.url;
         if(/\\.mp4(\?|$)/i.test(u)||vid.canPlayType('application/vnd.apple.mpegurl')){vid.src=u;vid.play().catch(()=>{});}
         else{
           if(!window.Hls){var s=document.createElement('script');s.src='https://cdn.jsdelivr.net/npm/hls.js@1/dist/hls.min.js';s.onload=()=>rxPlay(vid,u);s.onerror=()=>{box.textContent='El CDN bloquea el navegador (CORS). Abre directo: '+u;};document.head.appendChild(s);}
           else rxPlay(vid,u);
         }
       }).catch(()=>{if(tries<80){tries++;setTimeout(poll,2000);}});
     };
     poll();
   }).catch(e=>box.textContent='Error de red: '+e);
}
function rxPlay(vid,u){
  if(window.Hls&&Hls.isSupported()){
    const h=new Hls({xhrSetup:x=>{if(window.rxHeaders)for(const k in window.rxHeaders){try{x.setRequestHeader(k,window.rxHeaders[k]);}catch(_){}}}});
    h.loadSource(u);h.attachMedia(vid);
    h.on(Hls.Events.ERROR,(_,d)=>{if(d.fatal){document.getElementById('rx-status').textContent='El CDN bloquea la reproducción en navegador (CORS/referer). Ábrelo directo: '+u;}});
  } else {vid.src=u;}
  vid.play().catch(()=>{});
}`;

/** bloque reproductor en la ficha: busca el capítulo y lo reproduce aquí */
const PLAYER_HTML = `
<div class="playerbox">
  <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
    <b style="white-space:nowrap">Ver ahora:</b>
    <label style="color:var(--mut);font-size:13px">cap</label>
    <input type="number" id="rx-ep" min="1" value="1" style="width:64px;background:var(--bg);border:1px solid var(--line);color:var(--txt);border-radius:8px;padding:8px 10px;font-size:15px">
    <button onclick="rxSearchCap()" style="background:var(--acc);color:#fff;border:0;border-radius:8px;padding:9px 18px;font-weight:800;cursor:pointer">▶ Buscar capítulo</button>
    <span id="rx-status" style="color:var(--mut);font-size:13px;flex:1;min-width:220px">el servidor resuelve el capítulo y lo reproduce aquí (mismo motor que la app)</span>
  </div>
  <div id="rx-player" style="display:none;margin-top:12px">
    <video id="rx-video" controls playsinline style="width:100%;max-height:62vh;background:#000;border-radius:12px"></video>
  </div>
</div>`;

function renderShell({ titulo = 'RxServer', activo = null, contenidoHTML = '', adultOk = false, extraHead = '' }) {
  // v9.1: la pestaña +18 SOLO existe si el modo está activado (viene desactivado)
  const tabs = lc.sections()
    .filter((s) => !s.adult || adult.habilitado())
    .map((s) =>
    `<a href="/web/${s.slug === 'inicio' ? '' : s.slug}" class="${activo === s.slug ? 'on ' : ''}${s.adult ? 'adult-tab' : ''}">${escapeHtml(s.nombre)}</a>`).join('');
  return `<!doctype html>
<html lang="es"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(titulo)} · RxServer</title>
<link rel="icon" href="${FAVICON}">
<style>${CSS}</style>
<script>${PLAYER_JS}</script>
${extraHead}
</head><body>
<header><div class="hwrap">
<a class="brand" href="/">RXSERVER<small> · catálogo local</small></a>
<a class="randbtn" href="/web/al-azar" title="Un título al azar del catálogo">🎲</a>
<form class="searchbox" action="/web/busqueda" method="get">
<input name="q" placeholder="Buscar anime, película, serie, drama…" required>
<button>Buscar</button>
</form>
<nav class="tabs">${tabs}</nav>
</div></header>
<main>${contenidoHTML}
<footer>RxServer v9 — catálogo local de tu Android. Crece solo · sin duplicados · en latino · +18 verificado · sin anuncios.</footer>
</main>
</body></html>`;
}

function cardHTML(e, { mostrarAdult = false } = {}) {
  const href = e.anilistId ? `/web/titulo/${e.anilistId}` : '#';
  const poster = e.poster ? `<img src="${escapeHtml(e.poster)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : '';
  return `<a class="card" href="${href}">
  <div class="poster">${poster}
    ${e.score ? `<span class="badge pts">${(e.score / 10).toFixed(1)}</span>` : ''}
    ${e.isAdult ? '<span class="badge adult">+18</span>' : ''}
  </div>
  <div class="meta"><div class="t">${escapeHtml(e.title)}</div><div class="y">${e.year || ''} ${e.kind || ''} ${e.fichas ? '· ' + e.fichas + ' fuentes' : ''}</div></div>
</a>`;
}

function rowHTML(titulo, items, id) {
  if (!items || !items.length) return '';
  return `<h2 id="${id}">${escapeHtml(titulo)} <span class="n">${items.length}</span></h2>
<div class="row">${items.map((e) => cardHTML(e)).join('')}</div>`;
}

// ---------------- v9: GATE DE EDAD (+18) ----------------

/**
 * La ÚNICA página que existe sin sesión +18 para la sección hentai:
 * formulario con año de nacimiento + confirmación. Sin él no viaja ni un
 * título adulto al navegador.
 */
function viewAdultGate(motivo = null, next = '/web/hentai') {
  const y = new Date().getFullYear() - 18;
  const html = `
<div class="gate">
  <span class="warn">CONTENIDO +18</span>
  <h1>🔒 Verificación de edad</h1>
  <p>Esta sección contiene <b>hentai</b> (anime para adultos). Para entrar debes
  ser mayor de edad. Se te pedirá tu <b>año de nacimiento</b> y una confirmación
  expresa; la sesión dura <b>24 horas</b> y luego se cierra sola.</p>
  ${motivo ? `<div class="err">${escapeHtml(motivo)}</div>` : ''}
  <form method="post" action="/web/adult/verify">
    <input type="hidden" name="next" value="${escapeHtml(next)}">
    <label for="nacimiento">Año de nacimiento (4 dígitos)</label>
    <input type="number" id="nacimiento" name="nacimiento" min="1900" max="${new Date().getFullYear()}" placeholder="p. ej. 1995" inputmode="numeric" required>
    <label class="chk" style="margin-top:16px"><input type="checkbox" name="confirma" value="1" required>
      <span>Declaro que tengo 18 años o más, que ver contenido adulto es legal en mi país y que lo hago por voluntad propia.</span></label>
    <button type="submit">Tengo 18 años o más — Entrar</button>
  </form>
  <p class="legal">Máximo 10 verificaciones por hora desde la misma IP. Cada intento queda registrado.
  Si eres menor de edad, cierra esta página: no podrás entrar. También puedes desactivar toda la sección con RXPRO_ADULT_ENABLED=false.</p>
</div>`;
  return renderShell({ titulo: 'Verificación +18', activo: 'hentai', contenidoHTML: html });
}

/** barra «modo +18 activo» que corona la sección hentai con sesión válida */
function adultBar() {
  return `<div class="adultbar"><b>MODO +18 ACTIVO</b> · sesión verificada · expira en 24 h
<a href="/web/adult/logout">Salir del modo +18</a></div>`;
}

/** v9.1: el modo +18 está DESACTIVADO por defecto — esta vista reemplaza
 *  toda la sección +18 hasta que el usuario lo active en configuraciones */
function viewAdultDisabled() {
  const html = `
<div class="gate">
  <span class="warn">MODO +18 DESACTIVADO</span>
  <h1>🔒 Sección desactivada</h1>
  <p>El modo +18 viene <b>desactivado de fábrica</b> en este servidor. Incluye
  vídeos de hentai y vídeos adultos en general (no solo anime), y para
  proteger a los menores solo se activa a propósito:</p>
  <p>· Desde la <b>app</b>: Configuración → activar modo +18 (la app pide su clave)<br>
  · O arrancando el servidor con <code>RXPRO_ADULT_ENABLED=true</code></p>
  <p class="legal">Al activarlo, los vídeos +18 siguen exigiendo verificación de edad
  (año de nacimiento + confirmación, sesión de 24 h, rate-limit, auditoría).
  Al desactivarlo se cierran todas las sesiones +18 abiertas.</p>
</div>`;
  return renderShell({ titulo: 'Modo +18 desactivado', activo: 'hentai', contenidoHTML: html });
}

// ---------------- vistas ----------------

function viewHome() {
  const d = homeData();
  const html = `
<h1>Inicio</h1>
<div class="sub">Todo viene del catálogo local de tu Android — ${d.stats.titulos} títulos indexados y creciendo.</div>
<div class="stats">
  <div class="s"><b>${d.stats.titulos}</b><span>títulos</span></div>
  <div class="s"><b>${d.stats.fichas}</b><span>fichas en sitios</span></div>
  <div class="s"><b>${d.stats.episodios}</b><span>capítulos mapeados</span></div>
  <div class="s"><b>${d.stats.resueltos}</b><span>con vídeo confirmado</span></div>
</div>
${rowHTML('Tendencias', d.tendencias, 'tend')}
${rowHTML('Anime', d.anime, 'anime')}
${rowHTML('Shonen', d.shonen, 'shonen')}
${rowHTML('Películas', d.peliculas, 'pelis')}
${rowHTML('Series', d.series, 'series')}
${rowHTML('Dramas', d.dramas, 'dramas')}
${!d.tendencias.length && !d.anime.length ? '<div class="empty">El catálogo está calentando. Recarga en unos segundos: el crawler está indexando.</div>' : ''}`;
  return renderShell({ titulo: 'Inicio', activo: 'inicio', contenidoHTML: html });
}

function pagerHTML(slug, page, paginas) {
  if (paginas <= 1) return '';
  const mk = (p, label, cur = false, off = false) =>
    off ? `<span class="off">${label}</span>` : `<a class="${cur ? 'cur' : ''}" href="/web/${slug}${p > 1 ? '?page=' + p : ''}">${label}</a>`;
  let out = '<div class="pager">';
  out += mk(1, '«');
  out += page > 1 ? mk(page - 1, '‹') : '<span class="off">‹</span>';
  out += `<span class="cur">${page} / ${paginas}</span>`;
  out += page < paginas ? mk(page + 1, '›') : '<span class="off">›</span>';
  out += mk(paginas, '»');
  out += '</div>';
  return out;
}

function viewSection(slug, { page = 1, adultOk = false } = {}) {
  if (slug === 'busqueda') return viewSearch('', { adultOk });
  const d = sectionData(slug, { page });
  if (!d) return view404();
  // v9: sección adulta → o está desactivada (vista informativa) o exige gate
  if (d.seccion.adult && !adult.habilitado()) return viewAdultDisabled();
  if (d.seccion.adult && !adultOk) return viewAdultGate(null, '/web/' + slug);
  const html = `
${d.seccion.adult ? adultBar() : ''}
<h1>${escapeHtml(d.seccion.nombre)}</h1>
<div class="sub">${d.total} título${d.total === 1 ? '' : 's'} en el catálogo local · ${d.seccion.adult ? 'contenido +18 · sesión verificada' : 'todo en latino'}${d.paginas > 1 ? ` · página ${d.page} de ${d.paginas}` : ''}</div>
${d.items.length ? `<div class="grid">${d.items.map((e) => cardHTML(e, { mostrarAdult: true })).join('')}</div>` : '<div class="empty">Aún no hay nada aquí. El crawler está indexando — vuelve en un rato.</div>'}
${pagerHTML(slug, d.page, d.paginas)}`;
  return renderShell({ titulo: d.seccion.nombre, activo: slug, contenidoHTML: html, adultOk });
}

function viewSearch(q, { adultOk = false } = {}) {
  // v9: sin sesión +18 el hentai no aparece en los resultados (filtro server-side)
  const res = q ? lc.searchLocal(q, { limit: 40, includeAdult: !!adultOk }) : [];
  const html = `
<h1>${q ? 'Resultados para «' + escapeHtml(q) + '»' : 'Búsqueda'}</h1>
<div class="sub">${q ? res.length + ' coincidencias en el catálogo local (milisegundos, sin red)' : 'Busca por cualquier nombre: romaji, inglés o español.'}${adultOk ? ' · incluye +18 (sesión activa)' : ''}</div>
${res.length ? `<div class="grid">${res.map((e) => cardHTML(e)).join('')}</div>` : (q ? '<div class="empty">Sin resultados todavía. El catálogo crece solo: puede que mañana sí esté.</div>' : '')}`;
  return renderShell({ titulo: 'Búsqueda', activo: 'busqueda', contenidoHTML: html, adultOk });
}

function viewTitle(anilistId, { adultOk = false } = {}) {
  const d = detailData(+anilistId);
  if (!d) return view404();
  // v9: ficha adulta sin sesión → SOLO el gate
  // v9: ficha adulta → desactivada (vista informativa) o gate de edad
  if (d.entrada.isAdult && !adult.habilitado()) return viewAdultDisabled();
  if (d.entrada.isAdult && !adultOk) return viewAdultGate('Este título es +18: verifica tu edad para verlo.', '/web/titulo/' + anilistId);
  const e = d.entrada;
  const chips = [
    ...(e.genres || []).slice(0, 6).map((g) => `<span class="chip">${escapeHtml(g)}</span>`),
    ...(e.tags || []).slice(0, 4).map((t) => `<span class="chip">${escapeHtml(t)}</span>`),
    e.format ? `<span class="chip">${escapeHtml(e.format)}</span>` : '',
    e.year ? `<span class="chip">${e.year}</span>` : '',
    e.episodes ? `<span class="chip">${e.episodes} eps</span>` : '',
  ].join('');
  const html = `
${e.isAdult ? adultBar() : ''}
<div class="det" id="rx-title" data-title="${escapeHtml(e.title)}" data-kind="${e.isAdult ? 'hentai' : escapeHtml(e.kind || 'anime')}">
  <h1>${escapeHtml(e.title)}</h1>
  ${PLAYER_HTML}
  <div class="top">
    <div class="poster">${e.poster ? `<img src="${escapeHtml(e.poster)}" referrerpolicy="no-referrer">` : ''}</div>
    <div class="info">
      <div class="chips">${chips}</div>
      ${e.titleNative ? `<div class="sub">${escapeHtml(e.titleNative)}</div>` : ''}
      <p class="syn">${escapeHtml(e.synopsis || 'Sin sinopsis aún — el crawler la completa cuando AniList la trae.')}</p>
      ${d.fichas.length ? `<a class="play" href="${escapeHtml(d.fichas[0].url)}" target="_blank" rel="noreferrer">▶ Ver en ${escapeHtml(d.fichas[0].host)}</a>` : ''}
    </div>
  </div>
  ${d.fichas.length ? `<h2>Fuentes (${d.fichas.length})</h2><div class="list">${d.fichas.map((f) =>
    `<div class="li"><span class="host">${escapeHtml(f.host)}</span> ${escapeHtml(f.idioma || '')} · ${escapeHtml(f.tipo || '')}<span class="st">${f.hits} hits</span></div>`).join('')}</div>` : '<h2>Fuentes</h2><div class="empty">El crawler aún no encuentra este título en los sitios. Crece solo: prueba mañana.</div>'}
  ${d.episodios.length ? `<h2>Capítulos (${d.episodios.length})</h2><div class="list">${d.episodios.map((ep) =>
    `<div class="li"><a href="#" onclick="document.getElementById('rx-ep').value=${ep.episode};rxSearchCap();return false" style="color:var(--acc2);font-weight:700">▶ Cap ${ep.episode}</a>${ep.resolved ? ' ✓ vídeo listo' : ''}<span class="st">${ep.embeds.length} players</span></div>`).join('')}</div>` : ''}
</div>`;
  return renderShell({ titulo: e.title, activo: null, contenidoHTML: html, adultOk });
}

function view404() {
  return renderShell({ titulo: 'No existe', contenidoHTML: '<div class="empty">Esa sección o título no existe.</div>' });
}

/** enrutador de la web: /web, /web/:slug, /web/titulo/:id (v9: adultOk) */
function render(pathname, { adultOk = false, page = 1 } = {}) {
  if (pathname === '/web' || pathname === '/web/' || pathname === '/web/inicio' || pathname === '/' || pathname === '/index.html') return viewHome();
  const m = pathname.match(/^\/web\/titulo\/(\d+)$/);
  if (m) return viewTitle(m[1], { adultOk });
  // v9: «¿qué veo hoy?» — un título al azar del catálogo (respeta la sesión +18)
  if (pathname === '/web/al-azar' || pathname === '/web/al-azar/') {
    const it = lc.randomEntry(null, { includeAdult: !!adultOk });
    if (it && it.anilistId) return viewTitle(String(it.anilistId), { adultOk });
    return viewHome();
  }
  if (pathname === '/web/busqueda') return viewSearch('', { adultOk });   // sin q: formulario
  const slug = pathname.replace(/^\/web\//, '').replace(/\/$/, '');
  if (slug === 'busqueda') return viewSearch('', { adultOk });
  const known = lc.sections().find((s) => s.slug === slug);
  if (known) return viewSection(slug, { page, adultOk });
  return view404();
}

module.exports = { render, homeData, sectionData, detailData, viewHome, viewSection, viewSearch, viewTitle, viewAdultGate, viewAdultDisabled, PER_PAGE };
