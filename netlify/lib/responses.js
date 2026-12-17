// Respuestas HTTP homogéneas y seguras.
// Nunca incluyen trazas internas, claves ni tokens.

import { CDN_TTL } from './config.js';

const BASE_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
};

function cacheHeaders(cdnSeconds, browserSeconds) {
  if (!cdnSeconds) return { 'Cache-Control': 'no-store' };
  return {
    // El navegador guarda poco; el CDN de Netlify guarda más y evita invocar la Function.
    'Cache-Control': `public, max-age=${Math.max(0, Math.min(browserSeconds, cdnSeconds))}`,
    'Netlify-CDN-Cache-Control': `public, s-maxage=${cdnSeconds}`,
    // Cada combinación de parámetros es una entrada distinta del CDN.
    'Netlify-Vary': 'query',
  };
}

export function json(body, { status = 200, cdnSeconds = 0, browserSeconds = 30, headers = {} } = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...BASE_HEADERS, ...cacheHeaders(cdnSeconds, browserSeconds), ...headers },
  });
}

export function errorResponse(status, code, message, extraHeaders = {}) {
  return json({ ok: false, error: { code, message } }, { status, headers: extraHeaders });
}

export function methodNotAllowed(allowed = ['GET']) {
  return errorResponse(405, 'method_not_allowed', 'Método no permitido.', { Allow: allowed.join(', ') });
}

/**
 * Convierte el resultado de data-service en respuesta HTTP, decidiendo cuánto
 * tiempo puede guardarlo el CDN.
 */
export function dataResponse(result, { live = false, nowMs = Date.now() } = {}) {
  const body = { ok: result.ok, data: result.data, meta: result.meta };
  if (result.error) body.error = result.error;

  let cdnSeconds;
  if (!result.ok || result.meta.stale || result.meta.notice) {
    cdnSeconds = CDN_TTL.degraded;
  } else {
    const remaining = Math.floor((Date.parse(result.meta.expiresAt) - nowMs) / 1000);
    const cap = live ? CDN_TTL.live : CDN_TTL.max;
    cdnSeconds = Math.max(0, Math.min(remaining, cap));
  }
  return json(body, { status: result.status, cdnSeconds, browserSeconds: live ? 30 : 60 });
}
