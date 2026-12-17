// GET /api/football?op=<operación>&...
// Endpoint general con lista blanca de operaciones y parámetros.

import { getData } from '../lib/data-service.js';
import { buildRequest, ALLOWED_PARAMS, ValidationError } from '../lib/operations.js';
import { dataResponse, errorResponse, methodNotAllowed } from '../lib/responses.js';
import { createDeps } from '../lib/runtime.js';
import { readPlanSeasons, isSeasonAllowed, applyPlanToCatalog } from '../lib/plan.js';

const PLAN_MESSAGE = 'Esta temporada no está incluida en el plan gratuito de API-Football.';

export async function handleFootball(req, deps) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return methodNotAllowed(['GET', 'HEAD']);

  const url = new URL(req.url);
  if (url.search.length > 200) return errorResponse(400, 'bad_request', 'Consulta demasiado larga.');

  const op = url.searchParams.get('op') || '';
  const allowed = ALLOWED_PARAMS[op];
  if (!allowed) return errorResponse(404, 'unknown_operation', 'Operación no permitida.');

  for (const name of url.searchParams.keys()) {
    if (name !== 'op' && !allowed.includes(name)) {
      return errorResponse(400, 'bad_request', `Parámetro no permitido: ${name.slice(0, 20)}`);
    }
  }

  let request;
  try {
    request = buildRequest(op, url.searchParams, deps.config, deps.now());
  } catch (error) {
    if (error instanceof ValidationError) return errorResponse(400, 'bad_request', error.message);
    throw error;
  }

  try {
    // Temporadas que ya se sabe que el plan no incluye: se responde sin gastar llamadas.
    const plan = await readPlanSeasons(deps.controlStore, deps.config);
    const season = request.params?.season;
    if (season && !isSeasonAllowed(season, plan)) {
      return dataResponse(
        {
          ok: false,
          status: 422,
          data: null,
          error: { code: 'plan_restricted', message: PLAN_MESSAGE },
          meta: { source: 'none', stale: false, updatedAt: null, expiresAt: null, notice: PLAN_MESSAGE, code: 'plan_restricted' },
        },
        { nowMs: deps.now().getTime() },
      );
    }

    const result = await getData(request, deps);
    if (op === 'competitions' && result.ok) result.data = applyPlanToCatalog(result.data, plan);
    return dataResponse(result, { nowMs: deps.now().getTime() });
  } catch {
    console.error('Error interno en football', op);
    return errorResponse(500, 'internal_error', 'Error interno. Inténtalo más tarde.');
  }
}

export default async (req) => handleFootball(req, createDeps());

export const config = { path: '/api/football' };
