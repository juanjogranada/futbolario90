// Control de cuota compartido y transaccional.
//
// Un único documento por día UTC (quota/AAAA-MM-DD) guarda el total diario, el
// subtotal de directo y los contadores por minuto. Comprobar los límites y sumar
// la llamada se hace en una sola escritura condicional (etag): si dos procesos
// reservan a la vez, uno de los dos reintenta con el valor actualizado, así que
// nunca se gasta más cuota de la permitida.

import { updateJSON, ControlStoreError } from './stores.js';

const MAX_LOGGED_CALLS = 25;

export function utcDate(now = new Date()) {
  return now.toISOString().slice(0, 10);
}

export function utcMinute(now = new Date()) {
  return now.toISOString().slice(11, 16);
}

export function quotaKey(now = new Date()) {
  return `quota/${utcDate(now)}`;
}

export function nextUtcReset(now = new Date()) {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
  return d.toISOString();
}

function emptyDay(now) {
  return { date: utcDate(now), used: 0, live: 0, minutes: {}, calls: [], lastCall: null };
}

/**
 * Reserva atómicamente una llamada al proveedor.
 * Devuelve { allowed, reason, used, live, minuteUsed }.
 * reason: 'ok' | 'daily_limit' | 'minute_limit' | 'live_limit'
 * Lanza ControlStoreError si Blobs falla: en ese caso NO se debe llamar al proveedor.
 */
export async function reserveApiRequest(store, config, { isLive = false, now = () => new Date() } = {}) {
  const at = now();
  const minute = utcMinute(at);
  return updateJSON(store, quotaKey(at), (current) => {
    const day = current && current.date === utcDate(at) ? { ...current } : emptyDay(at);
    const minutes = { ...(day.minutes || {}) };
    // Conserva solo los dos últimos minutos para que el documento no crezca.
    for (const m of Object.keys(minutes)) {
      if (m !== minute && m !== utcMinute(new Date(at.getTime() - 60_000))) delete minutes[m];
    }
    const minuteUsed = minutes[minute] || 0;
    const base = { used: day.used, live: day.live, minuteUsed };

    if (day.used >= config.maxDaily) return { next: null, result: { allowed: false, reason: 'daily_limit', ...base } };
    if (minuteUsed >= config.maxPerMinute) return { next: null, result: { allowed: false, reason: 'minute_limit', ...base } };
    if (isLive && day.live >= config.maxLiveDaily) return { next: null, result: { allowed: false, reason: 'live_limit', ...base } };

    minutes[minute] = minuteUsed + 1;
    const next = {
      ...day,
      used: day.used + 1,
      live: day.live + (isLive ? 1 : 0),
      minutes,
      updatedAt: at.toISOString(),
    };
    return {
      next,
      result: { allowed: true, reason: 'ok', used: next.used, live: next.live, minuteUsed: minutes[minute] },
    };
  });
}

/**
 * Registra el resultado de una llamada real al proveedor (ya contabilizada al reservar).
 * Es informativo: si falla, no afecta a la cuota.
 */
export async function recordProviderCall(store, entry, { now = () => new Date() } = {}) {
  const at = now();
  const call = {
    at: at.toISOString(),
    op: entry.op,
    ok: Boolean(entry.ok),
    code: entry.code || null,
    ms: entry.ms ?? null,
    providerRemaining: entry.providerRemaining ?? null,
  };
  try {
    await updateJSON(store, quotaKey(at), (current) => {
      const day = current && current.date === utcDate(at) ? { ...current } : emptyDay(at);
      const calls = [call, ...(day.calls || [])].slice(0, MAX_LOGGED_CALLS);
      return { next: { ...day, calls, lastCall: call }, result: true };
    });
  } catch (error) {
    if (!(error instanceof ControlStoreError)) throw error;
    console.warn('No se pudo registrar la llamada al proveedor');
  }
}

/** Estado de la cuota para el panel de administración. */
export async function readUsage(store, config, { now = () => new Date() } = {}) {
  const at = now();
  const data = await store.get(quotaKey(at), { type: 'json', consistency: 'strong' });
  const day = data && data.date === utcDate(at) ? data : emptyDay(at);
  const minuteUsed = (day.minutes || {})[utcMinute(at)] || 0;
  return {
    date: day.date,
    used: day.used,
    live: day.live,
    limit: config.maxDaily,
    liveLimit: config.maxLiveDaily,
    remaining: Math.max(0, config.maxDaily - day.used),
    percent: config.maxDaily ? Math.round((day.used / config.maxDaily) * 100) : 100,
    minuteUsed,
    minuteLimit: config.maxPerMinute,
    resetAt: nextUtcReset(at),
    lastCall: day.lastCall || null,
    calls: day.calls || [],
  };
}
