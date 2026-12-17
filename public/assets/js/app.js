// Futbolario 90: vistas de la web.

import { api } from './api.js';
import {
  h,
  safeImg,
  loading,
  empty,
  notice,
  dataStatus,
  sectionHead,
  matchList,
  groupByLeague,
  sortByDate,
  selectField,
  statusBadge,
} from './components.js';
import { parseRoute, setQuery, markActive, setupMenu, announce, focusHeading } from './navigation.js';
import {
  todayMadrid,
  addDays,
  isValidYmd,
  formatLongDay,
  formatDateTime,
  formatDate,
  formatTime,
  statusLabel,
  positionLabel,
  countryLabel,
  statLabel,
  roundLabel,
  timeAgo,
  LIVE_STATUSES,
  FINISHED_STATUSES,
} from './format.js';

const app = document.getElementById('app');
const LIVE_REFRESH_MS = 60_000; // como máximo una actualización por minuto

let renderToken = 0;
let cleanupFns = [];

function onCleanup(fn) {
  cleanupFns.push(fn);
}

function runCleanup() {
  for (const fn of cleanupFns) fn();
  cleanupFns = [];
}

/** Repite `fn` cada `ms` solo mientras la pestaña está visible. */
function every(ms, fn) {
  let timer = null;
  const start = () => {
    stop();
    timer = setInterval(() => {
      if (document.visibilityState === 'visible') fn();
    }, ms);
  };
  const stop = () => {
    if (timer) clearInterval(timer);
    timer = null;
  };
  const onVisible = () => (document.visibilityState === 'visible' ? start() : stop());
  document.addEventListener('visibilitychange', onVisible);
  start();
  onCleanup(() => {
    stop();
    document.removeEventListener('visibilitychange', onVisible);
  });
}

// ---------------------------------------------------------------------------
// Catálogo de competiciones (países, competiciones y temporadas verificadas)
// ---------------------------------------------------------------------------

let catalogPromise = null;
function loadCatalog() {
  if (!catalogPromise) {
    catalogPromise = api.competitions().then((res) => {
      if (!res.ok) catalogPromise = null; // reintentar en la próxima vista
      return res;
    });
  }
  return catalogPromise;
}

function catalogData(res) {
  return res?.ok && res.data?.competitions ? res.data : { groups: [], competitions: [] };
}

/** Competición y temporada elegidas en la URL, con valores por defecto. */
function pickSelection(query, catalog) {
  const comps = catalog.competitions;
  const byId = (id) => comps.find((c) => String(c.id) === String(id));
  const comp = byId(query.get('comp')) || comps.find((c) => c.featured) || comps[0] || null;
  let season = Number(query.get('temporada')) || comp?.currentSeason || null;
  if (comp && !comp.seasons.includes(season)) season = comp.currentSeason || comp.seasons[0] || null;
  return { comp, season };
}

/** Filtros País → Competición → Temporada. */
function competitionFilters(catalog, { comp, season }, { withSeason = true, idPrefix = 'f' } = {}) {
  const groups = catalog.groups.filter((g) => catalog.competitions.some((c) => c.group === g.key));
  const group = comp?.group || groups[0]?.key;
  const compsInGroup = catalog.competitions.filter((c) => c.group === group);

  const form = h(
    'form',
    { class: 'filters', 'aria-label': 'Filtros', onsubmit: (e) => e.preventDefault() },
    selectField({
      id: `${idPrefix}-pais`,
      label: 'País o ámbito',
      value: group,
      options: groups.map((g) => ({ value: g.key, label: g.label })),
      onChange: (value) => {
        const first = catalog.competitions.find((c) => c.group === value);
        setQuery({ comp: first?.id, temporada: null });
      },
    }),
    selectField({
      id: `${idPrefix}-comp`,
      label: 'Competición',
      value: comp?.id,
      options: compsInGroup.map((c) => ({ value: c.id, label: c.name })),
      onChange: (value) => setQuery({ comp: value, temporada: null }),
    }),
    withSeason && comp
      ? selectField({
          id: `${idPrefix}-temporada`,
          label: 'Temporada',
          value: season,
          options: comp.seasons.map((y) => ({ value: y, label: seasonLabel(y, comp) })),
          onChange: (value) => setQuery({ temporada: value }),
        })
      : null,
  );

  const frag = document.createDocumentFragment();
  frag.append(form);
  const note = planNotice(catalog, comp);
  if (note) frag.append(note);
  return frag;
}

/** Aviso cuando el plan gratuito no incluye todas las temporadas de la competición. */
function planNotice(catalog, comp) {
  if (!comp?.restricted) return null;
  const range = catalog.plan?.seasons || {};
  const span = range.from && range.to ? ` (temporadas ${range.from} a ${range.to})` : '';
  if (!comp.seasons.length) {
    return notice('warn', 'Competición no incluida en el plan gratuito', `El plan gratuito de API-Football no incluye ninguna temporada de ${comp.name}${span}. Sus partidos actuales sí aparecen en «En directo» y en «Resultados» por fecha.`);
  }
  if (comp.seasons.includes(comp.latestSeason)) return null; // solo faltan temporadas antiguas
  return notice(
    'info',
    'Solo temporadas incluidas en el plan gratuito',
    `El plan gratuito de API-Football no incluye la temporada actual${span}. Los partidos de hoy y los resultados recientes están en «En directo» y en «Resultados» por fecha.`,
  );
}

