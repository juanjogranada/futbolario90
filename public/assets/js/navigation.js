// Enrutado por hash (#/ruta/param?filtros) y menú accesible.

/** Lee la ruta actual: { name, param, query }. */
export function parseRoute(hash = location.hash) {
  const raw = hash.replace(/^#\/?/, '');
  const [path, qs = ''] = raw.split('?');
  const [name = '', param = ''] = path.split('/').filter(Boolean);
  return { name: name || 'inicio', param: decodeURIComponent(param), query: new URLSearchParams(qs) };
}

/** Cambia los filtros de la ruta actual sin perder la sección. */
export function setQuery(updates) {
  const { name, param, query } = parseRoute();
  for (const [k, v] of Object.entries(updates)) {
    if (v === null || v === undefined || v === '') query.delete(k);
    else query.set(k, v);
  }
  const path = name === 'inicio' ? '' : `${name}${param ? `/${encodeURIComponent(param)}` : ''}`;
  const qs = query.toString();
  location.hash = `#/${path}${qs ? `?${qs}` : ''}`;
}

const SECTION_FOR = {
  inicio: 'inicio',
  directo: 'directo',
  resultados: 'resultados',
  calendario: 'calendario',
  clasificaciones: 'clasificaciones',
  goleadores: 'goleadores',
};

export function markActive(routeName) {
  const active = SECTION_FOR[routeName];
  for (const link of document.querySelectorAll('.main-nav a[data-route]')) {
    if (link.dataset.route === active) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
}

export function setupMenu() {
  const toggle = document.querySelector('.nav-toggle');
  const nav = document.getElementById('menu-principal');
  if (!toggle || !nav) return;

  const close = () => {
    nav.classList.remove('is-open');
    toggle.setAttribute('aria-expanded', 'false');
  };

  toggle.addEventListener('click', () => {
    const open = !nav.classList.contains('is-open');
    nav.classList.toggle('is-open', open);
    toggle.setAttribute('aria-expanded', String(open));
    if (open) nav.querySelector('a')?.focus();
  });

  nav.addEventListener('click', (e) => {
    if (e.target.closest('a')) close();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && nav.classList.contains('is-open')) {
      close();
      toggle.focus();
    }
  });
}

/** Anuncia cambios a lectores de pantalla y mueve el foco al título. */
export function announce(text) {
  const region = document.getElementById('anuncio');
  if (!region) return;
  region.textContent = '';
  setTimeout(() => {
    region.textContent = text;
  }, 50);
}

export function focusHeading(container) {
  const heading = container.querySelector('h1');
  if (heading) {
    heading.setAttribute('tabindex', '-1');
    heading.focus({ preventScroll: true });
  }
}
