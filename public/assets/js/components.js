// Componentes de interfaz. Todo el texto se inserta como texto (nunca como HTML)
// para que ningún dato externo pueda inyectar código.

import {
  formatTime,
  formatDate,
  timeAgo,
  statusLabel,
  roundLabel,
  LIVE_STATUSES,
  FINISHED_STATUSES,
} from './format.js';

/** Crea un elemento: h('a', { href: '#/' }, 'texto', otroNodo). */
export function h(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key === 'dataset') Object.assign(node.dataset, value);
    else if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2), value);
    else if (key === 'text') node.textContent = value;
    else node.setAttribute(key, value === true ? '' : String(value));
  }
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

/** Solo se aceptan imágenes servidas por el CDN de API-Football. */
export function safeImg(src, alt = '', cls = 'crest', size = 24) {
  if (typeof src !== 'string' || !/^https:\/\/media\.api-sports\.io\//.test(src)) return null;
  return h('img', { src, alt, class: cls, width: size, height: size, loading: 'lazy', decoding: 'async' });
}

export function loading(text = 'Cargando datos…') {
  return h('p', { class: 'loading', role: 'status' }, text);
}

export function empty(text) {
  return h('p', { class: 'empty' }, text);
}

export function notice(kind, title, text) {
  return h(
    'div',
    { class: `notice notice-${kind}`, role: kind === 'error' ? 'alert' : 'status' },
    h('div', {}, h('strong', {}, title), text ? h('span', {}, text) : null),
  );
}

/**
 * Indicador del estado de los datos. Distingue, con texto y símbolo
 * (no solo color): actualizado, caché, antiguo y no disponible.
 */
export function dataStatus(result) {
  const meta = result?.meta || {};
  let state;
  let label;
  if (!result?.ok) {
    state = 'error';
    label = 'Datos no disponibles';
  } else if (meta.stale) {
    state = 'stale';
    label = `Datos antiguos · actualizados ${timeAgo(meta.updatedAt)}`;
  } else if (meta.source === 'provider') {
    state = 'fresh';
    label = 'Datos recién actualizados';
  } else {
    state = 'cache';
    label = `Datos en caché · actualizados ${timeAgo(meta.updatedAt)}`;
  }
  return h('p', { class: 'data-status', dataset: { state } }, label);
}

/** Aviso asociado a un resultado (cuota, error, datos antiguos). */
export function resultNotice(result) {
  if (!result) return null;
  if (!result.ok) {
    const code = result.error?.code;
    if (code === 'plan_restricted') {
      return notice('warn', 'Temporada no disponible', `${result.error.message} Prueba con otra temporada.`);
    }
    if (['daily_limit', 'minute_limit', 'live_limit'].includes(code)) {
      return notice('warn', 'Límite temporal de consultas alcanzado', result.error.message);
    }
    return notice('error', 'No se pudieron cargar los datos', result.error?.message || 'Inténtalo de nuevo más tarde.');
  }
  if (result.meta?.stale) {
    return notice('warn', 'Mostrando datos guardados', result.meta.notice || 'No se han podido actualizar los datos.');
  }
  return null;
}

/** Cabecera de sección con título, estado de los datos y aviso. */
export function sectionHead(title, result, level = 'h2') {
  return [
    h('div', { class: 'section-head' }, h(level, {}, title), result ? dataStatus(result) : null),
    resultNotice(result),
  ];
}

export function statusBadge(fixture) {
  const short = fixture?.fixture?.status?.short;
  const elapsed = fixture?.fixture?.status?.elapsed;
  const extra = fixture?.fixture?.status?.extra;
  if (LIVE_STATUSES.has(short)) {
    const minute = short === 'HT' ? 'Descanso' : elapsed ? `${elapsed}${extra ? `+${extra}` : ''}'` : 'En juego';
    return h('span', { class: 'badge badge-live' }, h('span', { class: 'visually-hidden' }, 'En directo, '), minute);
  }
  if (FINISHED_STATUSES.has(short)) return h('span', { class: 'badge badge-finished' }, statusLabel(short));
  if (short === 'NS' || short === 'TBD') return h('span', { class: 'badge' }, formatTime(fixture.fixture.date));
  return h('span', { class: 'badge' }, statusLabel(short));
}

function scoreValue(value) {
  return value === null || value === undefined ? '–' : String(value);
}

/** Tarjeta de partido enlazada al detalle. */
export function matchCard(f, { showLeague = true, showDate = false } = {}) {
  const home = f.teams?.home || {};
  const away = f.teams?.away || {};
  const started = !['NS', 'TBD', 'PST', 'CANC'].includes(f.fixture?.status?.short);
  const hs = started ? scoreValue(f.goals?.home) : '';
  const as = started ? scoreValue(f.goals?.away) : '';
  const srLabel = `${home.name || 'Local'} ${hs} contra ${away.name || 'Visitante'} ${as}. ${statusLabel(f.fixture?.status?.short)}. ${formatDate(f.fixture?.date)} a las ${formatTime(f.fixture?.date)}.`;

  const metaLeft = [showLeague ? f.league?.name : null, roundLabel(f.league?.round)].filter(Boolean).join(' · ');

  return h(
    'li',
    {},
    h(
      'a',
      { class: 'match-card', href: `#/partido/${f.fixture?.id}`, 'aria-label': srLabel },
      h(
        'div',
        { class: 'match-meta', 'aria-hidden': 'true' },
        h('span', {}, showDate ? `${formatDate(f.fixture?.date)} · ${formatTime(f.fixture?.date)}` : metaLeft || '\u00a0'),
        statusBadge(f),
      ),
      h(
        'div',
        { class: 'match-teams', 'aria-hidden': 'true' },
        h('div', { class: `team-line${away.winner ? ' muted' : ''}` }, safeImg(home.logo), h('span', {}, home.name || '—')),
        h('div', { class: 'score' }, hs),
        h('div', { class: `team-line${home.winner ? ' muted' : ''}` }, safeImg(away.logo), h('span', {}, away.name || '—')),
        h('div', { class: 'score' }, as),
      ),
    ),
  );
}

export function matchList(fixtures, opts) {
  return h('ul', { class: 'match-list' }, fixtures.map((f) => matchCard(f, opts)));
}

/** Agrupa partidos por competición manteniendo el orden de la configuración. */
export function groupByLeague(fixtures, catalog) {
  const order = new Map((catalog?.competitions || []).map((c, i) => [c.id, i]));
  const names = new Map((catalog?.competitions || []).map((c) => [c.id, c.name]));
  const groups = new Map();
  for (const f of fixtures) {
    const id = f.league?.id;
    if (!groups.has(id)) groups.set(id, { id, name: names.get(id) || f.league?.name, logo: f.league?.logo, items: [] });
    groups.get(id).items.push(f);
  }
  return [...groups.values()].sort((a, b) => (order.get(a.id) ?? 999) - (order.get(b.id) ?? 999));
}

export function sortByDate(fixtures, dir = 1) {
  return [...fixtures].sort((a, b) => dir * (a.fixture.timestamp - b.fixture.timestamp));
}

/** Selector accesible con etiqueta. */
export function selectField({ id, label, options, value, onChange, disabled = false }) {
  const select = h(
    'select',
    { id, disabled, onchange: (e) => onChange(e.target.value) },
    options.map((o) => h('option', { value: o.value, selected: String(o.value) === String(value) }, o.label)),
  );
  return h('div', { class: 'field' }, h('label', { for: id }, label), select);
}