/** Muestra un aviso en lugar de consultar si la competición no tiene temporadas disponibles. */
function withoutSeason(box, sel) {
  if (sel.season) return false;
  box.replaceChildren(empty(`No hay temporadas disponibles de ${sel.comp?.name || 'esta competición'} en el plan contratado.`));
  return true;
}

function seasonLabel(year, comp) {
  // Ligas y copas de clubes: 2025 = 2025/26. Torneos de un solo año (selecciones, Mundial de Clubes): el año.
  return comp?.group === 'int' && comp.id !== 5 ? String(year) : `${year}/${String(year + 1).slice(2)}`;
}

function catalogError(res) {
  return notice(
    'error',
    'No se pudo cargar la lista de competiciones',
    res?.error?.message || 'Inténtalo de nuevo en unos minutos.',
  );
}

// ---------------------------------------------------------------------------
// Vistas
// ---------------------------------------------------------------------------

async function viewHome(token) {
  const today = todayMadrid();
  const page = h(
    'div',
    {},
    h('h1', {}, 'Fútbol hoy'),
    h('p', { class: 'muted' }, formatLongDay(today)),
  );
  const liveBox = h('section', { 'aria-labelledby': 'h-live' }, loading('Buscando partidos en directo…'));
  const todayBox = h('section', {}, loading());
  const nextBox = h('section', {}, loading());
  const lastBox = h('section', {}, loading());
  const tableBox = h('section', {}, loading());
  const compsBox = h('section', {}, loading());
  page.append(liveBox, todayBox, nextBox, lastBox, tableBox, compsBox);
  show(page, token);

  const catalogRes = await loadCatalog();
  const catalog = catalogData(catalogRes);

  const fill = (box, nodes) => box.replaceChildren(...[nodes].flat(Infinity).filter(Boolean));

  const renderLive = (res) => {
    const items = res.ok ? res.data : [];
    fill(liveBox, [
      h(
        'div',
        { class: 'section-head' },
        h('h2', { id: 'h-live' }, 'En directo'),
        dataStatus(res),
      ),
      sectionHead('', res)[1],
      res.ok
        ? items.length
          ? [matchList(items.slice(0, 6)), items.length > 6 ? h('p', {}, h('a', { href: '#/directo' }, `Ver los ${items.length} partidos en directo`)) : null]
          : empty('Ahora mismo no hay partidos en directo en las competiciones seguidas.')
        : null,
    ]);
  };

  const dayBlock = (box, title, res, emptyText, opts = {}) => {
    const fixtures = res.ok ? sortByDate(res.data, opts.desc ? -1 : 1) : [];
    const groups = groupByLeague(fixtures, catalog);
    fill(box, [
      ...sectionHead(title, res),
      res.ok
        ? groups.length
          ? groups.map((g) => [h('h3', {}, g.name), matchList(g.items, { showLeague: false })])
          : empty(emptyText)
        : null,
    ]);
  };

  const featured = catalog.competitions.find((c) => c.featured);

  const [live, todayRes, tomorrowRes, yesterdayRes, standingsRes] = await Promise.all([
    api.live(),
    api.dateFixtures(today),
    api.dateFixtures(addDays(today, 1)),
    api.dateFixtures(addDays(today, -1)),
    featured?.currentSeason ? api.standings(featured.id, featured.currentSeason) : Promise.resolve(null),
  ]);
  if (token !== renderToken) return;

  renderLive(live);
  dayBlock(todayBox, 'Partidos de hoy', todayRes, 'Hoy no hay partidos en las competiciones seguidas.');
  dayBlock(nextBox, 'Próximos encuentros (mañana)', tomorrowRes, 'Mañana no hay partidos programados.');
  dayBlock(lastBox, 'Últimos resultados (ayer)', yesterdayRes, 'Ayer no hubo partidos.', { desc: true });

  if (featured && standingsRes) {
    const table = standingsRes.ok ? standingsRes.data?.[0]?.league?.standings?.[0] || [] : [];
    fill(tableBox, [
      ...sectionHead(`Clasificación destacada · ${featured.name} ${seasonLabel(featured.currentSeason, featured)}`, standingsRes),
      table.length
        ? [
            standingsTable(table.slice(0, 6), `${featured.name}: seis primeros`),
            h('p', {}, h('a', { href: `#/clasificaciones?comp=${featured.id}` }, 'Ver la clasificación completa')),
          ]
        : standingsRes.ok
          ? empty('Clasificación no disponible.')
          : null,
    ]);
  } else {
    tableBox.replaceChildren();
  }

  fill(compsBox, [
    h('h2', {}, 'Competiciones'),
    catalogRes.ok ? competitionGrid(catalog) : catalogError(catalogRes),
  ]);

  // Actualización del bloque en directo: como máximo una vez por minuto.
  every(LIVE_REFRESH_MS, async () => {
    const res = await api.live();
    if (token === renderToken) renderLive(res);
  });
}

function competitionGrid(catalog) {
  return catalog.groups.map((g) => {
    const comps = catalog.competitions.filter((c) => c.group === g.key);
    if (!comps.length) return null;
    return [
      h('h3', {}, g.label),
      h(
        'ul',
        { class: 'comp-grid' },
        comps.map((c) =>
          h('li', {}, h('a', { class: 'comp-link', href: `#/clasificaciones?comp=${c.id}` }, safeImg(c.logo, '', '', 32), c.name)),
        ),
      ),
    ];
  });
}

