// Acceso a Netlify Blobs. Se usan dos almacenes con consistencia fuerte:
//  - football-cache: respuestas de API-Football (caché compartida).
//  - football-control: contador de cuota, bloqueos y estadísticas, actualizados
//    con escrituras condicionales (etag) para que sean seguros frente a concurrencia.

import { getStore } from '@netlify/blobs';

let stores = null;

export function getStores() {
  if (!stores) {
    stores = {
      cache: getStore({ name: 'football-cache', consistency: 'strong' }),
      control: getStore({ name: 'football-control', consistency: 'strong' }),
    };
  }
  return stores;
}

/** Permite inyectar almacenes simulados en las pruebas. */
export function setStoresForTesting(value) {
  stores = value;
}

/** Fallo de la capa de control: nunca se debe llamar al proveedor si ocurre. */
export class ControlStoreError extends Error {
  constructor(message, cause) {
    super(message);
    this.name = 'ControlStoreError';
    this.cause = cause;
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Lee-modifica-escribe un documento JSON con control optimista (etag).
 * `mutate(current)` devuelve { next, result } o { next: null, result } para no escribir.
 * Si otro proceso escribe entre medias, se reintenta. Si se agotan los intentos,
 * se lanza ControlStoreError (la operación se considera rechazada).
 */
export async function updateJSON(store, key, mutate, { attempts = 8 } = {}) {
  for (let attempt = 0; attempt < attempts; attempt++) {
    let current = null;
    let etag;
    try {
      const found = await store.getWithMetadata(key, { type: 'json', consistency: 'strong' });
      if (found) {
        current = found.data;
        etag = found.etag;
      }
    } catch (error) {
      throw new ControlStoreError(`No se pudo leer ${key}`, error);
    }

    const { next, result } = mutate(current);
    if (next === null || next === undefined) return result;

    let write;
    try {
      write = await store.setJSON(key, next, etag ? { onlyIfMatch: etag } : { onlyIfNew: true });
    } catch (error) {
      throw new ControlStoreError(`No se pudo escribir ${key}`, error);
    }
    if (write?.modified) return result;

    // Conflicto: otro proceso actualizó el documento. Espera breve con variación aleatoria.
    await sleep(15 + Math.floor(Math.random() * 40) * (attempt + 1));
  }
  throw new ControlStoreError(`Demasiada concurrencia al actualizar ${key}`);
}

/** Convierte una clave lógica (football:standings:...) en una clave válida de Blobs. */
export function blobKey(logicalKey) {
  return String(logicalKey).replace(/[^a-zA-Z0-9_.\-:]/g, '_').replace(/:/g, '/');
}
