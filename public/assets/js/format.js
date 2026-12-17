// Formatos en español y zona horaria Europe/Madrid (gestiona verano/invierno).

export const TZ = 'Europe/Madrid';

const timeFmt = new Intl.DateTimeFormat('es-ES', { timeZone: TZ, hour: '2-digit', minute: '2-digit' });
const dateFmt = new Intl.DateTimeFormat('es-ES', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short' });
const longDateFmt = new Intl.DateTimeFormat('es-ES', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const dateTimeFmt = new Intl.DateTimeFormat('es-ES', { timeZone: TZ, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const isoFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });

export const formatTime = (iso) => (iso ? timeFmt.format(new Date(iso)) : '—');
export const formatDate = (iso) => (iso ? dateFmt.format(new Date(iso)) : '—');
export const formatDateTime = (iso) => (iso ? dateTimeFmt.format(new Date(iso)) : '—');

/** "lunes, 3 de marzo de 2026" a partir de AAAA-MM-DD (fecha de Madrid). */
export function formatLongDay(ymd) {
  return longDateFmt.format(new Date(`${ymd}T12:00:00Z`));
}

/** Fecha de hoy en Madrid (AAAA-MM-DD). */
export function todayMadrid(date = new Date()) {
  return isoFmt.format(date);
}

export function addDays(ymd, days) {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function isValidYmd(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T12:00:00Z`));
}

/** Tiempo relativo breve: "hace 3 min". */
export function timeAgo(iso) {
  if (!iso) return '—';
  const diff = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (diff < 1) return 'hace menos de 1 min';
  if (diff < 60) return `hace ${diff} min`;
  const h = Math.round(diff / 60);
  if (h < 48) return `hace ${h} h`;
  return `el ${formatDateTime(iso)}`;
}

const STATUS = {
  TBD: 'Por confirmar',
  NS: 'Sin empezar',
  '1H': 'Primera parte',
  HT: 'Descanso',
  '2H': 'Segunda parte',
  ET: 'Prórroga',
  BT: 'Descanso prórroga',
  P: 'Penaltis',
  SUSP: 'Suspendido',
  INT: 'Interrumpido',
  FT: 'Finalizado',
  AET: 'Final (prórroga)',
  PEN: 'Final (penaltis)',
  PST: 'Aplazado',
  CANC: 'Cancelado',
  ABD: 'Abandonado',
  AWD: 'Victoria administrativa',
  WO: 'Incomparecencia',
  LIVE: 'En juego',
};

export const LIVE_STATUSES = new Set(['1H', 'HT', '2H', 'ET', 'BT', 'P', 'SUSP', 'INT', 'LIVE']);
export const FINISHED_STATUSES = new Set(['FT', 'AET', 'PEN', 'AWD', 'WO']);

export const statusLabel = (short) => STATUS[short] || short || '—';

const POSITIONS = {
  Goalkeeper: 'Portero',
  Defender: 'Defensa',
  Midfielder: 'Centrocampista',
  Attacker: 'Delantero',
  G: 'Portero',
  D: 'Defensa',
  M: 'Centrocampista',
  F: 'Delantero',
};

export const positionLabel = (p) => POSITIONS[p] || p || '—';

const COUNTRIES = {
  Spain: 'España', England: 'Inglaterra', Germany: 'Alemania', France: 'Francia', Italy: 'Italia',
  Portugal: 'Portugal', Netherlands: 'Países Bajos', Belgium: 'Bélgica', Brazil: 'Brasil', Argentina: 'Argentina',
  Uruguay: 'Uruguay', Colombia: 'Colombia', Mexico: 'México', Croatia: 'Croacia', Scotland: 'Escocia',
  Wales: 'Gales', Switzerland: 'Suiza', Austria: 'Austria', Denmark: 'Dinamarca', Norway: 'Noruega',
  Sweden: 'Suecia', Poland: 'Polonia', Morocco: 'Marruecos', Senegal: 'Senegal', Nigeria: 'Nigeria',
  'Ivory Coast': 'Costa de Marfil', Ghana: 'Ghana', Cameroon: 'Camerún', Japan: 'Japón', 'South Korea': 'Corea del Sur',
  USA: 'Estados Unidos', Canada: 'Canadá', Turkey: 'Turquía', Serbia: 'Serbia', Ukraine: 'Ucrania',
  Greece: 'Grecia', Chile: 'Chile', Ecuador: 'Ecuador', Paraguay: 'Paraguay', Peru: 'Perú', Venezuela: 'Venezuela',
  World: 'Mundial',
};

export const countryLabel = (c) => COUNTRIES[c] || c || '—';

const STATS = {
  'Shots on Goal': 'Tiros a puerta',
  'Shots off Goal': 'Tiros fuera',
  'Total Shots': 'Tiros totales',
  'Blocked Shots': 'Tiros bloqueados',
  'Shots insidebox': 'Tiros dentro del área',
  'Shots outsidebox': 'Tiros fuera del área',
  Fouls: 'Faltas',
  'Corner Kicks': 'Córners',
  Offsides: 'Fueras de juego',
  'Ball Possession': 'Posesión',
  'Yellow Cards': 'Tarjetas amarillas',
  'Red Cards': 'Tarjetas rojas',
  'Goalkeeper Saves': 'Paradas',
  'Total passes': 'Pases',
  'Passes accurate': 'Pases precisos',
  'Passes %': 'Precisión de pase',
  expected_goals: 'Goles esperados (xG)',
  goals_prevented: 'Goles evitados',
};

export const statLabel = (s) => STATS[s] || s;

const ROUNDS = [
  [/^Regular Season - (\d+)$/, 'Jornada $1'],
  [/^Group Stage - (\d+)$/, 'Fase de grupos · Jornada $1'],
  [/^League Stage - (\d+)$/, 'Fase liga · Jornada $1'],
  [/^Round of 16$/, 'Octavos de final'],
  [/^Quarter-finals$/, 'Cuartos de final'],
  [/^Semi-finals$/, 'Semifinales'],
  [/^Final$/, 'Final'],
];

export function roundLabel(round) {
  if (!round) return '';
  for (const [re, out] of ROUNDS) if (re.test(round)) return round.replace(re, out);
  return round;
}
