// Única capa que habla con API-Football. Nadie más hace fetch al proveedor.

import { ERROR_TTL } from './config.js';

export class ProviderError extends Error {
  constructor(code, message, { errorTtl = ERROR_TTL.default, providerRemaining = null } = {}) {
    super(message);
    this.name = 'ProviderError';
    this.code = code;
    this.errorTtl = errorTtl;
    this.providerRemaining = providerRemaining;
  }
}

/**
 * Clasifica el campo `errors` que API-Football devuelve con estado HTTP 200.
 * Solo se guardan mensajes genéricos en español: nunca el texto del proveedor
 * (podría incluir datos de la cuenta).
 */
export function classifyProviderErrors(errors) {
  const keys = Array.isArray(errors) ? [] : Object.keys(errors || {});
  const text = JSON.stringify(errors || '').toLowerCase();
  if (keys.includes('token') || text.includes('api key') || text.includes('not subscribed')) {
    return new ProviderError('auth', 'La clave de API-Football no es válida o no está activa.', { errorTtl: ERROR_TTL.auth });
  }
  if (keys.includes('plan') || text.includes('free plan') || text.includes('do not have access')) {
    const error = new ProviderError('plan_restricted', 'Esta temporada o competición no está incluida en el plan gratuito de API-Football.', {
      errorTtl: ERROR_TTL.plan,
    });
    // Solo se extraen los años del mensaje (p. ej. "try from 2022 to 2024"), nunca el texto.
    const years = (text.match(/\b(19|20)\d{2}\b/g) || []).map(Number);
    if (years.length >= 2) error.planRange = { from: Math.min(...years), to: Math.max(...years) };
    return error;
  }
  if (keys.includes('requests') || text.includes('request limit')) {
    return new ProviderError('provider_quota', 'API-Football indica que se ha agotado la cuota diaria de la cuenta.', {
      errorTtl: ERROR_TTL.providerQuota,
    });
  }
  if (keys.includes('rateLimit') || text.includes('too many requests')) {
    return new ProviderError('provider_rate_limit', 'API-Football ha limitado temporalmente las consultas.', {
      errorTtl: ERROR_TTL.rateLimit,
    });
  }
  return new ProviderError('provider_error', 'API-Football ha rechazado la consulta.', { errorTtl: ERROR_TTL.default });
}

function hasErrors(errors) {
  if (!errors) return false;
  if (Array.isArray(errors)) return errors.length > 0;
  return Object.keys(errors).length > 0;
}

/**
 * Hace UNA llamada a API-Football. No reintenta.
 * Devuelve { response, providerRemaining }.
 */
export async function callApiFootball(path, params, config, { fetchImpl = fetch } = {}) {
  if (!config.apiKey) throw new ProviderError('not_configured', 'Falta configurar la clave de API-Football.', { errorTtl: 60 });
  if (!config.baseUrl) throw new ProviderError('not_configured', 'La URL de API-Football no es válida.', { errorTtl: 60 });

  const url = new URL(path, config.baseUrl);
  for (const [k, v] of Object.entries(params || {})) {
    if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
  }

  const headers = { Accept: 'application/json' };
  if (config.useRapidApiHeaders) {
    headers['x-rapidapi-key'] = config.apiKey;
    headers['x-rapidapi-host'] = new URL(config.baseUrl).host;
  } else {
    headers['x-apisports-key'] = config.apiKey;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.requestTimeoutMs);
  let res;
  try {
    res = await fetchImpl(url, { headers, signal: controller.signal });
  } catch (error) {
    if (error?.name === 'AbortError') {
      throw new ProviderError('timeout', 'API-Football ha tardado demasiado en responder.', { errorTtl: ERROR_TTL.timeout });
    }
    throw new ProviderError('network', 'No se pudo conectar con API-Football.', { errorTtl: ERROR_TTL.default });
  } finally {
    clearTimeout(timer);
  }

  const remainingHeader = res.headers?.get?.('x-ratelimit-requests-remaining');
  const providerRemaining = remainingHeader !== null && remainingHeader !== undefined && remainingHeader !== ''
    ? Number(remainingHeader)
    : null;

  if (res.status === 429) {
    throw new ProviderError('provider_rate_limit', 'API-Football ha limitado temporalmente las consultas.', {
      errorTtl: ERROR_TTL.rateLimit,
      providerRemaining,
    });
  }
  if (res.status === 401 || res.status === 403) {
    throw new ProviderError('auth', 'La clave de API-Football no es válida o no está activa.', {
      errorTtl: ERROR_TTL.auth,
      providerRemaining,
    });
  }
  if (!res.ok) {
    throw new ProviderError('provider_error', `API-Football respondió con un error (${res.status}).`, {
      errorTtl: ERROR_TTL.default,
      providerRemaining,
    });
  }

  let body;
  try {
    body = await res.json();
  } catch {
    throw new ProviderError('provider_error', 'API-Football devolvió una respuesta no válida.', { providerRemaining });
  }

  if (hasErrors(body?.errors)) {
    const error = classifyProviderErrors(body.errors);
    error.providerRemaining = providerRemaining;
    throw error;
  }

  return { response: Array.isArray(body?.response) ? body.response : [], providerRemaining };
}
