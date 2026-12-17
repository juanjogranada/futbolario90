// GET /api/football?op=<operación>&...
// Endpoint general con lista blanca de operaciones y parámetros.

import { getData } from '../lib/data-service.js';
import { buildRequest, ALLOWED_PARAMS, ValidationError } from '../lib/operations.js';
import { dataResponse, errorResponse, methodNotAllowed } from '../lib/responses.js';
import { createDeps } from '../lib/runtime.js';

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
    const result = await getData(request, deps);
    return dataResponse(result, { nowMs: deps.now().getTime() });
  } catch {
    console.error('Error interno en football', op);
    return errorResponse(500, 'internal_error', 'Error interno. Inténtalo más tarde.');
  }
}

export default async (req) => handleFootball(req, createDeps());

export const config = { path: '/api/football' };
