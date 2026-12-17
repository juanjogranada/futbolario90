// Cliente del navegador. Solo habla con las Netlify Functions de este sitio
// (nunca con API-Football) y evita repetir peticiones en la misma sesión.

const memory = new Map(); // url -> { at, ttl, body }
const inFlight = new Map(); // url -> Promise

const BROWSER_TTL_MS = 60_000;
const LIVE_TTL_MS = 30_000;

async function request(url, { ttl = BROWSER_TTL_MS, force = false } = {}) {
  const cached = memory.get(url);
  if (!force && cached && Date.now() - cached.at < cached.ttl) return cached.body;
  if (inFlight.has(url)) return inFlight.get(url);

  const promise = (async () => {
    let body;
    try {
      const res = await fetch(url, { headers: { Accept: 'application/json' }, credentials: 'same-origin' });
      body = await res.json().catch(() => null);
      if (!body || typeof body !== 'object') {
        body = { ok: false, error: { code: 'bad_response', message: 'Respuesta no válida del servidor.' } };
      }
    } catch {
      body = { ok: false, error: { code: 'network', message: 'No hay conexión con el servidor. Comprueba tu conexión.' } };
    }
    if (body.ok) memory.set(url, { at: Date.now(), ttl, body });
    return body;
  })();

  inFlight.set(url, promise);
  try {
    return await promise;
  } finally {
    inFlight.delete(url);
  }
}

function football(op, params = {}) {
  const qs = new URLSearchParams({ op, ...params });
  return request(`/api/football?${qs}`);
}

export const api = {
  competitions: () => football('competitions'),
  standings: (league, season) => football('standings', { league, season }),
  seasonFixtures: (league, season) => football('fixtures', { league, season }),
  dateFixtures: (date) => football('fixtures-date', { date }),
  fixture: (id) => football('fixture', { id }),
  team: (id) => football('team', { id }),
  squad: (team) => football('squad', { team }),
  player: (id, season) => football('player', { id, season }),
  topScorers: (league, season) => football('topscorers', { league, season }),
  live: (force = false) => request('/api/live', { ttl: LIVE_TTL_MS, force }),
  usage: async (token) => {
    try {
      const res = await fetch('/api/usage', {
        headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
        cache: 'no-store',
        credentials: 'same-origin',
      });
      const body = await res.json().catch(() => null);
      return body || { ok: false, error: { code: 'bad_response', message: 'Respuesta no válida.' } };
    } catch {
      return { ok: false, error: { code: 'network', message: 'No hay conexión con el servidor.' } };
    }
  },
};
