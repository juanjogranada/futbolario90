// Competiciones que ofrece la web (configuración centralizada).
//
// Los identificadores son los publicados por API-Football. No se dan por buenos:
// la operación "competitions" descarga /leagues (1 llamada, caché de 7 días) y
// solo muestra las competiciones cuyo id existe realmente en la API, con las
// temporadas que la API declara. Si un id no aparece, la competición se oculta.

export const COUNTRY_GROUPS = [
  { key: 'es', label: 'España' },
  { key: 'en', label: 'Inglaterra' },
  { key: 'de', label: 'Alemania' },
  { key: 'fr', label: 'Francia' },
  { key: 'it', label: 'Italia' },
  { key: 'eu', label: 'Europa' },
  { key: 'int', label: 'Internacional' },
];

export const COMPETITIONS = [
  // España
  { id: 140, name: 'LaLiga', group: 'es', featured: true },
  { id: 141, name: 'Segunda División', group: 'es' },
  { id: 143, name: 'Copa del Rey', group: 'es' },
  { id: 556, name: 'Supercopa de España', group: 'es' },
  // Inglaterra
  { id: 39, name: 'Premier League', group: 'en', featured: true },
  { id: 40, name: 'Championship', group: 'en' },
  { id: 45, name: 'FA Cup', group: 'en' },
  { id: 48, name: 'EFL Cup', group: 'en' },
  // Alemania
  { id: 78, name: 'Bundesliga', group: 'de', featured: true },
  { id: 79, name: '2. Bundesliga', group: 'de' },
  { id: 81, name: 'DFB Pokal', group: 'de' },
  // Francia
  { id: 61, name: 'Ligue 1', group: 'fr' },
  { id: 62, name: 'Ligue 2', group: 'fr' },
  { id: 66, name: 'Coupe de France', group: 'fr' },
  // Italia
  { id: 135, name: 'Serie A', group: 'it', featured: true },
  { id: 136, name: 'Serie B', group: 'it' },
  { id: 137, name: 'Coppa Italia', group: 'it' },
  // Europa
  { id: 2, name: 'UEFA Champions League', group: 'eu' },
  { id: 3, name: 'UEFA Europa League', group: 'eu' },
  { id: 848, name: 'UEFA Conference League', group: 'eu' },
  { id: 531, name: 'Supercopa de Europa', group: 'eu' },
  // Internacional
  { id: 1, name: 'Copa Mundial', group: 'int' },
  { id: 4, name: 'Eurocopa', group: 'int' },
  { id: 15, name: 'Mundial de Clubes', group: 'int' },
  { id: 9, name: 'Copa América', group: 'int' },
  { id: 5, name: 'UEFA Nations League', group: 'int' },
];

export const COMPETITION_IDS = new Set(COMPETITIONS.map((c) => c.id));

/**
 * Reduce la respuesta completa de /leagues a las competiciones configuradas.
 * Se ejecuta antes de guardar en caché para no almacenar ~1.000 ligas.
 */
export function buildCatalog(leaguesResponse) {
  const byId = new Map();
  for (const item of Array.isArray(leaguesResponse) ? leaguesResponse : []) {
    if (item?.league?.id) byId.set(item.league.id, item);
  }

  const competitions = [];
  for (const conf of COMPETITIONS) {
    const item = byId.get(conf.id);
    if (!item) continue; // id no verificado en la API: no se muestra
    const seasons = (item.seasons || [])
      .map((s) => ({ year: s.year, current: Boolean(s.current), start: s.start, end: s.end }))
      .filter((s) => Number.isInteger(s.year))
      .sort((a, b) => b.year - a.year);
    const current = seasons.find((s) => s.current) || seasons[0] || null;
    competitions.push({
      id: conf.id,
      name: conf.name,
      apiName: item.league.name,
      type: item.league.type,
      logo: item.league.logo,
      group: conf.group,
      country: item.country?.name || null,
      flag: item.country?.flag || null,
      featured: Boolean(conf.featured),
      seasons: seasons.map((s) => s.year),
      currentSeason: current ? current.year : null,
    });
  }

  return { groups: COUNTRY_GROUPS, competitions };
}

/** Deja solo los partidos de las competiciones configuradas. */
export function filterConfiguredFixtures(fixtures) {
  return (Array.isArray(fixtures) ? fixtures : []).filter((f) => COMPETITION_IDS.has(f?.league?.id));
}
