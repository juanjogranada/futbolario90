// Núcleo del sistema: caché → cuota → bloqueo → proveedor.
// Todas las operaciones (clasificaciones, partidos, directo...) pasan por aquí.

import { readCache, writeCache, isFresh, hasRecentError, countCacheHit, flushCacheHits } from './cache.js';
import { reserveApiRequest, recordProviderCall } from './quota.js';
import { acquireCacheLock, releaseCacheLock } from './locks.js';
import { ControlStoreError } from './stores.js';
import { ProviderError } from './api-football.js';
import { recordSeasonResult } from './plan.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const NOTICES = {
  daily_limit: 'Se ha alcanzado el límite diario de consultas a API-Football. Vuelve mañana o consulta otros datos ya guardados.',
  minute_limit: 'Hay muchas consultas en este minuto. Inténtalo de nuevo dentro de un momento.',
  live_limit: 'Se ha alcanzado el límite diario reservado para partidos en directo.',
  control_unavailable: 'El control de consumo no está disponible ahora mismo; por seguridad no se piden datos nuevos.',
  updating: 'Otra visita está actualizando estos datos. Vuelve a intentarlo en unos segundos.',
  cache_unavailable: 'La caché no está disponible ahora mismo.',
};

const NO_DATA_STATUS = {
  daily_limit: 429,
  minute_limit: 429,
  live_limit: 429,
  control_unavailable: 503,
  updating: 503,
  plan_restricted: 422,
  not_configured: 503,
  auth: 502,
  timeout: 504,
};

function fromEntry(entry, source, notice = null, code = null) {
  return {
    ok: true,
    status: 200,
    data: entry.data,
    meta: {
      source,
      stale: source === 'stale',
      updatedAt: entry.createdAt,
      expiresAt: entry.expiresAt,
      notice,
      code,
    },
  };
}

const STALE_SUFFIX = 'Se muestran los últimos datos guardados.';

function failure(code, message, entry) {
  if (entry && entry.hasData) return fromEntry(entry, 'stale', `${message} ${STALE_SUFFIX}`, code);
  return {
    ok: false,
    status: NO_DATA_STATUS[code] || 502,
    data: null,
    error: { code, message },
    meta: { source: 'none', stale: false, updatedAt: null, expiresAt: null, notice: message, code },
  };
}

/**
 * @param {object} req
 * @param {string} req.key        Clave de caché (football:...)
 * @param {string} req.op         Nombre de la operación (para registros)
 * @param {string} req.path       Ruta de API-Football (/fixtures...)
 * @param {object} req.params     Parámetros ya validados
 * @param {number|function} req.ttl  Segundos, o función (datos) => segundos
 * @param {function} [req.transform] Reduce la respuesta antes de guardarla
 * @param {boolean} [req.isLive]
 * @param {object} deps { cacheStore, controlStore, config, callProvider, now }
 */
