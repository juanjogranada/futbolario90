// GET /api/usage  (protegido con Authorization: Bearer <ADMIN_TOKEN>)
// Solo lectura: no permite modificar la cuota.

import { createHash, timingSafeEqual } from 'node:crypto';
import { readUsage } from '../lib/quota.js';
import { readStats } from '../lib/cache.js';
import { json, errorResponse, methodNotAllowed } from '../lib/responses.js';
import { createDeps } from '../lib/runtime.js';

function sameToken(given, expected) {
  const a = createHash('sha256').update(String(given)).digest();
  const b = createHash('sha256').update(String(expected)).digest();
  return timingSafeEqual(a, b);
}

function providerStatus(lastCall) {
  if (!lastCall) return { state: 'sin_llamadas', label: 'Sin llamadas hoy' };
  if (lastCall.ok) return { state: 'ok', label: 'Operativo' };
  const labels = {
    auth: 'Clave no válida',
    plan_restricted: 'Consulta no incluida en el plan',
    provider_quota: 'Cuota del proveedor agotada',
    provider_rate_limit: 'Limitado por el proveedor',
    timeout: 'Tiempo de espera agotado',
    not_configured: 'Sin configurar',
  };
  return { state: 'error', label: labels[lastCall.code] || 'Error en la última llamada', code: lastCall.code };
}

export async function handleUsage(req, deps) {
  if (req.method !== 'GET') return methodNotAllowed(['GET']);
  const { config } = deps;

  if (!config.adminToken || config.adminToken.length < 16) {
    return errorResponse(503, 'admin_disabled', 'El panel no está configurado (ADMIN_TOKEN de al menos 16 caracteres).');
  }
  const auth = req.headers.get('authorization') || '';
  const given = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (!given || !sameToken(given, config.adminToken)) {
    return errorResponse(401, 'unauthorized', 'No autorizado.', { 'WWW-Authenticate': 'Bearer' });
  }

  let usage = null;
  let stats = null;
  let blobs = { ok: true };
  try {
    [usage, stats] = await Promise.all([
      readUsage(deps.controlStore, config, { now: deps.now }),
      readStats(deps.controlStore, { now: deps.now }),
    ]);
  } catch {
    blobs = { ok: false, message: 'Netlify Blobs no responde.' };
  }

  const thresholds = [...config.alertThresholds.filter((t) => t < config.maxDaily), config.maxDaily];
  const alerts = usage ? thresholds.filter((t) => usage.used >= t) : [];

  return json(
    {
      ok: true,
      data: {
        quota: usage,
        cache: { enabled: config.cacheEnabled, hitsToday: stats?.cacheHits ?? null, approximate: true },
        alerts: { thresholds, reached: alerts, limitReached: Boolean(usage && usage.used >= config.maxDaily) },
        blobs,
        provider: providerStatus(usage?.lastCall),
        storage: 'netlify-blobs',
        limits: {
          daily: config.maxDaily,
          perMinute: config.maxPerMinute,
          liveDaily: config.maxLiveDaily,
          providerDaily: config.providerDailyLimit,
        },
      },
    },
    { cdnSeconds: 0 },
  );
}

export default async (req) => handleUsage(req, createDeps());

export const config = { path: '/api/usage' };
