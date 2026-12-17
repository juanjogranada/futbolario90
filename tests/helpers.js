// Utilidades de prueba: almacén Blobs simulado con etag y proveedor simulado.
// Ninguna prueba llama a API-Football ni a Netlify.

import { loadConfig } from '../netlify/lib/config.js';

const tick = () => new Promise((resolve) => setImmediate(resolve));

/** Simula un store de Netlify Blobs con escrituras condicionales. */
export function createMemoryStore({ failing = false } = {}) {
  const map = new Map();
  let version = 0;
  const fail = () => {
    if (failing) throw new Error('Blobs no disponible (simulado)');
  };
  return {
    map,
    async get(key, opts = {}) {
      await tick();
      fail();
      const item = map.get(key);
      if (!item) return null;
      return opts.type === 'json' ? JSON.parse(item.value) : item.value;
    },
    async getWithMetadata(key) {
      await tick();
      fail();
      const item = map.get(key);
      if (!item) return null;
      return { data: JSON.parse(item.value), etag: item.etag, metadata: {} };
    },
    async setJSON(key, value, opts = {}) {
      await tick();
      fail();
      const existing = map.get(key);
      if (opts.onlyIfNew && existing) return { modified: false };
      if (opts.onlyIfMatch && (!existing || existing.etag !== opts.onlyIfMatch)) return { modified: false };
      const etag = `"v${++version}"`;
      map.set(key, { value: JSON.stringify(value), etag });
      return { modified: true, etag };
    },
    async delete(key) {
      await tick();
      fail();
      map.delete(key);
    },
  };
}

/** Proveedor simulado que cuenta llamadas. */
export function createFakeProvider(handler = () => ({ response: [{ ok: true }], providerRemaining: 99 }), { delayMs = 30 } = {}) {
  const calls = [];
  const callProvider = async (path, params) => {
    calls.push({ path, params });
    await new Promise((resolve) => setTimeout(resolve, delayMs));
    return handler(path, params, calls.length);
  };
  return { calls, callProvider };
}

export function createClock(startIso = '2026-03-15T10:00:00Z') {
  let ms = Date.parse(startIso);
  return {
    now: () => new Date(ms),
    advance: (seconds) => {
      ms += seconds * 1000;
    },
  };
}

export function testDeps(overrides = {}, envOverrides = {}) {
  const clock = overrides.clock || createClock();
  const provider = overrides.provider || createFakeProvider();
  const config = {
    ...loadConfig({ API_FOOTBALL_KEY: 'test-key', ADMIN_TOKEN: 'admin-token-de-pruebas-123', ...envOverrides }),
    lockWaitMs: 1500,
  };
  return {
    clock,
    provider,
    deps: {
      config,
      cacheStore: overrides.cacheStore || createMemoryStore(),
      controlStore: overrides.controlStore || createMemoryStore(),
      callProvider: provider.callProvider,
      now: clock.now,
    },
  };
}
