/**
 * bin/gen-openapi.js — genera docs-openapi.json (spec completa en JS, sin parser).
 * Ejecuta: node bin/gen-openapi.js
 */
const fs = require('fs');
const path = require('path');

const VERSION = require('../package.json').version;

const err = {
  type: 'object', required: ['error'],
  properties: { error: { type: 'object', properties: {
    code: { type: 'string' }, message: { type: 'string' },
    retryable: { type: 'boolean' }, details: {},
  } } },
};
const Source = {
  type: 'object',
  properties: {
    kind: { type: 'string', enum: ['media_directo', 'manifiesto', 'embed', 'pagina'] },
    url: { type: 'string' }, host: { type: 'string' },
    idioma: { type: 'string' },
    confianza_idioma: { type: 'string', enum: ['confirmado', 'probable', 'sin_confirmar'] },
    calidad: { type: 'string' }, formato: { type: 'string', enum: ['mp4', 'hls', 'dash', 'ts'] },
    headers: { type: 'object' },
    estado: { type: 'string', enum: ['disponible', 'solo_web', 'no_encontrado', 'bloqueada', 'caducada'] },
    score: { type: 'number' },
    desde: { type: 'string', description: 'capa que la encontró (indice, recipe:x, web_abierta:engine, webview_telefono)' },
  },
};
const resp = (desc, schema) => ({ description: desc, content: { 'application/json': { schema: schema || err } } });
const jsonResponse = (desc, props) => resp(desc, { type: 'object', properties: props });

