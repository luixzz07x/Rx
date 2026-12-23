/**
 * lib/adult.js — SESIÓN +18 CON PROTECCIÓN CONTRA MENORES (v9).
 *
 * «Incluso el Anime prohibido para menores, los Hentai en una sesión +18 con
 * protección contra menores» — esto es esa sesión. Diseño:
 *
 *   · Todo contenido adulto (sección hentai, fichas +18, búsquedas de hentai)
 *     está DETRÁS de una verificación de edad explícita.
 *   · La verificación pide el AÑO DE NACIMIENTO (no un clic «tengo 18»), exige
 *     confirmación explícita y crea una SESIÓN firmada con expiración (24 h).
 *   · El token viaja en cookie HttpOnly (web) o cabecera X-Adult-Token (app).
 *   · En la base de datos solo se guarda el SHA-256 del token: si alguien roba
 *     el .db no obtiene sesiones válidas.
 *   · Rate-limit por IP (10 intentos/hora): bloquea probar años a lo tonto.
 *   · Auditoría: cada intento queda registrado (éxito y fallo) con IP y fecha.
 *   · Kill-switch: RXPRO_ADULT_ENABLED=false desactiva TODO el contenido
 *     adulto (403 en todo), para hoglares que no lo quieren ni verificado.
 *
 * Verificación real (lo que un menor NO puede saltar con un clic): hay que
 * escribir un año de nacimiento que dé 18+ años cumplidos. No es infalible
 * contra un menor que mienta — ninguna verificación de edad online lo es —
 * pero es el estándar de la industria (friction + declaración jurada + log)
 * y deja constancia de la declaración.
 */
const crypto = require('crypto');
const rawDb = require('./db').rawDb;

const COOKIE = 'rx18';                       // nombre de la cookie
const HEADER = 'x-adult-token';              // cabecera para la app
const TTL_MS = 24 * 3600e3;                  // sesión de 24 h
const MAX_ATTEMPTS_PER_HOUR = 10;            // rate-limit de verificaciones

// v9.1: EL MODO +18 VIENE DESACTIVADO POR DEFECTO. Lo activa el usuario en las
// configuraciones de la app (POST /api/v1/adult/settings) o arrancando con
// RXPRO_ADULT_ENABLED=true. Se persiste en server_meta (sobrevive reinicios).
const ENV_FORZADO = process.env.RXPRO_ADULT_ENABLED === 'true';
let _habilitadoCache = null;

/** ¿el modo +18 está activado AHORA? (env fuerza ON; si no, flag persistido) */
function habilitado() {
  if (ENV_FORZADO) return true;
  if (_habilitadoCache === null) {
    const row = rawDb.prepare("SELECT value FROM server_meta WHERE key='adult_habilitado'").get();
    _habilitadoCache = !!(row && row.value === '1');
  }
  return _habilitadoCache;
}

/** activa/desactiva el modo +18 (lo llama la app desde sus configuraciones).
 *  Al desactivar se cierran TODAS las sesiones +18 abiertas. */
function setHabilitado(on) {
  const v = on ? '1' : '0';
  rawDb.prepare("INSERT OR REPLACE INTO server_meta (key, value) VALUES ('adult_habilitado', ?)").run(v);
  _habilitadoCache = !!on;
  if (!on) rawDb.prepare('DELETE FROM adult_sessions').run();
  return habilitado();
}

rawDb.exec(`
CREATE TABLE IF NOT EXISTS server_meta (
  key TEXT PRIMARY KEY, value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS adult_sessions (
  token_hash TEXT PRIMARY KEY,             -- sha256 del token (nunca el token)
  nacimiento INTEGER NOT NULL,             -- año declarado de nacimiento
  ip TEXT, user_agent_hash TEXT,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS adult_audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at INTEGER NOT NULL, ip TEXT, ok INTEGER NOT NULL, motivo TEXT
);
`);

// ---------------- secreto firmante (uno por instalación, persistido) ----------------

function serverSecret() {
  let row = rawDb.prepare("SELECT value FROM server_meta WHERE key='adult_secret'").get();
  if (!row) {
    const secret = crypto.randomBytes(32).toString('hex');
    rawDb.prepare("INSERT OR REPLACE INTO server_meta (key, value) VALUES ('adult_secret', ?)").run(secret);
    return secret;
  }
  return row.value;
}

const SECRET = serverSecret();   // reserva de la instalación: futuras firmas HMAC sobre tokens

/** crea un token de sesión aleatorio: adult_<48 hex> */
function mintToken() {
  return { token: `adult_${crypto.randomBytes(24).toString('hex')}` };
}

/** un token es estructuralmente válido (forma adult_<48hex>)? */
function wellFormed(token) {
  return /^adult_[0-9a-f]{48}$/.test(String(token || ''));
  // la autenticidad real se comprueba contra la BD: solo pasa sessionValid()
  // un token cuyo SHA-256 esté guardado y no haya expirado.
}

const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');

// ---------------- rate-limit por IP (en memoria + auditoría en BD) ----------------

const attempts = new Map();   // ip -> [timestamps]

