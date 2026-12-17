import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getData } from '../netlify/lib/data-service.js';
import { reserveApiRequest } from '../netlify/lib/quota.js';
import { buildLiveRequest } from '../netlify/lib/operations.js';
import { ProviderError } from '../netlify/lib/api-football.js';
import { testDeps, createMemoryStore, createFakeProvider } from './helpers.js';

const req = (key = 'football:test:1', ttl = 600) => ({ op: 'test', key, path: '/test', params: {}, ttl });

test('una consulta repetida usa la caché y no gasta cuota', async () => {
  const { deps, provider } = testDeps();
  const first = await getData(req(), deps);
  const second = await getData(req(), deps);
  assert.equal(first.meta.source, 'provider');
  assert.equal(second.meta.source, 'cache');
  assert.equal(provider.calls.length, 1);
});

test('dos visitantes simultáneos generan una sola llamada al proveedor', async () => {
  const { deps, provider } = testDeps();
  const results = await Promise.all([getData(req(), deps), getData(req(), deps), getData(req(), deps)]);
  assert.equal(provider.calls.length, 1);
  for (const r of results) assert.equal(r.ok, true);
});

test('el contador diario es compartido y bloquea al llegar al límite', async () => {
  const { deps, provider } = testDeps({}, { MAX_DAILY_REQUESTS: '2' });
  await getData(req('football:a'), deps);
  await getData(req('football:b'), deps);
  const blocked = await getData(req('football:c'), deps);
  assert.equal(provider.calls.length, 2);
  assert.equal(blocked.ok, false);
  assert.equal(blocked.error.code, 'daily_limit');
  assert.equal(blocked.status, 429);
});

test('el límite por minuto funciona y se libera al cambiar de minuto', async () => {
  const { deps, provider, clock } = testDeps({}, { MAX_REQUESTS_PER_MINUTE: '1' });
  await getData(req('football:a'), deps);
  const blocked = await getData(req('football:b'), deps);
  assert.equal(blocked.error.code, 'minute_limit');
  clock.advance(61);
  const ok = await getData(req('football:b'), deps);
  assert.equal(ok.ok, true);
  assert.equal(provider.calls.length, 2);
});

test('reservas concurrentes nunca superan el límite diario', async () => {
  const store = createMemoryStore();
  const config = { maxDaily: 5, maxPerMinute: 100, maxLiveDaily: 5 };
  const now = () => new Date('2026-03-15T10:00:00Z');
  const results = await Promise.allSettled(
    Array.from({ length: 20 }, () => reserveApiRequest(store, config, { now })),
  );
  const allowed = results.filter((r) => r.status === 'fulfilled' && r.value.allowed).length;
  assert.equal(allowed, 5);
  const saved = JSON.parse(store.map.get('quota/2026-03-15').value);
  assert.equal(saved.used, 5);
});

test('el contador se reinicia con la fecha UTC', async () => {
  const { deps, clock } = testDeps({}, { MAX_DAILY_REQUESTS: '1' });
  await getData(req('football:a'), deps);
  assert.equal((await getData(req('football:b'), deps)).error.code, 'daily_limit');
  clock.advance(24 * 3600);
  assert.equal((await getData(req('football:b'), deps)).ok, true);
});

test('si falla el control de cuota no se llama al proveedor', async () => {
  const { deps, provider } = testDeps({ controlStore: createMemoryStore({ failing: true }) });
  const result = await getData(req(), deps);
  assert.equal(provider.calls.length, 0);
  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'control_unavailable');
});

test('si falla la caché no se gasta cuota', async () => {
  const { deps, provider } = testDeps({ cacheStore: createMemoryStore({ failing: true }) });
  const result = await getData(req(), deps);
  assert.equal(provider.calls.length, 0);
  assert.equal(result.ok, false);
});

test('si API-Football falla se sirven los últimos datos guardados y no se repite la llamada', async () => {
  let fail = false;
  const provider = createFakeProvider(() => {
    if (fail) throw new ProviderError('provider_error', 'fallo simulado', { errorTtl: 120 });
    return { response: [{ id: 1 }], providerRemaining: 50 };
  });
  const { deps, clock } = testDeps({ provider });
  await getData(req('football:x', 60), deps);
  clock.advance(120); // caché caducada
  fail = true;
  const stale = await getData(req('football:x', 60), deps);
  assert.equal(stale.ok, true);
  assert.equal(stale.meta.source, 'stale');
  assert.deepEqual(stale.data, [{ id: 1 }]);
  const again = await getData(req('football:x', 60), deps); // error recordado: sin nueva llamada
  assert.equal(again.meta.source, 'stale');
  assert.equal(provider.calls.length, 2);
});

test('sin caché y sin cuota se devuelve un mensaje comprensible', async () => {
  const { deps } = testDeps({}, { MAX_DAILY_REQUESTS: '0' });
  const result = await getData(req(), deps);
  assert.equal(result.ok, false);
  assert.match(result.error.message, /límite diario/);
});

test('con la cuota agotada se devuelve la caché aunque esté caducada', async () => {
  const { deps, clock } = testDeps({}, { MAX_DAILY_REQUESTS: '1' });
  await getData(req('football:x', 60), deps);
  clock.advance(120);
  const result = await getData(req('football:x', 60), deps);
  assert.equal(result.ok, true);
  assert.equal(result.meta.stale, true);
  assert.equal(result.meta.code, 'daily_limit');
});

test('los partidos en directo usan una única consulta agrupada', async () => {
  const provider = createFakeProvider(() => ({
    response: [
      { fixture: { id: 1 }, league: { id: 140 } },
      { fixture: { id: 2 }, league: { id: 39 } },
      { fixture: { id: 3 }, league: { id: 999999 } }, // no configurada: se filtra
    ],
  }));
  const { deps } = testDeps({ provider });
  const live = buildLiveRequest(deps.config);
  const results = await Promise.all(Array.from({ length: 10 }, () => getData(live, deps)));
  assert.equal(provider.calls.length, 1);
  assert.equal(provider.calls[0].params.live, 'all');
  assert.equal(results[0].data.length, 2);
});

test('sin partidos en directo la siguiente consulta se retrasa', async () => {
  const provider = createFakeProvider(() => ({ response: [] }));
  const { deps, clock } = testDeps({ provider });
  const live = buildLiveRequest(deps.config);
  await getData(live, deps);
  clock.advance(10 * 60); // pasados 10 min sigue en caché (TTL de 30 min)
  const second = await getData(live, deps);
  assert.equal(second.meta.source, 'cache');
  assert.equal(provider.calls.length, 1);
});

test('el subtotal de directo tiene su propio límite', async () => {
  const provider = createFakeProvider(() => ({ response: [{ league: { id: 140 }, fixture: { id: 1 } }] }));
  const { deps, clock } = testDeps({ provider }, { MAX_LIVE_DAILY_REQUESTS: '1' });
  const live = buildLiveRequest(deps.config);
  await getData(live, deps);
  clock.advance(400);
  const blocked = await getData(live, deps);
  assert.equal(blocked.meta.code, 'live_limit');
  assert.equal(provider.calls.length, 1);
});