async function viewLive(token) {
  const page = h('div', {}, h('h1', {}, 'En directo'));
  const body = h('div', {}, loading('Buscando partidos en directo…'));
  page.append(
    h(
      'p',
      { class: 'muted' },
      'Se actualiza automáticamente como máximo una vez por minuto mientras esta pestaña está abierta. Los datos del servidor se renuevan cada pocos minutos para respetar los límites gratuitos.',
    ),
    body,
  );
  show(page, token);
  const catalog = catalogData(await loadCatalog());

  const render = (res) => {
    if (token !== renderToken) return;
    const items = res.ok ? res.data : [];
    const groups = groupByLeague(items, catalog);
    body.replaceChildren(
      ...[
        dataStatus(res),
        res.ok && res.meta?.updatedAt ? h('p', { class: 'muted' }, `Última actualización de datos: ${formatDateTime(res.meta.updatedAt)}`) : null,
        ...[sectionHead('', res)[1]],
        res.ok
          ? groups.length
            ? groups.map((g) => [h('h2', {}, g.name), matchList(g.items, { showLeague: false })])
            : empty('Ahora mismo no hay partidos en directo en las competiciones seguidas.')
          : null,
      ]
        .flat(Infinity)
        .filter(Boolean),
    );
  };

  render(await api.live());
  every(LIVE_REFRESH_MS, async () => {
    const res = await api.live();
    render(res);
    if (res.ok) announce(`Partidos en directo actualizados: ${res.data.length}.`);
  });
}

async function viewResults(token, route) {
  const q = route.query;
  const page = h('div', {}, h('h1', {}, 'Resultados'));
  show(page.appendChild(loading()) && page, token);

  const catalogRes = await loadCatalog();
  if (token !== renderToken) return;
  const catalog = catalogData(catalogRes);
  page.lastChild.remove();

  const seasonMode = q.get('modo') === 'temporada';

  const modeSwitch = h(
    'div',
    { class: 'btn-group', role: 'group', 'aria-label': 'Tipo de búsqueda' },
    h('a', { class: `btn${seasonMode ? ' btn-secondary' : ''}`, href: '#/resultados', 'aria-current': seasonMode ? null : 'true' }, 'Por fecha'),
    h(
      'a',
      { class: `btn${seasonMode ? '' : ' btn-secondary'}`, href: '#/resultados?modo=temporada', 'aria-current': seasonMode ? 'true' : null },
      'Por competición y temporada',
    ),
  );
  page.append(modeSwitch);

  if (seasonMode) {
    if (!catalogRes.ok) return show(page.appendChild(catalogError(catalogRes)) && page, token);
    const sel = pickSelection(q, catalog);
    page.append(competitionFilters(catalog, sel));
    const box = h('div', {}, loading());
    page.append(box);
    if (withoutSeason(box, sel)) return;
    const res = await api.seasonFixtures(sel.comp.id, sel.season);
    if (token !== renderToken) return;
    const finished = res.ok ? sortByDate(res.data.filter((f) => FINISHED_STATUSES.has(f.fixture.status.short)), -1) : [];
    box.replaceChildren(
      ...[
        ...sectionHead(`${sel.comp.name} ${seasonLabel(sel.season, sel.comp)}`, res),
        res.ok ? (finished.length ? matchList(finished, { showLeague: false, showDate: true }) : empty('No hay resultados en esta temporada.')) : null,
      ].filter(Boolean),
    );
    return;
  }

  // Modo por fecha
  const today = todayMadrid();
  const date = isValidYmd(q.get('fecha')) ? q.get('fecha') : today;
  const group = q.get('pais') || '';
  const compId = q.get('comp') || '';

  const groups = catalog.groups.filter((g) => catalog.competitions.some((c) => c.group === g.key));
  const comps = catalog.competitions.filter((c) => !group || c.group === group);

  const dateInput = h('input', {
    type: 'date',
    id: 'r-fecha',
    value: date,
    onchange: (e) => isValidYmd(e.target.value) && setQuery({ fecha: e.target.value }),
  });

  page.append(
    h(
      'form',
      { class: 'filters', 'aria-label': 'Filtros', onsubmit: (e) => e.preventDefault() },
      h('div', { class: 'field' }, h('label', { for: 'r-fecha' }, 'Fecha'), dateInput),
      h(
        'div',
        { class: 'btn-group' },
        h('a', { class: 'btn btn-secondary', href: hrefWith({ fecha: addDays(date, -1) }) }, '← Día anterior'),
        h('a', { class: 'btn btn-secondary', href: hrefWith({ fecha: today }) }, 'Hoy'),
        h('a', { class: 'btn btn-secondary', href: hrefWith({ fecha: addDays(date, 1) }) }, 'Día siguiente →'),
      ),
      selectField({
        id: 'r-pais',
        label: 'País o ámbito',
        value: group,
        options: [{ value: '', label: 'Todos' }, ...groups.map((g) => ({ value: g.key, label: g.label }))],
        onChange: (v) => setQuery({ pais: v, comp: null }),
      }),
      selectField({
        id: 'r-comp',
        label: 'Competición',
        value: compId,
        options: [{ value: '', label: 'Todas' }, ...comps.map((c) => ({ value: c.id, label: c.name }))],
        onChange: (v) => setQuery({ comp: v }),
      }),
    ),
  );

  const box = h('div', {}, loading());
  page.append(box);
  const res = await api.dateFixtures(date);
  if (token !== renderToken) return;

  let fixtures = res.ok ? res.data : [];
  if (group) {
    const allowed = new Set(catalog.competitions.filter((c) => c.group === group).map((c) => c.id));
    fixtures = fixtures.filter((f) => allowed.has(f.league.id));
  }
  if (compId) fixtures = fixtures.filter((f) => String(f.league.id) === compId);
  const grouped = groupByLeague(sortByDate(fixtures), catalog);

  box.replaceChildren(
    ...[
      ...sectionHead(formatLongDay(date), res),
      res.ok
        ? grouped.length
          ? grouped.map((g) => [h('h3', {}, g.name), matchList(g.items, { showLeague: false })])
          : empty('No hay partidos para esta fecha con los filtros elegidos.')
        : null,
    ]
      .flat(Infinity)
      .filter(Boolean),
  );
}

