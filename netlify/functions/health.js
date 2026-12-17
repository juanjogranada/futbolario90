// GET /api/health
// Estado de la aplicación sin llamar a API-Football y sin revelar valores secretos.

import { json, methodNotAllowed } from '../lib/responses.js';
import { createDeps } from '../lib/runtime.js';

export async function handleHealth(req, deps) {
  if (req.method !== 'GET') return methodNotAllowed(['GET']);
  const { config } = deps;

  let blobs = { cache: false, control: false };
  try {
    await Promise.all([
      deps.cacheStore.get('health/ping', { type: 'json' }),
      deps.controlStore.get('health/ping', { type: 'json' }),
    ]);
    blobs = { cache: true, control: true };
  } catch {
    // Se informa como no disponible.
  }

  const variables = {
    API_FOOTBALL_KEY: Boolean(config.apiKey), // solo si existe, nunca el valor
    API_FOOTBALL_BASE_URL: Boolean(config.baseUrl),
    MAX_DAILY_REQUESTS: config.maxDaily,
    MAX_REQUESTS_PER_MINUTE: config.maxPerMinute,
    ADMIN_TOKEN: config.adminToken.length >= 16,
    CACHE_ENABLED: config.cacheEnabled,
  };

  const healthy = blobs.cache && blobs.control && variables.API_FOOTBALL_KEY && variables.API_FOOTBALL_BASE_URL;
  return json(
    {
      ok: healthy,
      data: {
        app: 'ok',
        blobs,
        quotaControl: blobs.control ? 'netlify-blobs (escrituras condicionales)' : 'no disponible: llamadas externas bloqueadas',
        variables,
        time: deps.now().toISOString(),
      },
    },
    { status: healthy ? 200 : 503, cdnSeconds: 0 },
  );
}

export default async (req) => handleHealth(req, createDeps());

export const config = { path: '/api/health' };
