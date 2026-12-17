// Temporadas incluidas en el plan contratado de API-Football.
//
// El plan gratuito no da acceso a todas las temporadas (por ejemplo, la actual).
// En lugar de suponerlo, se aprende de las respuestas reales:
//  - si el proveedor indica un rango ("from 2022 to 2024"), se usa ese rango;
//  - si no, se recuerda la temporada más alta permitida y la más baja rechazada.
// También se puede fijar con la variable PLAN_SEASONS (por ejemplo "2022-2024").
// Así la web solo ofrece temporadas disponibles y no gasta llamadas en las demás.

import { updateJSON } from './stores.js';

const KEY = 'plan/seasons';

export async function readPlanSeasons(store, config) {
  if (config.planSeasons) return { ...config.planSeasons, source: 'config' };
  try {
    const info = await store.get(KEY, { type: 'json', consistency: 'strong' });
    return info ? { ...info, source: 'learned' } : null;
  } catch {
    return null;
  }
}

/** ¿Se sabe ya que esta temporada no está incluida? Lo desconocido se permite (y se aprende). */
export function isSeasonAllowed(season, info) {
  if (!info || !Number.isInteger(season)) return true;
  if (Number.isInteger(info.from) && Number.isInteger(info.to)) return season >= info.from && season <= info.to;
  if (Number.isInteger(info.deniedAbove) && season >= info.deniedAbove) return false;
  if (Number.isInteger(info.deniedBelow) && season <= info.deniedBelow) return false;
  return true;
}

/** Registra el resultado de una consulta con temporada. Nunca lanza. */
export async function recordSeasonResult(store, season, { allowed, range = null, now = () => new Date() }) {
  if (!Number.isInteger(season)) return;
  try {
    await updateJSON(
      store,
      KEY,
      (current) => {
        const info = { ...(current || {}) };
        const before = JSON.stringify(info);
        if (range) {
          info.from = range.from;
          info.to = range.to;
        }
        if (allowed) {
          info.maxAllowed = Math.max(info.maxAllowed ?? season, season);
          info.minAllowed = Math.min(info.minAllowed ?? season, season);
          if (Number.isInteger(info.deniedAbove) && info.deniedAbove <= season) delete info.deniedAbove;
          if (Number.isInteger(info.deniedBelow) && info.deniedBelow >= season) delete info.deniedBelow;
        } else {
          // ¿La temporada rechazada es demasiado reciente o demasiado antigua?
          // Con datos de temporadas permitidas se compara con ellas; si no, con el año actual.
          const recent = Number.isInteger(info.maxAllowed)
            ? season > info.maxAllowed
            : season >= now().getUTCFullYear() - 1;
          if (recent) info.deniedAbove = Math.min(info.deniedAbove ?? season, season);
          else if (!Number.isInteger(info.minAllowed) || season < info.minAllowed) {
            info.deniedBelow = Math.max(info.deniedBelow ?? season, season);
          }
        }
        if (JSON.stringify(info) === before) return { next: null, result: false };
        return { next: { ...info, updatedAt: now().toISOString() }, result: true };
      },
      { attempts: 4 },
    );
  } catch {
    // Informativo: si falla, se volverá a aprender en otra consulta.
  }
}

/**
 * Ajusta el catálogo al plan: cada competición ofrece solo temporadas permitidas
 * y su temporada por defecto pasa a ser la más reciente permitida.
 */
export function applyPlanToCatalog(catalog, info) {
  if (!catalog?.competitions || !info) return catalog;
  const competitions = catalog.competitions.map((c) => {
    const allowedSeasons = c.seasons.filter((y) => isSeasonAllowed(y, info));
    return {
      ...c,
      latestSeason: c.currentSeason,
      seasons: allowedSeasons,
      currentSeason: allowedSeasons.includes(c.currentSeason) ? c.currentSeason : allowedSeasons[0] ?? null,
      restricted: allowedSeasons.length !== c.seasons.length,
    };
  });
  const range = Number.isInteger(info.from)
    ? { from: info.from, to: info.to }
    : { from: info.minAllowed ?? null, to: Number.isInteger(info.deniedAbove) ? info.deniedAbove - 1 : info.maxAllowed ?? null };
  return { ...catalog, competitions, plan: { restricted: competitions.some((c) => c.restricted), seasons: range } };
}
