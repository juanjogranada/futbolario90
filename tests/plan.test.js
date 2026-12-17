import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handleFootball } from '../netlify/functions/football.js';
import { classifyProviderErrors } from '../netlify/lib/api-football.js';
import { isSeasonAllowed, applyPlanToCatalog } from '../netlify/lib/plan.js';
import { loadConfig } from '../netlify/lib/config.js';
import { testDeps, createFakeProvider } from './helpers.js';

const get = (path) => new Request(`https://example.test${path}`);

// Proveedor que imita al plan gratuito: solo temporadas hasta 2024.
function planProvider({ withRange = false } = {}) {
  return createFakeProvider((path, params) => {
    if (path === '/leagues') {
      return {
        response: [
          { league: { id: 140, name: 'La Liga', type: 'League' }, country: { name: 'Spain' }, seasons: [2022, 2023, 2024, 2025, 2026].map((y) => ({ year: y, current: y === 2026 })) },
        ],
      };
    }
    if (params.season > 2024) {
      throw classifyProviderErrors({ plan: withRange ? 'Free plans do not have access to this season, try from 2022 to 2024.' : 'Free plans do not have access to this season.' });
    }
    return { response: [{ league: { standings: [[]] } }] };
  });
}

test('una temporada rechazada por el plan se aprende y no se vuelve a pedir en otras competiciones', async () => {
  const provider = planProvider();
  const { deps } = testDeps({ provider });
  assert.equal((await handleFootball(get('/api/football?op=standings&league=140&season=2026'), deps)).status, 422);
  assert.equal(provider.calls.length, 1);
  // Otra competición, misma temporada: se responde sin llamar al proveedor.
  const res = await handleFootball(get('/api/football?op=standings&league=39&season=2026'), deps);
  assert.equal(res.status, 422);
  assert.equal(provider.calls.length, 1);
  // Una temporada permitida sí se consulta.
  assert.equal((await handleFootball(get('/api/football?op=standings&league=39&season=2024'), deps)).status, 200);
  assert.equal(provider.calls.length, 2);
});

test('si el proveedor indica el rango del plan, se usa directamente', async () => {
  const provider = planProvider({ withRange: true });
  const { deps } = testDeps({ provider });
  await handleFootball(get('/api/football?op=standings&league=140&season=2026'), deps);
  const catalog = await (await handleFootball(get('/api/football?op=competitions'), deps)).json();
  const laliga = catalog.data.competitions.find((c) => c.id === 140);
  assert.deepEqual(laliga.seasons, [2024, 2023, 2022]);
  assert.equal(laliga.currentSeason, 2024);
  assert.equal(laliga.latestSeason, 2026);
  assert.deepEqual(catalog.data.plan.seasons, { from: 2022, to: 2024 });
  // 2025 queda bloqueada sin haberla pedido nunca.
  const before = provider.calls.length;
  assert.equal((await handleFootball(get('/api/football?op=topscorers&league=140&season=2025'), deps)).status, 422);
  assert.equal(provider.calls.length, before);
});

test('PLAN_SEASONS fija el rango sin necesidad de aprenderlo', async () => {
  const provider = planProvider();
  const { deps } = testDeps({ provider }, { PLAN_SEASONS: '2022-2024' });
  assert.equal((await handleFootball(get('/api/football?op=standings&league=140&season=2025'), deps)).status, 422);
  assert.equal(provider.calls.length, 0);
});

test('rechazar una temporada antigua no bloquea las recientes', async () => {
  const provider = createFakeProvider((path, params) => {
    if (params.season < 2020) throw classifyProviderErrors({ plan: 'Free plans do not have access to this season.' });
    return { response: [{ league: { standings: [[]] } }] };
  });
  const { deps } = testDeps({ provider });
  assert.equal((await handleFootball(get('/api/football?op=standings&league=140&season=2010'), deps)).status, 422);
  assert.equal((await handleFootball(get('/api/football?op=standings&league=140&season=2024'), deps)).status, 200);
  assert.equal((await handleFootball(get('/api/football?op=standings&league=39&season=2005'), deps)).status, 422);
  assert.equal(provider.calls.length, 2); // 2005 se bloquea sin llamada
});

test('reglas de temporadas permitidas', () => {
  assert.equal(isSeasonAllowed(2026, null), true);
  assert.equal(isSeasonAllowed(2025, { deniedAbove: 2025 }), false);
  assert.equal(isSeasonAllowed(2024, { deniedAbove: 2025 }), true);
  assert.equal(isSeasonAllowed(2021, { from: 2022, to: 2024 }), false);
  assert.equal(loadConfig({ PLAN_SEASONS: 'x' }).planSeasons, null);
  const catalog = applyPlanToCatalog(
    { groups: [], competitions: [{ id: 15, name: 'Mundial de Clubes', seasons: [2025], currentSeason: 2025 }] },
    { from: 2022, to: 2024 },
  );
  assert.deepEqual(catalog.competitions[0].seasons, []);
  assert.equal(catalog.competitions[0].currentSeason, null);
  assert.equal(catalog.plan.restricted, true);
});