function hrefWith(updates) {
  const { name, query } = parseRoute();
  for (const [k, v] of Object.entries(updates)) query.set(k, v);
  return `#/${name}?${query}`;
}

async function viewCalendar(token, route) {
  const q = route.query;
  const page = h('div', {}, h('h1', {}, 'Calendario'));
  page.append(loading());
  show(page, token);

  const catalogRes = await loadCatalog();
  if (token !== renderToken) return;
  page.lastChild.remove();
  if (!catalogRes.ok) return page.append(catalogError(catalogRes));
  const catalog = catalogData(catalogRes);
  const sel = pickSelection(q, catalog);
  const vista = q.get('vista') === 'anteriores' ? 'anteriores' : 'proximos';

  page.append(
    competitionFilters(catalog, sel, { idPrefix: 'c' }),
    h(
      'div',
      { class: 'btn-group', role: 'group', 'aria-label': 'Partidos a mostrar' },
      h('a', { class: `btn${vista === 'proximos' ? '' : ' btn-secondary'}`, href: hrefWith({ vista: 'proximos' }), 'aria-current': vista === 'proximos' ? 'true' : null }, 'Próximos partidos'),
      h('a', { class: `btn${vista === 'anteriores' ? '' : ' btn-secondary'}`, href: hrefWith({ vista: 'anteriores' }), 'aria-current': vista === 'anteriores' ? 'true' : null }, 'Partidos anteriores'),
    ),
  );

  const box = h('div', {}, loading());
  page.append(box);
  if (withoutSeason(box, sel)) return;
  const res = await api.seasonFixtures(sel.comp.id, sel.season);
  if (token !== renderToken) return;

  const all = res.ok ? res.data : [];
  const upcoming = sortByDate(all.filter((f) => !FINISHED_STATUSES.has(f.fixture.status.short) && !['CANC', 'ABD'].includes(f.fixture.status.short)));
  const past = sortByDate(all.filter((f) => FINISHED_STATUSES.has(f.fixture.status.short)), -1);
  const list = vista === 'proximos' ? upcoming : past;

  // Navegación por fechas: los partidos se agrupan por día (hora de Madrid).
  const byDay = new Map();
  for (const f of list) {
    const day = todayMadrid(new Date(f.fixture.date));
    if (!byDay.has(day)) byDay.set(day, []);
    byDay.get(day).push(f);
  }
  const days = [...byDay.keys()];
  const pageSize = 7;
  const pageIndex = Math.max(0, Number(q.get('pagina')) || 0);
  const shown = days.slice(pageIndex * pageSize, (pageIndex + 1) * pageSize);

  const pager = days.length > pageSize
    ? h(
        'nav',
        { class: 'btn-group', 'aria-label': 'Navegación por fechas' },
        pageIndex > 0 ? h('a', { class: 'btn btn-secondary', href: hrefWith({ pagina: pageIndex - 1 }) }, '← Fechas anteriores') : null,
        (pageIndex + 1) * pageSize < days.length ? h('a', { class: 'btn btn-secondary', href: hrefWith({ pagina: pageIndex + 1 }) }, 'Fechas siguientes →') : null,
      )
    : null;

  box.replaceChildren(
    ...[
      ...sectionHead(`${sel.comp.name} ${seasonLabel(sel.season, sel.comp)}`, res),
      res.ok
        ? shown.length
          ? [shown.map((d) => [h('h2', {}, formatLongDay(d)), matchList(byDay.get(d), { showLeague: false })]), pager]
          : empty(vista === 'proximos' ? 'No quedan partidos por jugar en esta temporada.' : 'Todavía no hay partidos jugados.')
        : null,
    ]
      .flat(Infinity)
      .filter(Boolean),
  );
}

