// Lista blanca de operaciones. El navegador solo elige una operación y sus
// parámetros; nunca una URL. Cada operación define su ruta en API-Football,
// la validación, la clave de caché y el TTL.

import { TTL, TIMEZONE } from './config.js';
import { COMPETITION_IDS, buildCatalog, filterConfiguredFixtures } from './competitions.js';

export class ValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ValidationError';
  }
}

// --- Validadores --------------------------------------------------------------

function positiveId(value, name) {
  if (!/^\d{1,9}$/.test(String(value ?? ''))) throw new ValidationError(`Parámetro "${name}" no válido.`);
  const n = Number(value);
  if (n < 1) throw new ValidationError(`Parámetro "${name}" no válido.`);
  return n;
}

function leagueId(value) {
  const id = positiveId(value, 'league');
  if (!COMPETITION_IDS.has(id)) throw new ValidationError('Competición no disponible en esta web.');
  return id;
}

function season(value, now) {
  if (!/^\d{4}$/.test(String(value ?? ''))) throw new ValidationError('Temporada no válida.');
  const year = Number(value);
  if (year < 2000 || year > now.getUTCFullYear() + 1) throw new ValidationError('Temporada no válida.');
  return year;
}

/** Fecha AAAA-MM-DD en Europe/Madrid. */
export function madridDate(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const get = (t) => parts.find((p) => p.type === t).value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

function isoDate(value, now) {
  const text = String(value ?? '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) throw new ValidationError('Fecha no válida (AAAA-MM-DD).');
  const ms = Date.parse(`${text}T12:00:00Z`);
  if (Number.isNaN(ms) || new Date(ms).toISOString().slice(0, 10) !== text) throw new ValidationError('Fecha no válida.');
  const diffDays = Math.abs(ms - now.getTime()) / 86_400_000;
  if (diffDays > 400) throw new ValidationError('Fecha fuera del rango permitido.');
  return text;
}

// --- TTL dependientes de los datos ------------------------------------------

const FINISHED = new Set(['FT', 'AET', 'PEN', 'CANC', 'ABD', 'AWD', 'WO']);
const IN_PLAY = new Set(['1H', 'HT', '2H', 'ET', 'BT', 'P', 'SUSP', 'INT', 'LIVE']);

function fixtureDetailTtl(data, config) {
  const status = data?.[0]?.fixture?.status?.short;
  if (FINISHED.has(status)) return TTL.finishedResults;
  if (IN_PLAY.has(status)) return config.liveTtl;
  return TTL.matchStats;
}

function dateFixturesTtl(date, now) {
  const today = madridDate(now);
  if (date < today) return TTL.finishedResults;
  if (date > today) return TTL.upcomingFixtures;
  return TTL.todayFixtures;
}

// --- Operaciones -----------------------------------------------------------

/**
 * Convierte (op, query) en una petición para data-service.
 * Lanza ValidationError si la operación o los parámetros no son válidos.
 */
export function buildRequest(op, query, config, now = new Date()) {
  const q = (name) => query.get(name);

  switch (op) {
    case 'competitions':
      return {
        op,
        key: 'football:leagues:catalog',
        path: '/leagues',
        params: {},
        ttl: TTL.leagues,
        transform: buildCatalog,
      };

    case 'countries':
      return { op, key: 'football:countries', path: '/countries', params: {}, ttl: TTL.countries };

    case 'standings': {
      const league = leagueId(q('league'));
      const s = season(q('season'), now);
      return {
        op,
        key: `football:standings:league_${league}:season_${s}`,
        path: '/standings',
        params: { league, season: s },
        ttl: TTL.standings,
      };
    }

    case 'fixtures': {
      const league = leagueId(q('league'));
      const s = season(q('season'), now);
      return {
        op,
        key: `football:fixtures:league_${league}:season_${s}`,
        path: '/fixtures',
        params: { league, season: s, timezone: TIMEZONE },
        ttl: TTL.seasonFixtures,
      };
    }

    case 'fixtures-date': {
      const date = isoDate(q('date'), now);
      return {
        op,
        key: `football:fixtures:date_${date}`,
        path: '/fixtures',
        params: { date, timezone: TIMEZONE },
        ttl: dateFixturesTtl(date, now),
        transform: filterConfiguredFixtures, // solo competiciones de la web
      };
    }

    case 'fixture': {
      const id = positiveId(q('id'), 'id');
      return {
        op,
        key: `football:fixture:${id}`,
        path: '/fixtures',
        params: { id, timezone: TIMEZONE }, // incluye eventos, alineaciones y estadísticas
        ttl: (data) => fixtureDetailTtl(data, config),
      };
    }

    case 'team': {
      const id = positiveId(q('id'), 'id');
      return { op, key: `football:team:${id}`, path: '/teams', params: { id }, ttl: TTL.teams };
    }

    case 'squad': {
      const team = positiveId(q('team'), 'team');
      return { op, key: `football:players:team_${team}`, path: '/players/squads', params: { team }, ttl: TTL.squads };
    }

    case 'player': {
      const id = positiveId(q('id'), 'id');
      const s = season(q('season'), now);
      return { op, key: `football:player:${id}:season_${s}`, path: '/players', params: { id, season: s }, ttl: TTL.players };
    }

    case 'topscorers': {
      const league = leagueId(q('league'));
      const s = season(q('season'), now);
      return {
        op,
        key: `football:topscorers:league_${league}:season_${s}`,
        path: '/players/topscorers',
        params: { league, season: s },
        ttl: TTL.topScorers,
      };
    }

    default:
      throw new ValidationError('Operación no permitida.');
  }
}

/** Petición agrupada de partidos en directo: UNA consulta para todos. */
export function buildLiveRequest(config) {
  return {
    op: 'live',
    key: 'football:live:all',
    path: '/fixtures',
    params: { live: 'all', timezone: TIMEZONE },
    isLive: true,
    transform: filterConfiguredFixtures,
    // Sin partidos en directo, la siguiente consulta se retrasa.
    ttl: (data) => (Array.isArray(data) && data.length > 0 ? config.liveTtl : config.liveEmptyTtl),
  };
}

/** Parámetros permitidos por operación (para rechazar parámetros extra). */
export const ALLOWED_PARAMS = {
  competitions: [],
  countries: [],
  standings: ['league', 'season'],
  fixtures: ['league', 'season'],
  'fixtures-date': ['date'],
  fixture: ['id'],
  team: ['id'],
  squad: ['team'],
  player: ['id', 'season'],
  topscorers: ['league', 'season'],
};
