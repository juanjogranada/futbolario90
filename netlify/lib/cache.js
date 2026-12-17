// Caché compartida en Netlify Blobs.
//
// Cada entrada guarda: datos, fecha de creación, fecha de expiración, endpoint y
// estado. Las entradas caducadas NO se borran: se usan como "datos antiguos"
// cuando no hay cuota o el proveedor falla.

import { blobKey, updateJSON } from './stores.js';
import { utcDate } from './quota.js';

export async function readCache(store, cacheKey) {
  return store.get(blobKey(cacheKey), { type: 'json', consistency: 'strong' });
}

export async function writeCache(store, cacheKey, entry) {
  await store.setJSON(blobKey(cacheKey), entry);
}

export function isFresh(entry, nowMs) {
  return Boolean(entry && entry.hasData && Date.parse(entry.expiresAt) > nowMs);
}

export function hasRecentError(entry, nowMs) {
  return Boolean(entry && entry.error && entry.errorUntil && Date.parse(entry.errorUntil) > nowMs);
}

// ---------------------------------------------------------------------------
// Estadística aproximada de respuestas servidas desde caché.
// Se acumula en memoria y se vuelca como mucho una vez por minuto y por
// instancia, para no escribir en Blobs en cada visita.
// ---------------------------------------------------------------------------

let pendingHits = 0;
let lastFlush = 0;
const FLUSH_EVERY_MS = 60_000;

export function countCacheHit() {
  pendingHits += 1;
}

export async function flushCacheHits(store, { now = () => new Date(), force = false } = {}) {
  const at = now();
  if (pendingHits === 0) return;
  if (!force && at.getTime() - lastFlush < FLUSH_EVERY_MS) return;
  const hits = pendingHits;
  pendingHits = 0;
  lastFlush = at.getTime();
  try {
    await updateJSON(
      store,
      `stats/${utcDate(at)}`,
      (current) => ({
        next: { date: utcDate(at), cacheHits: (current?.cacheHits || 0) + hits, updatedAt: at.toISOString() },
        result: true,
      }),
      { attempts: 3 },
    );
  } catch {
    // Estadística informativa: si falla, se pierde sin afectar al servicio.
  }
}

export async function readStats(store, { now = () => new Date() } = {}) {
  const data = await store.get(`stats/${utcDate(now())}`, { type: 'json', consistency: 'strong' });
  return { cacheHits: data?.cacheHits || 0, updatedAt: data?.updatedAt || null };
}
