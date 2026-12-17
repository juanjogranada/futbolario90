// Bloqueos temporales por clave de caché, para que dos visitantes que piden lo
// mismo a la vez no generen dos llamadas al proveedor.
//
// - Se adquieren con escritura condicional (onlyIfNew / onlyIfMatch).
// - Caducan solos (lockedUntil): una Function interrumpida no bloquea para siempre.
// - Solo el propietario (lockToken) puede liberarlos.

import { randomUUID } from 'node:crypto';
import { ControlStoreError, blobKey } from './stores.js';

function lockKey(cacheKey) {
  return `lock/${blobKey(cacheKey)}`;
}

/**
 * Intenta adquirir el bloqueo. Devuelve el token si lo consigue o null si otro
 * proceso lo tiene. Lanza ControlStoreError si Blobs falla.
 */
export async function acquireCacheLock(store, cacheKey, { ttlSeconds = 20, now = () => new Date() } = {}) {
  const key = lockKey(cacheKey);
  const token = randomUUID();
  const at = now();
  const value = {
    cacheKey,
    lockToken: token,
    lockedUntil: new Date(at.getTime() + ttlSeconds * 1000).toISOString(),
    updatedAt: at.toISOString(),
  };

  try {
    const found = await store.getWithMetadata(key, { type: 'json', consistency: 'strong' });
    if (found && found.data && Date.parse(found.data.lockedUntil) > at.getTime()) {
      return null; // bloqueo vigente de otro proceso
    }
    const write = await store.setJSON(key, value, found ? { onlyIfMatch: found.etag } : { onlyIfNew: true });
    return write?.modified ? token : null;
  } catch (error) {
    throw new ControlStoreError('No se pudo adquirir el bloqueo', error);
  }
}

/** Libera el bloqueo solo si sigue perteneciendo a `token`. Nunca lanza. */
export async function releaseCacheLock(store, cacheKey, token, { now = () => new Date() } = {}) {
  if (!token) return false;
  const key = lockKey(cacheKey);
  try {
    const found = await store.getWithMetadata(key, { type: 'json', consistency: 'strong' });
    if (!found || found.data?.lockToken !== token) return false;
    const released = {
      cacheKey,
      lockToken: null,
      lockedUntil: new Date(0).toISOString(),
      updatedAt: now().toISOString(),
    };
    const write = await store.setJSON(key, released, { onlyIfMatch: found.etag });
    return Boolean(write?.modified);
  } catch {
    // Si falla, el bloqueo caducará solo.
    return false;
  }
}