function standingsTable(rows, caption) {
  const abbr = (short, long) => h('abbr', { title: long }, short);
  return h(
    'div',
    { class: 'table-wrap' },
    h(
      'table',
      {},
      h('caption', {}, caption),
      h(
        'thead',
        {},
        h(
          'tr',
          {},
          h('th', { scope: 'col' }, abbr('Pos', 'Posición')),
          h('th', { scope: 'col', class: 'left' }, 'Equipo'),
          h('th', { scope: 'col' }, abbr('PJ', 'Partidos jugados')),
          h('th', { scope: 'col' }, abbr('G', 'Victorias')),
          h('th', { scope: 'col' }, abbr('E', 'Empates')),
          h('th', { scope: 'col' }, abbr('P', 'Derrotas')),
          h('th', { scope: 'col' }, abbr('GF', 'Goles a favor')),
          h('th', { scope: 'col' }, abbr('GC', 'Goles en contra')),
          h('th', { scope: 'col' }, abbr('DG', 'Diferencia de goles')),
          h('th', { scope: 'col' }, abbr('Pts', 'Puntos')),
        ),
      ),
      h(
        'tbody',
        {},
        rows.map((r) =>
          h(
            'tr',
            {},
            h('td', {}, r.rank),
            h('td', { class: 'team-cell' }, h('a', { href: `#/equipo/${r.team.id}` }, safeImg(r.team.logo), r.team.name)),
            h('td', {}, r.all?.played ?? '—'),
            h('td', {}, r.all?.win ?? '—'),
            h('td', {}, r.all?.draw ?? '—'),
            h('td', {}, r.all?.lose ?? '—'),
            h('td', {}, r.all?.goals?.for ?? '—'),
            h('td', {}, r.all?.goals?.against ?? '—'),
            h('td', {}, r.goalsDiff > 0 ? `+${r.goalsDiff}` : r.goalsDiff ?? '—'),
            h('td', { class: 'points' }, r.points),
          ),
        ),
      ),
    ),
  );
}

async function viewStandings(token, route) {
  const page = h('div', {}, h('h1', {}, 'Clasificaciones'), loading());
  show(page, token);
  const catalogRes = await loadCatalog();
  if (token !== renderToken) return;
  page.lastChild.remove();
  if (!catalogRes.ok) return page.append(catalogError(catalogRes));
  const catalog = catalogData(catalogRes);
  const sel = pickSelection(route.query, catalog);
  page.append(competitionFilters(catalog, sel, { idPrefix: 's' }));

  const box = h('div', {}, loading());
  page.append(box);
  if (withoutSeason(box, sel)) return;
  const res = await api.standings(sel.comp.id, sel.season);
  if (token !== renderToken) return;

  const tables = res.ok ? res.data?.[0]?.league?.standings || [] : [];
  const title = `${sel.comp.name} ${seasonLabel(sel.season, sel.comp)}`;
  box.replaceChildren(
    ...[
      ...sectionHead(title, res),
      res.ok
        ? tables.length
          ? tables.map((rows, i) =>
              h(
                'div',
                { class: 'table-block' },
                standingsTable(rows, tables.length > 1 ? rows[0]?.group || `Grupo ${i + 1}` : title),
              ),
            )
          : empty('Esta competición no tiene clasificación para la temporada elegida (puede ser una copa por eliminatorias).')
        : null,
    ]
      .flat(Infinity)
      .filter(Boolean),
  );
}

async function viewScorers(token, route) {
  const page = h('div', {}, h('h1', {}, 'Goleadores'), loading());
  show(page, token);
  const catalogRes = await loadCatalog();
  if (token !== renderToken) return;
  page.lastChild.remove();
  if (!catalogRes.ok) return page.append(catalogError(catalogRes));
  const catalog = catalogData(catalogRes);
  const sel = pickSelection(route.query, catalog);
  page.append(competitionFilters(catalog, sel, { idPrefix: 'g' }));

  const box = h('div', {}, loading());
  page.append(box);
  if (withoutSeason(box, sel)) return;
  const res = await api.topScorers(sel.comp.id, sel.season);
  if (token !== renderToken) return;

  const rows = res.ok ? res.data : [];
  const title = `Máximos goleadores · ${sel.comp.name} ${seasonLabel(sel.season, sel.comp)}`;
  box.replaceChildren(
    ...[
      ...sectionHead(title, res),
      res.ok
        ? rows.length
          ? h(
              'div',
              { class: 'table-wrap' },
              h(
                'table',
                {},
                h('caption', {}, title),
                h(
                  'thead',
                  {},
                  h(
                    'tr',
                    {},
                    h('th', { scope: 'col' }, 'Pos'),
                    h('th', { scope: 'col', class: 'left' }, 'Jugador'),
                    h('th', { scope: 'col', class: 'left' }, 'Equipo'),
                    h('th', { scope: 'col' }, 'Goles'),
                    h('th', { scope: 'col' }, h('abbr', { title: 'Asistencias' }, 'Asist.')),
                    h('th', { scope: 'col' }, h('abbr', { title: 'Partidos jugados' }, 'PJ')),
                  ),
                ),
                h(
                  'tbody',
                  {},
                  rows.map((r, i) => {
                    const st = r.statistics?.[0] || {};
                    return h(
                      'tr',
                      {},
                      h('td', {}, i + 1),
                      h('td', { class: 'team-cell' }, h('a', { href: `#/jugador/${r.player.id}?temporada=${sel.season}` }, r.player.name)),
                      h('td', { class: 'team-cell' }, st.team ? h('a', { href: `#/equipo/${st.team.id}` }, safeImg(st.team.logo), st.team.name) : '—'),
                      h('td', { class: 'points' }, st.goals?.total ?? 0),
                      h('td', {}, st.goals?.assists ?? 0),
                      h('td', {}, st.games?.appearences ?? '—'),
                    );
                  }),
                ),
              ),
            )
          : empty('No hay datos de goleadores para esta temporada.')
        : null,
    ].filter(Boolean),
  );
}

