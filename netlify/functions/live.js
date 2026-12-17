// GET /api/live
// Todos los partidos en directo con UNA sola consulta agrupada y caché compartida.

import { getData } from '../lib/data-service.js';
import { buildLiveRequest } from '../lib/operations.js';
import { dataResponse, errorResponse, methodNotAllowed } from '../lib/responses.js';
import { createDeps } from '../lib/runtime.js';

export async function handleLive(req, deps) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return methodNotAllowed(['GET', 'HEAD']);
  if (new URL(req.url).search.length > 0) return errorResponse(400, 'bad_request', 'Este endpoint no admite parámetros.');

  try {
    const result = await getData(buildLiveRequest(deps.config), deps);
    return dataResponse(result, { live: true, nowMs: deps.now().getTime() });
  } catch {
    console.error('Error interno en live');
    return errorResponse(500, 'internal_error', 'Error interno. Inténtalo más tarde.');
  }
}

export default async (req) => handleLive(req, createDeps());

export const config = { path: '/api/live' };
