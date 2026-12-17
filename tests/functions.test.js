import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { handleFootball } from '../netlify/functions/football.js';
import { handleLive } from '../netlify/functions/live.js';
import { handleUsage } from '../netlify/functions/usage.js';
import { handleHealth } from '../netlify/functions/health.js';
import { madridDate } from '../netlify/lib/operations.js';
import { loadConfig } from '../netlify/lib/config.js';
import { classifyProviderErrors } from '../netlify/lib/api-football.js';
import { testDeps } from './helpers.js';

const get = (path, headers = {}) => new Request(`https://example.test${path}`, { headers });

test('rechaza operaciones fuera de la lista blanca', async () => {
  const { deps, provider } = testDeps();
  const res = await handleFootball(get('/api/football?op=http://evil.test'), deps);
  assert.equal(res.status, 404);
  assert.equal(provider.calls.length, 0);
});

test('rechaza parámetros no permitidos o mal formados', async () => {
  const { deps, provider } = testDeps();
  assert.equal((await handleFootball(get('/api/football?op=standings&league=140&season=2024&url=x'), deps)).status, 400);
  assert.equal((await handleFootball(get('/api/football?op=standings&league=abc&season=2024'), deps)).status, 400);
  assert.equal((await handleFootball(get('/api/football?op=standings&league=123456&season=2024'), deps)).status, 400);
  assert.equal((await handleFootball(get('/api/football?op=fixtures-date&date=2026-02-30'), deps)).status, 400);
  assert.equal(provider.calls.length, 0);
});

test('rechaza métodos distintos de GET', async () => {
  const { deps } = testDeps();
  const res = await handleFootball(new Request('https://example.test/api/football?op=countries', { method: 'POST' }), deps);
  assert.equal(res.status, 405);
});

test('una consulta válida devuelve datos y cabeceras de caché del CDN', async () => {
  const { deps } = testDeps();
  const res = await handleFootball(get('/api/football?op=standings&league=140&season=2024'), deps);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('netlify-cdn-cache-control'), /s-maxage=\d+/);
  assert.equal(res.headers.get('access-control-allow-origin'), null); // sin CORS abierto
  const body = await res.json();
  assert.equal(body.ok, true);
});

test('los errores no revelan trazas ni claves', async () => {
  const { deps } = testDeps();
  deps.callProvider = async () => {
    throw new Error('secreto interno test-key');
  };
  const res = await handleFootball(get('/api/football?op=countries'), deps);
  const text = await res.text();
  assert.doesNotMatch(text, /test-key|secreto|stack/);
});

test('live no admite parámetros', async () => {
  const { deps } = testDeps();
  assert.equal((await handleLive(get('/api/live?x=1'), deps)).status, 400);
  assert.equal((await handleLive(get('/api/live'), deps)).status, 200);
});

test('el endpoint de consumo está protegido', async () => {
  const { deps } = testDeps();
  assert.equal((await handleUsage(get('/api/usage'), deps)).status, 401);
  assert.equal((await handleUsage(get('/api/usage', { Authorization: 'Bearer incorrecto' }), deps)).status, 401);
  const ok = await handleUsage(get('/api/usage', { Authorization: 'Bearer admin-token-de-pruebas-123' }), deps);
  assert.equal(ok.status, 200);
  const body = await ok.json();
  assert.equal(body.data.quota.limit, 80);
  assert.doesNotMatch(JSON.stringify(body), /test-key/);
});

test('sin ADMIN_TOKEN el panel queda desactivado', async () => {
  const { deps } = testDeps({}, { ADMIN_TOKEN: '' });
  assert.equal((await handleUsage(get('/api/usage', { Authorization: 'Bearer ' }), deps)).status, 503);
});

test('health no llama al proveedor ni muestra la clave', async () => {
  const { deps, provider } = testDeps();
  const res = await handleHealth(get('/api/health'), deps);
  const text = await res.text();
  assert.equal(provider.calls.length, 0);
  assert.doesNotMatch(text, /test-key/);
});

test('el límite diario nunca supera el límite real del plan', () => {
  assert.equal(loadConfig({ MAX_DAILY_REQUESTS: '500' }).maxDaily, 100);
  assert.equal(loadConfig({ MAX_DAILY_REQUESTS: 'abc' }).maxDaily, 80);
  assert.equal(loadConfig({}).maxDaily, 80);
});

test('la URL base admite el formato del documento (sin https)', () => {
  assert.equal(loadConfig({ API_FOOTBALL_BASE_URL: ' v3.football.api-sports.io' }).baseUrl, 'https://v3.football.api-sports.io');
});

test('las fechas se calculan en Europe/Madrid con horario de verano e invierno', () => {
  // 23:30 UTC del 30 de junio = 01:30 del 1 de julio en Madrid (UTC+2)
  assert.equal(madridDate(new Date('2026-06-30T23:30:00Z')), '2026-07-01');
  // 23:30 UTC del 30 de enero = 00:30 del 31 de enero en Madrid (UTC+1)
  assert.equal(madridDate(new Date('2026-01-30T23:30:00Z')), '2026-01-31');
  // 22:30 UTC del 30 de enero = 23:30 del mismo día en Madrid
  assert.equal(madridDate(new Date('2026-01-30T22:30:00Z')), '2026-01-30');
});

test('los errores de plan se reconocen y se recuerdan 24 h', () => {
  const error = classifyProviderErrors({ plan: 'Free plans do not have access to this season' });
  assert.equal(error.code, 'plan_restricted');
  assert.equal(error.errorTtl, 86400);
});

test('la API Key no aparece en los archivos públicos', () => {
  const files = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (/\.(html|js|css|json|txt)$/.test(name)) files.push(full);
    }
  };
  walk('public');
  for (const file of files) {
    const text = readFileSync(file, 'utf8');
    assert.doesNotMatch(text, /x-apisports-key|x-rapidapi-key|API_FOOTBALL_KEY|RAPIDAPI_KEY|ADMIN_TOKEN=/i, file);
    assert.doesNotMatch(text, /\b[a-f0-9]{32}\b/, `${file}: posible clave`);
    assert.doesNotMatch(text, /api-sports\.io\/(fixtures|leagues|standings)/, `${file}: llamada directa al proveedor`);
  }
});
