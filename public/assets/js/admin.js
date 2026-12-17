// Panel de consumo (solo lectura). Necesita el ADMIN_TOKEN configurado en Netlify.

import { api } from './api.js';
import { h, notice } from './components.js';
import { formatDateTime, timeAgo } from './format.js';

const KEY = 'futbolario90-admin-token';
const panel = document.getElementById('panel');
const form = document.getElementById('login');
const input = document.getElementById('token');

function kpi(label, value, extra) {
  return h('div', { class: 'card kpi' }, h('div', { class: 'muted' }, label), h('div', { class: 'value' }, value), extra ? h('div', { class: 'muted' }, extra) : null);
}

function render(body) {
  if (!body.ok) {
    panel.replaceChildren(notice('error', 'No se pudo consultar el consumo', body.error?.message || 'Error desconocido.'));
    return;
  }
  const d = body.data;
  const q = d.quota;
  if (!q) {
    panel.replaceChildren(notice('error', 'Netlify Blobs no responde', 'Mientras no responda, no se hacen llamadas a API-Football.'));
    return;
  }

  const level = q.used >= q.limit ? 'danger' : q.used >= 65 ? 'warn' : 'ok';
  const alerts = [];
  if (d.alerts.limitReached) {
    alerts.push(notice('error', `Límite diario alcanzado (${q.limit})`, 'No se harán más llamadas hasta el reinicio. La web muestra datos guardados.'));
  } else if (d.alerts.reached.length) {
    const top = Math.max(...d.alerts.reached);
    alerts.push(notice('warn', `Aviso: se han superado ${top} llamadas hoy`, `Quedan ${q.remaining} llamadas hasta el límite de ${q.limit}.`));
  }

  const meter = h(
    'div',
    {
      class: 'meter',
      role: 'meter',
      'aria-valuemin': 0,
      'aria-valuemax': q.limit,
      'aria-valuenow': q.used,
      'aria-label': `Consumo diario: ${q.used} de ${q.limit}`,
      dataset: { level },
    },
    h('span', {}),
  );
  meter.firstChild.style.width = `${Math.min(100, q.percent)}%`; // propiedad CSSOM: permitida por la CSP

  const calls = q.calls || [];
  panel.replaceChildren(
    ...alerts,
    h('h2', {}, `Consumo de hoy (${q.date}, UTC)`),
    meter,
    h('p', { class: 'muted' }, `${q.percent}% de la cuota interna utilizada · reinicio ${formatDateTime(q.resetAt)}`),
    h(
      'div',
      { class: 'kpis' },
      kpi('Llamadas hoy', q.used, `de ${q.limit}`),
      kpi('Restantes', q.remaining),
      kpi('Último minuto', q.minuteUsed, `límite ${q.minuteLimit}/min`),
      kpi('Directo hoy', q.live, `límite ${q.liveLimit}`),
      kpi('Respuestas desde caché', d.cache.hitsToday ?? '—', 'aproximado'),
      kpi('Netlify Blobs', d.blobs.ok ? 'Operativo' : 'Sin conexión'),
      kpi('API-Football', d.provider.label, q.lastCall?.providerRemaining != null ? `quedan ${q.lastCall.providerRemaining} en la cuenta` : null),
      kpi('Última llamada', q.lastCall ? timeAgo(q.lastCall.at) : '—', q.lastCall ? q.lastCall.op : null),
    ),
    h('p', { class: 'muted' }, `Avisos configurados en: ${d.alerts.thresholds.join(', ')} llamadas. Caché ${d.cache.enabled ? 'activada' : 'DESACTIVADA'}.`),
    h('h2', {}, 'Últimas llamadas al proveedor'),
    calls.length
      ? h(
          'div',
          { class: 'table-wrap' },
          h(
            'table',
            {},
            h('caption', {}, 'Llamadas reales a API-Football (más recientes primero)'),
            h('thead', {}, h('tr', {}, ['Hora', 'Operación', 'Resultado', 'Duración'].map((t) => h('th', { scope: 'col' }, t)))),
            h(
              'tbody',
              {},
              calls.map((c) =>
                h('tr', {}, h('td', {}, formatDateTime(c.at)), h('td', {}, c.op), h('td', {}, c.ok ? 'Correcta' : `Error: ${c.code}`), h('td', {}, c.ms != null ? `${c.ms} ms` : '—')),
              ),
            ),
          ),
        )
      : h('p', { class: 'empty' }, 'Hoy no se ha llamado al proveedor.'),
  );
}

async function load(token) {
  panel.replaceChildren(h('p', { class: 'loading', role: 'status' }, 'Consultando…'));
  const body = await api.usage(token);
  if (!body.ok && body.error?.code === 'unauthorized') sessionStorage.removeItem(KEY);
  render(body);
}

form.addEventListener('submit', (e) => {
  e.preventDefault();
  const token = input.value.trim();
  if (token.length < 16) return;
  sessionStorage.setItem(KEY, token);
  input.value = '';
  load(token);
});

document.getElementById('logout').addEventListener('click', () => {
  sessionStorage.removeItem(KEY);
  panel.replaceChildren(notice('info', 'Token olvidado', 'Introdúcelo de nuevo para consultar el consumo.'));
});

const saved = sessionStorage.getItem(KEY);
if (saved) load(saved);
