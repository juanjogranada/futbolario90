// Dependencias reales de producción para data-service (en pruebas se sustituyen).

import { loadConfig } from './config.js';
import { getStores } from './stores.js';
import { callApiFootball } from './api-football.js';

export function createDeps(env = process.env) {
  const config = loadConfig(env);
  const { cache, control } = getStores();
  return {
    config,
    cacheStore: cache,
    controlStore: control,
    callProvider: (path, params) => callApiFootball(path, params, config),
    now: () => new Date(),
  };
}