export async function getData(req, deps) {
  const { cacheStore, controlStore, config, callProvider } = deps;
  const now = deps.now || (() => new Date());
  const useCache = config.cacheEnabled !== false;

  // 1-3. ¿Hay caché válida? Se devuelve sin gastar cuota.
  let entry = null;
  let cacheReadable = true;
  try {
    entry = await readCache(cacheStore, req.key);
  } catch {
    cacheReadable = false;
  }

  if (useCache && isFresh(entry, now().getTime())) {
    countCacheHit();
    flushCacheHits(controlStore, { now }).catch(() => {});
    return fromEntry(entry, 'cache');
  }

  // Error reciente del proveedor para esta misma consulta: no repetirla todavía.
  if (hasRecentError(entry, now().getTime())) {
    if (entry.error.code === 'plan_restricted' && req.params?.season) {
      await recordSeasonResult(controlStore, req.params.season, { allowed: false, now });
    }
    return failure(entry.error.code, entry.error.message, entry);
  }

  // 4-6. Bloqueo por clave para no duplicar llamadas simultáneas.
  let token = null;
  try {
    token = await acquireCacheLock(controlStore, req.key, { ttlSeconds: config.lockTtlSeconds, now });
  } catch {
    return failure('control_unavailable', NOTICES.control_unavailable, entry);
  }

  if (!token) {
    // Otro proceso está consultando: esperar a que guarde el resultado.
    const deadline = Date.now() + config.lockWaitMs;
    while (Date.now() < deadline) {
      await sleep(400);
      try {
        const latest = await readCache(cacheStore, req.key);
        if (isFresh(latest, now().getTime())) {
          countCacheHit();
          return fromEntry(latest, 'cache');
        }
        if (hasRecentError(latest, now().getTime())) return failure(latest.error.code, latest.error.message, latest);
        entry = latest || entry;
      } catch {
        break;
      }
    }
    return failure('updating', NOTICES.updating, entry);
  }

  try {
    // 7-8. Volver a mirar la caché tras adquirir el bloqueo.
    try {
      const latest = await readCache(cacheStore, req.key);
      if (useCache && isFresh(latest, now().getTime())) {
        countCacheHit();
        return fromEntry(latest, 'cache');
      }
      entry = latest || entry;
      cacheReadable = true;
    } catch {
      cacheReadable = false;
    }

    // Sin caché no hay forma de compartir el resultado: no se gasta cuota.
    if (!cacheReadable) return failure('cache_unavailable', NOTICES.cache_unavailable, entry);

    // 9. Reservar atómicamente una llamada (límite diario, por minuto y de directo).
    let reservation;
    try {
      reservation = await reserveApiRequest(controlStore, config, { isLive: Boolean(req.isLive), now });
    } catch (error) {
      if (error instanceof ControlStoreError) return failure('control_unavailable', NOTICES.control_unavailable, entry);
      throw error;
    }
    if (!reservation.allowed) return failure(reservation.reason, NOTICES[reservation.reason], entry);

    // 10. Llamada real al proveedor (una sola, sin reintentos). La cuota ya está gastada.
    const started = Date.now();
    try {
      const { response, providerRemaining } = await callProvider(req.path, req.params);
      const data = req.transform ? req.transform(response) : response;
      const ttl = typeof req.ttl === 'function' ? req.ttl(data) : req.ttl;
      const createdAt = now();
      const fresh = {
        hasData: true,
        data,
        createdAt: createdAt.toISOString(),
        expiresAt: new Date(createdAt.getTime() + ttl * 1000).toISOString(),
        endpoint: req.op,
        status: 'ok',
        error: null,
        errorUntil: null,
      };
      // 11. Guardar en caché.
      try {
        await writeCache(cacheStore, req.key, fresh);
      } catch {
        console.warn('No se pudo guardar en caché', req.op);
      }
      await recordProviderCall(controlStore, { op: req.op, ok: true, ms: Date.now() - started, providerRemaining }, { now });
      if (req.params?.season) await recordSeasonResult(controlStore, req.params.season, { allowed: true, now });
      return fromEntry(fresh, 'provider');
    } catch (error) {
      const providerError = error instanceof ProviderError
        ? error
        : new ProviderError('provider_error', 'Error inesperado al consultar API-Football.');
      await recordProviderCall(
        controlStore,
        { op: req.op, ok: false, code: providerError.code, ms: Date.now() - started, providerRemaining: providerError.providerRemaining },
        { now },
      );
      if (providerError.code === 'plan_restricted' && req.params?.season) {
        await recordSeasonResult(controlStore, req.params.season, { allowed: false, range: providerError.planRange || null, now });
      }
      // Recordar el error un tiempo corto, conservando los últimos datos válidos.
      const at = now();
      const errored = {
        ...(entry || { hasData: false, data: null, createdAt: null, expiresAt: null }),
        endpoint: req.op,
        status: 'error',
        error: { code: providerError.code, message: providerError.message, at: at.toISOString() },
        errorUntil: new Date(at.getTime() + providerError.errorTtl * 1000).toISOString(),
      };
      try {
        await writeCache(cacheStore, req.key, errored);
      } catch {
        /* sin caché del error: el bloqueo y la cuota siguen protegiendo */
      }
      return failure(providerError.code, providerError.message, entry);
    }
  } finally {
    // 12. Liberar el bloqueo (solo si sigue siendo nuestro).
    await releaseCacheLock(controlStore, req.key, token, { now });
  }
}