async function viewMatch(token, route) {
  const id = route.param;
  const page = h('div', {}, h('p', {}, h('a', { href: '#/', onclick: backLink }, '← Volver')), loading());
  show(page, token);

  const render = (res) => {
    if (token !== renderToken) return;
    const f = res.ok ? res.data?.[0] : null;
    if (!f) {
      page.replaceChildren(
        h('h1', {}, 'Detalle del partido'),
        ...[sectionHead('', res)[1]].filter(Boolean),
        res.ok ? empty('No se ha encontrado este partido.') : null,
      );
      return;
    }
    const home = f.teams.home;
    const away = f.teams.away;
    const started = !['NS', 'TBD', 'PST', 'CANC'].includes(f.fixture.status.short);
    const score = started ? `${f.goals.home ?? 0} - ${f.goals.away ?? 0}` : formatTime(f.fixture.date);

    const blocks = [
      h('h1', {}, `${home.name} - ${away.name}`),
      dataStatus(res),
      sectionHead('', res)[1],
      h(
        'section',
        { class: 'card scoreboard', 'aria-label': 'Marcador' },
        h('div', { class: 'team' }, safeImg(home.logo, '', 'crest-lg', 72), h('a', { href: `#/equipo/${home.id}` }, home.name)),
        h(
          'div',
          {},
          h('div', { class: 'big-score' }, score),
          statusBadge(f),
          f.score?.penalty?.home !== null && f.score?.penalty?.home !== undefined
            ? h('p', { class: 'muted' }, `Penaltis: ${f.score.penalty.home} - ${f.score.penalty.away}`)
            : null,
        ),
        h('div', { class: 'team' }, safeImg(away.logo, '', 'crest-lg', 72), h('a', { href: `#/equipo/${away.id}` }, away.name)),
      ),
      h('h2', {}, 'Información del encuentro'),
      h(
        'dl',
        { class: 'facts card' },
        fact('Competición', `${f.league.name}${f.league.round ? ` · ${roundLabel(f.league.round)}` : ''}`),
        fact('Fecha', `${formatDate(f.fixture.date)} · ${formatTime(f.fixture.date)} (hora de Madrid)`),
        fact('Estado', statusLabel(f.fixture.status.short)),
        fact('Estadio', [f.fixture.venue?.name, f.fixture.venue?.city].filter(Boolean).join(', ') || 'No disponible'),
        fact('Árbitro', f.fixture.referee || 'No disponible'),
        f.score?.halftime?.home !== null && f.score?.halftime?.home !== undefined
          ? fact('Descanso', `${f.score.halftime.home} - ${f.score.halftime.away}`)
          : null,
      ),
      eventsSection(f),
      statsSection(f),
      lineupsSection(f),
    ];
    page.replaceChildren(h('p', {}, h('a', { href: '#/', onclick: backLink }, '← Volver')), ...blocks.flat(Infinity).filter(Boolean));
  };

  const res = await api.fixture(id);
  render(res);
  focusHeading(app);

  const short = res.ok ? res.data?.[0]?.fixture?.status?.short : null;
  if (LIVE_STATUSES.has(short)) {
    every(LIVE_REFRESH_MS, async () => render(await api.fixture(id)));
  }
}

function backLink(e) {
  if (history.length > 1) {
    e.preventDefault();
    history.back();
  }
}

function fact(label, value) {
  return h('div', {}, h('dt', {}, label), h('dd', {}, value));
}

function eventsSection(f) {
  const events = f.events || [];
  if (!events.length) return null;
  const icon = (e) => {
    if (e.type === 'Goal') return e.detail === 'Own Goal' ? '⚽ (p.p.)' : e.detail === 'Penalty' ? '⚽ (pen.)' : e.detail === 'Missed Penalty' ? '✕ pen.' : '⚽';
    if (e.type === 'Card') return e.detail === 'Red Card' || e.detail === 'Second Yellow card' ? '🟥' : '🟨';
    if (e.type === 'subst') return '⇄';
    if (e.type === 'Var') return 'VAR';
    return '•';
  };
  const text = (e) => {
    const team = e.team?.name ? ` (${e.team.name})` : '';
    if (e.type === 'Goal') return `Gol de ${e.player?.name || '—'}${team}${e.assist?.name ? `, asistencia de ${e.assist.name}` : ''}`;
    if (e.type === 'Card') return `${e.detail === 'Yellow Card' ? 'Tarjeta amarilla' : 'Tarjeta roja'} a ${e.player?.name || '—'}${team}`;
    if (e.type === 'subst') return `Cambio${team}: entra ${e.assist?.name || '—'}, sale ${e.player?.name || '—'}`;
    if (e.type === 'Var') return `VAR${team}: ${e.detail || ''}`;
    return `${e.type || ''} ${e.detail || ''}${team}`;
  };
  return [
    h('h2', {}, 'Incidencias'),
    h(
      'ol',
      { class: 'events card' },
      events.map((e) =>
        h(
          'li',
          {},
          h('span', { class: 'minute' }, `${e.time?.elapsed ?? ''}${e.time?.extra ? `+${e.time.extra}` : ''}'`),
          h('span', { 'aria-hidden': 'true' }, icon(e)),
          h('span', {}, text(e)),
        ),
      ),
    ),
  ];
}

function statsSection(f) {
  const stats = f.statistics || [];
  if (stats.length < 2) return null;
  const [home, away] = stats;
  const awayMap = new Map((away.statistics || []).map((s) => [s.type, s.value]));
  return [
    h('h2', {}, 'Estadísticas'),
    h(
      'div',
      { class: 'card' },
      h(
        'div',
        { class: 'stat-row muted' },
        h('span', { class: 'val' }, home.team?.name?.slice(0, 3).toUpperCase() || 'LOC'),
        h('span', { class: 'label' }, ''),
        h('span', { class: 'val' }, away.team?.name?.slice(0, 3).toUpperCase() || 'VIS'),
      ),
      (home.statistics || []).map((s) =>
        h(
          'div',
          { class: 'stat-row' },
          h('span', { class: 'val' }, s.value ?? 0),
          h('span', { class: 'label' }, statLabel(s.type)),
          h('span', { class: 'val' }, awayMap.get(s.type) ?? 0),
        ),
      ),
    ),
  ];
}

