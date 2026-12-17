// Configuración centralizada del backend.
// Todas las variables de entorno se leen SOLO aquí y solo desde las Functions.

/** Límite real del plan gratuito de API-Football (llamadas/día). */
export const PROVIDER_DAILY_HARD_LIMIT = 100;

/** Zona horaria en la que se muestran y agrupan los partidos. */
export const TIMEZONE = 'Europe/Madrid';

const HOUR = 3600;
const DAY = 24 * HOUR;

/**
 * Tiempos de caché (segundos). Este es el ÚNICO sitio donde se cambian.
 */
export const TTL = {
  countries: 30 * DAY,
  leagues: 7 * DAY,
  teams: 7 * DAY,
  standings: 6 * HOUR,
  seasonFixtures: 12 * HOUR,
  finishedResults: 24 * HOUR, // días pasados y partidos terminados
  upcomingFixtures: 12 * HOUR, // días futuros
  todayFixtures: 2 * HOUR, // día actual (los marcadores en juego llegan por /live)
  matchStats: 6 * HOUR, // detalle de un partido no terminado
  players: 24 * HOUR,
  squads: 24 * HOUR,
  topScorers: 12 * HOUR,
  live: 5 * 60, // sobrescribible con LIVE_CACHE_TTL
  liveEmpty: 30 * 60, // sin partidos en directo: no repetir la consulta tan a menudo
};

/** Tiempo durante el que se recuerda un error del proveedor para no repetir la llamada. */
export const ERROR_TTL = {
  default: 2 * 60,
  timeout: 2 * 60,
  rateLimit: 60,
  plan: 24 * HOUR, // temporada/competición no incluida en el plan gratuito
  auth: HOUR, // API Key incorrecta o caducada
  providerQuota: HOUR, // el proveedor dice que no quedan llamadas
};

/** Caché del CDN de Netlify para respuestas de Functions (reduce invocaciones y créditos). */
export const CDN_TTL = {
  max: 300,
  live: 60,
  degraded: 30,
};

function intFromEnv(env, name, fallback, { min = 0, max = Number.MAX_SAFE_INTEGER } = {}) {
  const raw = env[name];
  if (raw === undefined || raw === '') return fallback;
  const n = Number.parseInt(String(raw).trim(), 10);
  if (!Number.isFinite(n) || n < min) return fallback;
  return Math.min(n, max);
}

function parsePlanSeasons(raw) {
  const match = /^\s*(\d{4})\s*-\s*(\d{4})\s*$/.exec(String(raw || ''));
  if (!match) return null;
  const from = Number(match[1]);
  const to = Number(match[2]);
  return from <= to ? { from, to } : null;
}

function normalizeBaseUrl(raw) {
  let value = String(raw || 'v3.football.api-sports.io').trim();
  if (!/^https?:\/\//i.test(value)) value = `https://${value}`;
  const url = new URL(value);
  if (url.protocol !== 'https:') throw new Error('API_FOOTBALL_BASE_URL debe usar https');
  return url.origin;
}

/**
 * Construye la configuración a partir de las variables de entorno.
 * Nunca se devuelve al navegador.
 */
export function loadConfig(env = process.env) {
  const providerDailyLimit = intFromEnv(env, 'PROVIDER_DAILY_LIMIT', PROVIDER_DAILY_HARD_LIMIT, {
    min: 1,
    max: PROVIDER_DAILY_HARD_LIMIT,
  });
  // El límite interno nunca puede superar el límite real contratado.
  const maxDaily = intFromEnv(env, 'MAX_DAILY_REQUESTS', 80, { min: 0, max: providerDailyLimit });
  const maxPerMinute = intFromEnv(env, 'MAX_REQUESTS_PER_MINUTE', 8, { min: 0, max: 30 });
  const maxLiveDaily = intFromEnv(env, 'MAX_LIVE_DAILY_REQUESTS', 30, { min: 0, max: maxDaily });

  let baseUrl;
  let baseUrlError = null;
  try {
    baseUrl = normalizeBaseUrl(env.API_FOOTBALL_BASE_URL);
  } catch (error) {
    baseUrl = null;
    baseUrlError = error.message;
  }

  const apiKey = (env.API_FOOTBALL_KEY || env.RAPIDAPI_KEY || '').trim();

  return {
    apiKey,
    baseUrl,
    baseUrlError,
    useRapidApiHeaders: Boolean(baseUrl && baseUrl.includes('rapidapi.com')),
    maxDaily,
    maxPerMinute,
    maxLiveDaily,
    providerDailyLimit,
    cacheEnabled: String(env.CACHE_ENABLED ?? 'true').toLowerCase() !== 'false',
    liveTtl: intFromEnv(env, 'LIVE_CACHE_TTL', TTL.live, { min: 60, max: DAY }),
    liveEmptyTtl: intFromEnv(env, 'LIVE_EMPTY_CACHE_TTL', TTL.liveEmpty, { min: 60, max: DAY }),
    adminToken: (env.ADMIN_TOKEN || '').trim(),
    // Opcional: temporadas del plan, p. ej. "2022-2024". Si no se indica, se aprenden solas.
    planSeasons: parsePlanSeasons(env.PLAN_SEASONS),
    alertThresholds: [50, 65, 75],
    requestTimeoutMs: 8000,
    lockTtlSeconds: 20,
    lockWaitMs: 4000,
  };
}