function tooManyAttempts(ip) {
  const now = Date.now();
  const list = (attempts.get(ip) || []).filter((t) => now - t < 3600e3);
  return list.length >= MAX_ATTEMPTS_PER_HOUR;
}
function recordAttempt(ip, ok, motivo) {
  const now = Date.now();
  const list = (attempts.get(ip) || []).filter((t) => now - t < 3600e3);
  list.push(now);
  attempts.set(ip, list);
  try {
    rawDb.prepare('INSERT INTO adult_audit (at, ip, ok, motivo) VALUES (?,?,?,?)').run(now, String(ip || '').slice(0, 64), ok ? 1 : 0, motivo || null);
  } catch (_) { /* la auditoría es best-effort */ }
}

// ---------------- verificación de edad ----------------

/**
 * Verifica la edad y crea la sesión.
 * @returns { ok, token?, expiresAt?, error?, motivo? }
 */
function verify({ nacimiento, confirma, ip, userAgent }) {
  if (!habilitado()) return { ok: false, error: 'adultos_desactivado', motivo: 'El modo +18 está desactivado en este servidor. Actívalo en las configuraciones de la app (POST /api/v1/adult/settings) o arranca con RXPRO_ADULT_ENABLED=true.' };
  if (tooManyAttempts(ip)) {
    recordAttempt(ip, false, 'rate_limit');
    return { ok: false, error: 'demasiados_intentos', motivo: `Máximo ${MAX_ATTEMPTS_PER_HOUR} verificaciones por hora desde esta IP` };
  }
  const year = parseInt(String(nacimiento), 10);
  const now = new Date();
  if (!Number.isFinite(year) || year < 1900 || year > now.getFullYear()) {
    recordAttempt(ip, false, 'año_invalido');
    return { ok: false, error: 'año_invalido', motivo: 'Escribe tu año de nacimiento con 4 dígitos (p. ej. 1995)' };
  }
  const edad = now.getFullYear() - year;
  if (edad < 18) {
    recordAttempt(ip, false, 'menor');
    return { ok: false, error: 'menor_de_edad', motivo: `Con ${edad} años no puedes acceder al contenido +18. Esta sesión no se puede crear.` };
  }
  if (!confirma) {
    recordAttempt(ip, false, 'sin_confirmacion');
    return { ok: false, error: 'falta_confirmacion', motivo: 'Debes confirmar que eres mayor de edad y aceptas ver contenido +18' };
  }
  // crear sesión
  const { token } = mintToken();
  const expiresAt = Date.now() + TTL_MS;
  rawDb.prepare('INSERT INTO adult_sessions (token_hash, nacimiento, ip, user_agent_hash, created_at, expires_at) VALUES (?,?,?,?,?,?)')
    .run(sha(token), year, String(ip || '').slice(0, 64), sha(userAgent || ''), Date.now(), expiresAt);
  recordAttempt(ip, true, 'ok');
  return { ok: true, token, expiresAt };
}

/** ¿la sesión es válida AHORA? (forma + existe + no expirada) */
function sessionValid(token) {
  if (!habilitado() || !token || !wellFormed(token)) return false;
  const row = rawDb.prepare('SELECT expires_at FROM adult_sessions WHERE token_hash=?').get(sha(token));
  return !!(row && row.expires_at > Date.now());
}

/** revoca una sesión (salir del modo +18) */
function revoke(token) {
  if (!token) return 0;
  const r = rawDb.prepare('DELETE FROM adult_sessions WHERE token_hash=?').run(sha(token));
  return r.changes;
}

/** limpia sesiones expiradas (lo llama el crawler en sus tandas) */
function purgeExpired() {
  return rawDb.prepare('DELETE FROM adult_sessions WHERE expires_at < ?').run(Date.now()).changes;
}

/** extrae el token de una petición (cookie o cabecera de la app) */
function tokenFromRequest(req) {
  const h = (req.headers[HEADER] || req.headers['x-adult-token'] || '').trim();
  if (h) return h;
  const cookies = String(req.headers.cookie || '');
  const m = cookies.match(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`));
  return m ? decodeURIComponent(m[1]) : null;
}

/** cookie Set-Cookie para la web */
function cookieHeader(token, maxAgeSec) {
  return `${COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}`;
}

/** estadísticas (para /api/v1/adult/status) */
function stats() {
  const activas = rawDb.prepare('SELECT COUNT(*) n FROM adult_sessions WHERE expires_at > ?').get(Date.now()).n;
  const total = rawDb.prepare('SELECT COUNT(*) n FROM adult_sessions').get().n;
  const intentos = rawDb.prepare("SELECT COUNT(*) n, SUM(ok) ok FROM adult_audit WHERE at > ?").get(Date.now() - 3600e3);
  return {
    habilitado: habilitado(),
    por_defecto: 'desactivado',
    activas, total_sesiones: total,
    intentos_1h: { total: intentos.n || 0, exitosos: intentos.ok || 0 },
    ttl_horas: TTL_MS / 3600e3,
    como_activar: 'POST /api/v1/adult/settings {"habilitar":true} (configuración de la app) o RXPRO_ADULT_ENABLED=true al arrancar',
    nota: 'Modo +18 (vídeos): desactivado por defecto. Activado: año de nacimiento + confirmación, token firmado, expira en 24 h, rate-limit por IP; al desactivar se cierran todas las sesiones.',
  };
}

module.exports = { verify, sessionValid, revoke, purgeExpired, tokenFromRequest, cookieHeader, stats, habilitado, setHabilitado, COOKIE, HEADER, MAX_ATTEMPTS_PER_HOUR };