function lineupsSection(f) {
  const lineups = f.lineups || [];
  if (!lineups.length) return null;
  const list = (players) =>
    h(
      'ul',
      {},
      (players || []).map((p) =>
        h(
          'li',
          {},
          h('span', { class: 'num' }, p.player?.number ?? ''),
          p.player?.id ? h('a', { href: `#/jugador/${p.player.id}?temporada=${f.league.season}` }, p.player.name) : p.player?.name || '—',
          p.player?.pos ? h('span', { class: 'muted' }, ` · ${positionLabel(p.player.pos)}`) : null,
        ),
      ),
    );
  return [
    h('h2', {}, 'Alineaciones'),
    h(
      'div',
      { class: 'grid' },
      lineups.map((l) =>
        h(
          'section',
          { class: 'card lineup', 'aria-label': `Alineación de ${l.team?.name}` },
          h('h3', {}, l.team?.name, l.formation ? h('span', { class: 'muted' }, ` · ${l.formation}`) : null),
          h('h4', {}, 'Titulares'),
          list(l.startXI),
          l.substitutes?.length ? [h('h4', {}, 'Suplentes'), list(l.substitutes)] : null,
          l.coach?.name ? h('p', { class: 'muted' }, `Entrenador: ${l.coach.name}`) : null,
        ),
      ),
    ),
  ];
}

async function viewTeam(token, route) {
  const id = route.param;
  const page = h('div', {}, loading());
  show(page, token);

  const [teamRes, squadRes, catalogRes] = await Promise.all([api.team(id), api.squad(id), loadCatalog()]);
  if (token !== renderToken) return;
  const info = teamRes.ok ? teamRes.data?.[0] : null;
  const season = Math.max(...catalogData(catalogRes).competitions.map((c) => c.currentSeason || 0), 0) || new Date().getFullYear();

  const blocks = [];
  if (info) {
    const t = info.team;
    const v = info.venue || {};
    blocks.push(
      h('div', { class: 'profile' }, safeImg(t.logo, '', 'crest-lg', 72), h('div', {}, h('h1', {}, t.name), dataStatus(teamRes))),
      sectionHead('', teamRes)[1],
      h(
        'dl',
        { class: 'facts card' },
        fact('País', countryLabel(t.country)),
        fact('Fundación', t.founded || '—'),
        fact('Estadio', v.name || '—'),
        fact('Ciudad', v.city || '—'),
        fact('Capacidad', v.capacity ? v.capacity.toLocaleString('es-ES') : '—'),
      ),
    );
  } else {
    blocks.push(h('h1', {}, 'Equipo'), sectionHead('', teamRes)[1], teamRes.ok ? empty('Equipo no encontrado.') : null);
  }

  const players = squadRes.ok ? squadRes.data?.[0]?.players || [] : [];
  const order = ['Goalkeeper', 'Defender', 'Midfielder', 'Attacker'];
  blocks.push(...sectionHead('Plantilla', squadRes));
  if (players.length) {
    for (const pos of order) {
      const group = players.filter((p) => p.position === pos);
      if (!group.length) continue;
      blocks.push(
        h('h3', {}, `${positionLabel(pos)}s`.replace('Delanteros', 'Delanteros')),
        h(
          'ul',
          { class: 'comp-grid' },
          group.map((p) =>
            h(
              'li',
              {},
              h(
                'a',
                { class: 'comp-link', href: `#/jugador/${p.id}?temporada=${season}` },
                safeImg(p.photo, '', 'crest', 32),
                h('span', {}, p.number ? `${p.number}. ` : '', p.name, p.age ? h('span', { class: 'muted' }, ` · ${p.age} años`) : null),
              ),
            ),
          ),
        ),
      );
    }
  } else if (squadRes.ok) {
    blocks.push(empty('Plantilla no disponible.'));
  }

  page.replaceChildren(...blocks.flat(Infinity).filter(Boolean));
  focusHeading(app);
}