const spec = {
  openapi: '3.1.0',
  info: {
    title: 'RxPro Server', version: VERSION,
    summary: 'Resuelve el capítulo reproducible. El catálogo (AniList/TMDB) vive en la app.',
    description: 'Motor de extracción por capas: receta por sitio (JSON editable) → extractor genérico (JSON-LD/OG/m3u8 incrustados/iframes) → puente WebView del móvil → extractores por host. El servidor no aloja ni transmite vídeo: solo encuentra y valida enlaces. Nada simulado: cada respuesta reporta qué fuentes consultó y cuáles fallaron; idiomas con confianza (confirmado/probable/sin_confirmar).',
  },
  servers: [{ url: '/' }],
  components: {
    securitySchemes: { apiKey: { type: 'apiKey', in: 'header', name: 'X-Api-Key' } },
    schemas: { Error: err, Source },
  },
  paths: {
    '/api/v1/health': {
      get: {
        summary: 'Estado del servidor (sin auth)',
        responses: { '200': jsonResponse('ok', {
          status: { type: 'string' }, version: { type: 'string' },
          env: { type: 'string', enum: ['render', 'termux', 'test'] },
          despertando: { type: 'boolean', description: 'true los primeros ~2 s tras despertar (sleep de Render free)' },
        }) },
      },
    },
    '/api/v1/openapi.json': { get: { summary: 'Esta especificación', responses: { '200': resp('OpenAPI 3.1') } } },

    // ---------------- v9.1: modo +18 (desactivado por defecto) ----------------
    '/api/v1/adult/settings': {
      post: {
        summary: 'Activar/desactivar el MODO +18 (lo llama la app desde sus configuraciones)',
        description: 'v9.1: el modo +18 (vídeos adultos: hentai + tubos de vídeo) viene DESACTIVADO por defecto. {"habilitar": true} lo activa (persistido en la DB, sobrevive reinicios); false lo apaga y cierra TODAS las sesiones +18 al instante. Env RXPRO_ADULT_ENABLED=true también lo fuerza al arrancar.',
        requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['habilitar'], properties: {
          habilitar: { type: 'boolean', description: 'true = activar el modo +18' },
        } } } } },
        responses: {
          '200': jsonResponse('estado guardado', { ok: { type: 'boolean' }, habilitado: { type: 'boolean' }, nota: { type: 'string' } }),
          '400': resp('falta_habilitar (debe ser boolean)'),
        },
      },
    },
    // ---------------- v9: sesión +18 (protección de menores) ----------------
    '/api/v1/adult/verify': {
      post: {
        summary: 'Verificar edad y crear sesión +18 (24 h)',
        description: 'Protección de menores: exige año de nacimiento que dé 18+ cumplidos y confirmación expresa. Rate-limit: 10 intentos/hora por IP (auditoría). El token va en X-Adult-Token (app) o cookie rx18 HttpOnly (web).',
        requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['nacimiento', 'confirma'], properties: {
          nacimiento: { type: 'integer', description: 'año de nacimiento con 4 dígitos, p. ej. 1995' },
          confirma: { type: 'boolean', description: 'declaración de mayoría de edad' },
        } } } } },
        responses: {
          '200': jsonResponse('sesión creada', { ok: { type: 'boolean' }, token: { type: 'string' }, expira_en_ms: { type: 'integer' }, instruccion: { type: 'string' } }),
          '403': resp('menor_de_edad | falta_confirmacion | año_invalido | demasiados_intentos | adultos_desactivado'),
        },
      },
    },
    '/api/v1/adult/status': { get: { summary: 'Estado del subsistema +18 (público, sin datos personales)', responses: { '200': jsonResponse('estado', { habilitado: { type: 'boolean' }, activas: { type: 'integer' }, intentos_1h: { type: 'object' } }) } } },
    '/api/v1/adult/logout': { post: { summary: 'Cerrar la sesión +18 (revoca el token)', responses: { '200': jsonResponse('ok', { ok: { type: 'boolean' }, sesiones_cerradas: { type: 'integer' } }) } } },

    // ---------------- v8/v9: catálogo local + web ----------------
    '/api/v1/catalog/sections': { get: { summary: 'Secciones del catálogo (animes, películas, series, dramas, hentai…)', responses: { '200': jsonResponse('secciones', { secciones: { type: 'array', items: { type: 'object' } } }) } } },
    '/api/v1/catalog/section/{slug}': {
      get: {
        summary: 'Títulos de una sección (paginado, 60 por página)',
        description: 'Las secciones +18 (hentai) exigen sesión adulta verificada: cookie rx18 o header X-Adult-Token.',
        parameters: [
          { name: 'slug', in: 'path', required: true, schema: { type: 'string' } },
          { name: 'page', in: 'query', schema: { type: 'integer', default: 1 } },
        ],
        responses: {
          '200': jsonResponse('títulos', { seccion: { type: 'object' }, items: { type: 'array', items: { type: 'object' } }, total: { type: 'integer' }, page: { type: 'integer' }, paginas: { type: 'integer' } }),
          '403': resp('adult_session_requerida (secciones +18)'),
        },
      },
    },
    '/api/v1/catalog/search': {
      get: {
        summary: 'Buscar en el catálogo local (milisegundos, sin red)',
        description: 'Sin sesión +18 los títulos adultos nunca aparecen (filtro server-side).',
        parameters: [
          { name: 'q', in: 'query', required: true, schema: { type: 'string' } },
          { name: 'limit', in: 'query', schema: { type: 'integer', default: 15 } },
        ],
        responses: { '200': jsonResponse('resultados', { q: { type: 'string' }, resultados: { type: 'array', items: { type: 'object' } }, ms: { type: 'integer' }, incluye_adultos: { type: 'boolean' } }) },
      },
    },
    '/api/v1/catalog/title/{anilistId}': {
      get: {
        summary: 'Ficha completa (fuentes por sitio + capítulos resueltos)',
        parameters: [{ name: 'anilistId', in: 'path', required: true, schema: { type: 'integer' } }],
        responses: {
          '200': jsonResponse('ficha', { entrada: { type: 'object' }, fichas: { type: 'array', items: { type: 'object' } }, episodios: { type: 'array', items: { type: 'object' } } }),
          '403': resp('adult_session_requerida (fichas +18)'),
          '404': resp('titulo_no_existe'),
        },
      },
    },
    '/api/v1/catalog/random': {
      get: {
        summary: '«¿Qué veo hoy?» — un título al azar',
        description: 'Sin sesión +18 jamás sale contenido adulto, ni al azar.',
        parameters: [{ name: 'kind', in: 'query', schema: { type: 'string', enum: ['anime', 'movie', 'series', 'drama'] } }],
        responses: { '200': jsonResponse('título', { item: { type: 'object' }, url_web: { type: 'string' } }) },
      },
    },
    '/api/v1/catalog/trending': { get: { summary: 'Tendencias del catálogo local', responses: { '200': jsonResponse('trending', { trending: { type: 'array', items: { type: 'object' } } }) } } },
    '/api/v1/catalog/stats': { get: { summary: 'Estadísticas del catálogo local', responses: { '200': jsonResponse('stats', { stats: { type: 'object' } }) } } },

    '/api/v1/sources/search': {
      post: {
        summary: 'Buscar fuentes reproducibles de un capítulo (Opción B)',
        description: 'Índice propio + fuentes registradas en paralelo; si nada validado, web abierta (Bing/SearXNG/DDG). Devuelve searchId; resultados como eventos progresivos. v9: kind:"hentai" (o adult:true) exige sesión +18 verificada (X-Adult-Token) y usa las semillas +18.',
        requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['title'], properties: {
          title: { type: 'string' }, season: { type: 'integer', default: 1 },
          episode: { type: 'integer', default: 1 }, idioma: { type: 'string', default: 'latino' },
          kind: { type: 'string', enum: ['anime', 'movie', 'series', 'drama', 'hentai'] },
          adult: { type: 'boolean', description: 'equivale a kind:hentai' },
          serverTag: { type: 'string', description: 'etiqueta Termux/Render para el diagnóstico' },
        } } } } },
        responses: {
          '202': jsonResponse('searchId creado', {
            searchId: { type: 'string' }, eventos: { type: 'string' }, sse: { type: 'string' },
          }),
          '400': resp('falta title'), '401': resp('sin auth'),
          '403': resp('adult_session_requerida (contenido +18 sin sesión verificada)'),
        },
      },
    },
    '/api/v1/sources/search/{searchId}/events': {
      get: {
        summary: 'Eventos progresivos (polling ?after=seq)',
        parameters: [
          { name: 'searchId', in: 'path', required: true, schema: { type: 'string' } },
          { name: 'after', in: 'query', schema: { type: 'integer', default: 0 } },
        ],
        responses: { '200': jsonResponse('eventos', {
          done: { type: 'boolean' },
          events: { type: 'array', items: { type: 'object', properties: {
            seq: { type: 'integer' },
            type: { type: 'string', enum: ['etapa', 'titulo_corregido', 'coverage', 'source', 'done', 'error'] },
          } } },
        }) },
      },
    },
    '/api/v1/sources/search/{searchId}/events/stream': {
      get: {
        summary: 'Eventos por SSE',
        parameters: [{ name: 'searchId', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { '200': { description: 'text/event-stream' } },
      },
    },
    '/api/v1/sources/analyze': {
      post: {
        summary: 'Analizar URLs pegadas (Opción A)',
        description: 'Clasifica, extrae y VALIDA vídeos reales (MP4 ftyp / HLS #EXTM3U / DASH); resuelve iframes por host; aprende dominio+patrón como receta. SSRF bloqueado.',
        requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', properties: {
          url: { type: 'string' }, urls: { type: 'array', items: { type: 'string' } },
          idioma: { type: 'string', default: 'latino' },
          season: { type: 'integer' }, episode: { type: 'integer' },
        } } } } },
        responses: {
          '200': jsonResponse('resultados por URL con estado y motivo', { resultados: { type: 'array', items: { type: 'object' } } }),
          '403': resp('ssrf_bloqueado'),
        },
      },
    },
    '/api/v1/sources/resolve': {
      post: {
        summary: 'Re-resolver embed/URL caducada',
        requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['url'], properties: {
          url: { type: 'string' }, idioma: { type: 'string' },
        } } } } },
        responses: { '200': resp('ok + url fresca validada, o motivo') },
      },
    },
    '/api/v1/bridge/report': {
      post: {
        summary: 'Modo puente: móvil reporta HTML/medios capturados con SU red',
        description: 'Muchas webs bloquean IPs datacenter; el teléfono no. La WebView oculta baja la página y POSTea {url, html, urls[]}; el servidor valida y aprende.',
        requestBody: { content: { 'application/json': { schema: { type: 'object', properties: {
          url: { type: 'string' }, html: { type: 'string', description: 'máx 500 KB' },
          urls: { type: 'array', items: { type: 'string' } }, idioma: { type: 'string' },
        } } } } },
        responses: { '200': resp('guardado + medios validados + recetas aprendidas') },
      },
    },
    '/api/v1/bridge/fetch': {
      post: {
        summary: 'Pedir al móvil que baje una página (cola)',
        requestBody: { content: { 'application/json': { schema: { type: 'object', required: ['url'], properties: { url: { type: 'string' } } } } } },
        responses: { '202': resp('jobId; la app la baja y reporta a /bridge/report') },
      },
    },
    '/api/v1/sources/status': {
      get: {
        summary: 'Salud de fuentes y extractores (solo cifras medidas)',
        responses: { '200': resp('recetas cargadas + salud por conector (ok/fallo/bloqueo/avg ms/último error)') },
      },
    },
    '/api/v1/diagnostics': {
      get: { summary: 'Métricas del servidor', responses: { '200': resp('env, recetas, conectores medidos') } },
    },
    '/api/v1/diagnostics/benchmark': {
      post: {
        summary: 'Benchmark real: busca 3 capítulos y mide tiempos por fuente',
        description: 'Casos fijos (Tensura 1x5, Rent 1x1, Frieren 1x1) para comparar Termux vs Render con los mismos capítulos.',
        responses: { '200': resp('casos con ms_total, fuentes_validadas y detalle por fuente') },
      },
    },
  },
};

const DST = path.join(__dirname, '..', 'docs-openapi.json');
fs.writeFileSync(DST, JSON.stringify(spec, null, 2));
console.log('OK ->', DST, '(', fs.statSync(DST).size, 'bytes,', Object.keys(spec.paths).length, 'paths )');