async function viewPlayer(token, route) {
  const id = route.param;
  const catalog = catalogData(await loadCatalog());
  const plan = catalog.plan?.seasons || {};
  const latest = plan.to || Math.max(...catalog.competitions.map((c) => c.currentSeason || 0), 0) || new Date().getFullYear();
  const earliest = plan.from || latest - 4;
  let season = Number(route.query.get('temporada')) || latest;
  // Fuera del plan (p. ej. enlace desde un partido de la temporada actual): última temporada disponible.
  if (season < earliest || season > latest) season = latest;

  const page = h('div', {}, loading());
  show(page, token);
  const res = await api.player(id, season);
  if (token !== renderToken) return;

  const item = res.ok ? res.data?.[0] : null;
  const seasons = Array.from({ length: Math.min(5, latest - earliest + 1) }, (_, i) => latest - i);
  const seasonPicker = h(
    'form',
    { class: 'filters', onsubmit: (e) => e.preventDefault() },
    selectField({
      id: 'p-temporada',
      label: 'Temporada',
      value: season,
      options: seasons.map((y) => ({ value: y, label: `${y}/${String(y + 1).slice(2)}` })),
      onChange: (v) => setQuery({ temporada: v }),
    }),
  );

  if (!item) {
    page.replaceChildren(
      ...[h('h1', {}, 'Jugador'), seasonPicker, sectionHead('', res)[1], res.ok ? empty('No hay datos de este jugador en la temporada elegida.') : null].filter(Boolean),
    );
    focusHeading(app);
    return;
  }

  const p = item.player;
  const stats = item.statistics || [];
  const profile = h(
    'div',
    { class: 'profile' },
    safeImg(p.photo, `Fotografía de ${p.name}`, 'photo', 120),
    h(
      'div',
      {},
      h('h1', {}, p.name),
      dataStatus(res),
      h(
        'dl',
        { class: 'facts' },
        fact('Nombre completo', [p.firstname, p.lastname].filter(Boolean).join(' ') || p.name),
        fact('Nacionalidad', countryLabel(p.nationality)),
        fact('Edad', p.age ? `${p.age} años` : '—'),
        fact('Posición', positionLabel(stats[0]?.games?.position)),
        fact('Equipo', stats[0]?.team?.name || '—'),
      ),
    ),
  );

  const table = stats.length
    ? h(
        'div',
        { class: 'table-wrap' },
        h(
          'table',
          {},
          h('caption', {}, `Estadísticas ${season}/${String(season + 1).slice(2)}`),
          h(
            'thead',
            {},
            h(
              'tr',
              {},
              h('th', { scope: 'col', class: 'left' }, 'Competición'),
              h('th', { scope: 'col', class: 'left' }, 'Equipo'),
              h('th', { scope: 'col' }, h('abbr', { title: 'Partidos jugados' }, 'PJ')),
              h('th', { scope: 'col' }, 'Minutos'),
              h('th', { scope: 'col' }, 'Goles'),
              h('th', { scope: 'col' }, h('abbr', { title: 'Asistencias' }, 'Asist.')),
              h('th', { scope: 'col' }, h('abbr', { title: 'Tarjetas amarillas' }, 'TA')),
              h('th', { scope: 'col' }, h('abbr', { title: 'Tarjetas rojas' }, 'TR')),
            ),
          ),
          h(
            'tbody',
            {},
            stats.map((s) =>
              h(
                'tr',
                {},
                h('td', { class: 'team-cell' }, s.league?.name || '—'),
                h('td', { class: 'team-cell' }, s.team ? h('a', { href: `#/equipo/${s.team.id}` }, safeImg(s.team.logo), s.team.name) : '—'),
                h('td', {}, s.games?.appearences ?? 0),
                h('td', {}, s.games?.minutes ?? 0),
                h('td', { class: 'points' }, s.goals?.total ?? 0),
                h('td', {}, s.goals?.assists ?? 0),
                h('td', {}, s.cards?.yellow ?? 0),
                h('td', {}, s.cards?.red ?? 0),
              ),
            ),
          ),
        ),
      )
    : empty('Sin estadísticas para esta temporada.');

  page.replaceChildren(...[profile, sectionHead('', res)[1], seasonPicker, table].filter(Boolean));
  focusHeading(app);
}

function viewNotFound(token) {
  show(h('div', {}, h('h1', {}, 'Página no encontrada'), h('p', {}, h('a', { href: '#/' }, 'Volver al inicio'))), token);
}

// ---------------------------------------------------------------------------
// Arranque y enrutado
// ---------------------------------------------------------------------------

const TITLES = {
  inicio: 'Inicio',
  directo: 'En directo',
  resultados: 'Resultados',
  calendario: 'Calendario',
  clasificaciones: 'Clasificaciones',
  goleadores: 'Goleadores',
  partido: 'Partido',
  equipo: 'Equipo',
  jugador: 'Jugador',
};

const VIEWS = {
  inicio: viewHome,
  directo: viewLive,
  resultados: viewResults,
  calendario: viewCalendar,
  clasificaciones: viewStandings,
  goleadores: viewScorers,
  partido: viewMatch,
  equipo: viewTeam,
  jugador: viewPlayer,
};

function show(node, token) {
  if (token !== renderToken) return;
  app.replaceChildren(node);
  app.setAttribute('aria-busy', 'false');
}

async function router() {
  runCleanup();
  const token = ++renderToken;
  const route = parseRoute();
  const view = VIEWS[route.name];
  markActive(route.name);
  document.title = `${TITLES[route.name] || 'Página no encontrada'} · Futbolario 90`;
  app.setAttribute('aria-busy', 'true');

  if ((route.name === 'partido' || route.name === 'equipo' || route.name === 'jugador') && !/^\d{1,9}$/.test(route.param)) {
    return viewNotFound(token);
  }
  if (!view) return viewNotFound(token);

  try {
    await view(token, route);
  } catch (error) {
    console.error(error);
    show(
      h('div', {}, h('h1', {}, 'Algo ha fallado'), notice('error', 'No se pudo mostrar esta sección', 'Recarga la página o inténtalo más tarde.')),
      token,
    );
  }
  if (token === renderToken) {
    app.setAttribute('aria-busy', 'false');
    if (!['partido', 'equipo', 'jugador'].includes(route.name)) focusHeading(app);
    announce(`${TITLES[route.name] || ''} cargado`);
  }
}

setupMenu();
window.addEventListener('hashchange', () => {
  window.scrollTo({ top: 0 });
  router();
});
router();
