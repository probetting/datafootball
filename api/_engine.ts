import type { IncomingMessage, ServerResponse } from 'http';
import type {
  AsianBookmakerLine,
  AsianHandicapOdds,
  MatchItem,
  MatchOdds,
  MatchOutcomeCode,
  MatchesResponse,
  PastMatchRecord,
  SyncedMatchPayload,
  TeamFormSummary,
} from '../src/types/match';

const IS_SERVERLESS = Boolean(
  process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME
);

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const FS_HEADERS: Record<string, string> = {
  'x-fsign': 'SW9D1eZo',
  'User-Agent': UA,
  Accept: '*/*',
};

const FS_FEED_BASES = [
  'https://local-global.flashscore.ninja/2/x/feed',
  'https://global.flashscore.ninja/2/x/feed',
];

const COUNTRY_IT_MAP: Record<string, string> = {
  Italy: 'Italia',
  England: 'Inghilterra',
  Spain: 'Spagna',
  Germany: 'Germania',
  France: 'Francia',
  Europe: 'Europa',
  Netherlands: 'Paesi Bassi',
  Portugal: 'Portogallo',
  Belgium: 'Belgio',
  Turkey: 'Turchia',
  Scotland: 'Scozia',
  Switzerland: 'Svizzera',
  Austria: 'Austria',
  Greece: 'Grecia',
  Denmark: 'Danimarca',
  Norway: 'Norvegia',
  Sweden: 'Svezia',
  Poland: 'Polonia',
  Croatia: 'Croazia',
  'Czech Republic': 'Repubblica Ceca',
  Czechia: 'Repubblica Ceca',
  Serbia: 'Serbia',
  Romania: 'Romania',
  Ukraine: 'Ucraina',
  Hungary: 'Ungheria',
  Brazil: 'Brasile',
  Argentina: 'Argentina',
  USA: 'Stati Uniti',
  Mexico: 'Messico',
  Colombia: 'Colombia',
  Chile: 'Cile',
  Uruguay: 'Uruguay',
  Japan: 'Giappone',
  'South Korea': 'Corea del Sud',
  China: 'Cina',
  Australia: 'Australia',
  'Saudi Arabia': 'Arabia Saudita',
  Egypt: 'Egitto',
  Morocco: 'Marocco',
  'South Africa': 'Sudafrica',
  World: 'Mondo',
  'South America': 'Sud America',
  'North & Central America': 'Nord e Centro America',
  Asia: 'Asia',
  Africa: 'Africa',
  Ireland: 'Irlanda',
  'Northern Ireland': 'Irlanda del Nord',
  Wales: 'Galles',
  Finland: 'Finlandia',
  Iceland: 'Islanda',
  Slovakia: 'Slovacchia',
  Slovenia: 'Slovenia',
  Bulgaria: 'Bulgaria',
  Cyprus: 'Cipro',
  Israel: 'Israele',
};

interface HydrationPayload {
  cachedAt: number;
  hadTransientError?: boolean;
  homeRank: number | null;
  awayRank: number | null;
  homeOverall: TeamFormSummary | null;
  awayOverall: TeamFormSummary | null;
  homeSplit: TeamFormSummary | null;
  awaySplit: TeamFormSummary | null;
  h2hMatches: PastMatchRecord[];
  odds: MatchOdds | null;
  fallbackAsianOdds: AsianHandicapOdds | null;
}

interface LeagueStandingsEntry {
  cachedAt: number;
  byTeamId: Map<string, number>;
  byTeamNorm: Map<string, number>;
}

interface NormalizedTeamInfo {
  norm: string;
  rawNorm: string;
  tokens: string[];
  rawTokens: string[];
  isReserveOrYouth: boolean;
}

interface ScoreTrendMatchEntry {
  key: string;
  timestamp: number;
  leagueRaw: string;
  leagueNorm: string;
  isWomen: boolean;
  isDedicatedYouthLeague: boolean;
  hasPinnacle: boolean;
  home: NormalizedTeamInfo;
  away: NormalizedTeamInfo;
  asianOdds: AsianHandicapOdds;
}

interface DailyCacheEntry {
  fetchedAt: number;
  dateKey: string;
  dateLabel: string;
  source: 'flashscore' | 'live-backup';
  scoreTrendMatchedCount: number;
  matches: MatchItem[];
}

interface DailyPreMatchSnapshot {
  homeRank: number | null;
  awayRank: number | null;
  homeOverall: TeamFormSummary | null;
  awayOverall: TeamFormSummary | null;
  homeSplit: TeamFormSummary | null;
  awaySplit: TeamFormSummary | null;
}

const hydrationCache = new Map<string, HydrationPayload>();
const leagueStandingsCache = new Map<string, LeagueStandingsEntry>();
const leagueStandingsInFlight = new Map<string, Promise<LeagueStandingsEntry>>();
const dailyCache = new Map<string, DailyCacheEntry>();
const dailyPreMatchSnapshot = new Map<string, Map<string, DailyPreMatchSnapshot>>();
const scoreTrendCache = new Map<
  string,
  { fetchedAt: number; items: ScoreTrendMatchEntry[] }
>();

const HYDRATION_TTL_MS = 20 * 60 * 1000;
const STANDINGS_TTL_MS = 30 * 60 * 1000;
const DAILY_TTL_MS = 4 * 60 * 1000;

function getOrResetTodayPreMatchMap(dateKey: string): Map<string, DailyPreMatchSnapshot> | null {
  const todayKey = getTodayDateKeyRome();
  for (const key of dailyPreMatchSnapshot.keys()) {
    if (key !== todayKey) {
      dailyPreMatchSnapshot.delete(key);
    }
  }
  if (dateKey !== todayKey) {
    return null;
  }
  let map = dailyPreMatchSnapshot.get(todayKey);
  if (!map) {
    map = new Map<string, DailyPreMatchSnapshot>();
    dailyPreMatchSnapshot.set(todayKey, map);
  }
  return map;
}

function hasAnyPpgOrRank(data: {
  homeRank: number | null;
  awayRank: number | null;
  homeOverall: TeamFormSummary | null;
  awayOverall: TeamFormSummary | null;
  homeSplit: TeamFormSummary | null;
  awaySplit: TeamFormSummary | null;
}): boolean {
  return (
    data.homeOverall !== null ||
    data.awayOverall !== null ||
    data.homeSplit !== null ||
    data.awaySplit !== null ||
    data.homeRank !== null ||
    data.awayRank !== null
  );
}

function recordPreMatchSnapshotForMatch(
  dateKey: string,
  match: MatchItem,
  data: DailyPreMatchSnapshot
): void {
  if (match.status === 'finished' || !hasAnyPpgOrRank(data)) return;
  const map = getOrResetTodayPreMatchMap(dateKey);
  if (!map) return;
  map.set(match.id, {
    homeRank: data.homeRank,
    awayRank: data.awayRank,
    homeOverall: data.homeOverall,
    awayOverall: data.awayOverall,
    homeSplit: data.homeSplit,
    awaySplit: data.awaySplit,
  });
}

function applyPreMatchSnapshotIfFinished(
  dateKey: string,
  match: MatchItem
): MatchItem {
  if (match.status !== 'finished') return match;
  const map = getOrResetTodayPreMatchMap(dateKey);
  const snap = map?.get(match.id);
  if (!snap) return match;

  match.homeRank = snap.homeRank;
  match.awayRank = snap.awayRank;
  match.homeOverall = snap.homeOverall;
  match.awayOverall = snap.awayOverall;
  match.homeSplit = snap.homeSplit;
  match.awaySplit = snap.awaySplit;
  match.hydrated = true;
  return match;
}

export function sendJson(
  res: ServerResponse,
  statusCode: number,
  payload: unknown,
  extraHeaders?: Record<string, string>
): void {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (extraHeaders) {
    for (const [k, v] of Object.entries(extraHeaders)) {
      res.setHeader(k, v);
    }
  }
  res.end(JSON.stringify(payload));
}

export async function readJsonBody(
  req: IncomingMessage & { body?: unknown }
): Promise<Record<string, unknown>> {
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === 'object') {
      return req.body as Record<string, unknown>;
    }
    if (typeof req.body === 'string') {
      try {
        return JSON.parse(req.body) as Record<string, unknown>;
      } catch {
        return {};
      }
    }
  }

  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer | string) => {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    });
    req.on('end', () => {
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      try {
        const raw = Buffer.concat(chunks).toString('utf-8');
        resolve(raw ? (JSON.parse(raw) as Record<string, unknown>) : {});
      } catch {
        resolve({});
      }
    });
    req.on('error', () => resolve({}));
  });
}

function makeLeagueKey(countryRaw: string, leagueName: string): string {
  const c = countryRaw.trim().toLowerCase();
  const l = leagueName.split(' - ')[0].trim().toLowerCase();
  return `${c}::${l}`;
}

function isWomenContext(text: string): boolean {
  return /\(w\)|\(f\)|\bwomen\b|\bfemminile\b|\bladies\b|\s+w$/i.test(text.trim());
}

function isDedicatedYouthOrReserveLeague(leagueText: string): boolean {
  return /\bu1[6789]\b|\bu2[0123]\b|\breserves?\s+league\b|\bprimavera\b|\byouth\b|\bjunior/i.test(
    leagueText
  );
}

function analyzeTeamForMatching(
  name: string,
  leagueIsYouthOrReserve = false
): NormalizedTeamInfo {
  const preCleaned = name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .replace(/^m\.\s+/, 'maccabi ')
    .replace(/^h\.\s+/, 'hapoel ')
    .replace(/\bdyn\.?\b/g, ' dynamo ')
    .replace(/\bdin\.?\b/g, ' dynamo ')
    .replace(/\bkiev\b/g, ' kyiv ')
    .replace(/\(w\)|\(f\)|\bwomen\b|\bfemminile\b|\bladies\b/g, ' ')
    .replace(/\s+w$/g, ' ')
    .replace(/\batletico[-\s]+mg\b/g, ' atletico mineiro ')
    .replace(/\bathletico[-\s]+pr\b/g, ' athletico paranaense ')
    .replace(/\bathl?\.?[-\s]+bilbao\b/g, ' athletic bilbao ')
    .replace(/\bpsv\s+eindhoven\b/g, ' psv ')
    .replace(/\baz\s+alkmaar\b/g, ' az ')
    .replace(/\bclub\s+nxt\b/g, ' club brugge ii ')
    .replace(/\brsca\s+futures\b/g, ' anderlecht ii ')
    .replace(/\bsl16\b/g, ' standard liege ii ')
    .replace(/\bbilbao\s+athletic\b/g, ' athletic bilbao ii ')
    .replace(/\bmilan\s+futuro\b/g, ' milan ii ')
    .replace(/\butd\.?\b/g, ' united ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // Detect per-team B-squad / Reserve / Jong / Youth markers (e.g. "Jong Ajax" <-> "Ajax Reserves")
  const teamHasReserveMarker =
    /^jong\s+/.test(preCleaned) ||
    /\b(reserves?|u1[6789]|u2[0123]|primavera|youth)\b/.test(preCleaned) ||
    /\bnext\s+gen\b/.test(preCleaned) ||
    /[a-z]{3,}\s+(ii|2)$/.test(preCleaned);

  const isReserveOrYouth = leagueIsYouthOrReserve || teamHasReserveMarker;

  const withoutReserveWords = preCleaned
    .replace(/^jong\s+/, '')
    .replace(/\b(reserves?|u1[6789]|u2[0123]|primavera|youth)\b/g, ' ')
    .replace(/\bnext\s+gen\b/g, ' ')
    .replace(/\s+(ii|2)$/, '')
    .replace(/\s+/g, ' ')
    .trim();

  const rawCore = withoutReserveWords || preCleaned;

  // Strip pure club organizational affixes while preserving substantive names (e.g. "Athletic Club")
  const strippedCore = rawCore
    .replace(
      /\b(fc|sc|ac|cf|cd|ud|sd|fk|sk|nk|bk|if|ik|afc|pfc|mfc|jk|fa|ssc|scc|calcio|ks|kf|cs|csd|vv|sv|bv|zfk|wfc|el|al|top|pec|ado|rkc|mvv)\b/g,
      ' '
    )
    .replace(/\s+/g, ' ')
    .trim();

  const meaningfulCore = strippedCore
    .replace(
      /\b(mg|pr|rj|sp|rs|sc|ba|ce|pe|go|df|mt|ms|pa|am|rn|pb|se|pi|ma|es)\b/g,
      ''
    )
    .trim();

  const finalCore = meaningfulCore.length >= 3 ? strippedCore : rawCore;
  const suffix = isReserveOrYouth ? ' ii' : '';
  const norm = `${finalCore}${suffix}`.trim();
  const rawNorm = `${rawCore}${suffix}`.trim();

  const getToks = (s: string) =>
    s.split(' ').filter((t) => t.length >= 2 && t !== 'ii');

  return {
    norm,
    rawNorm,
    tokens: getToks(finalCore),
    rawTokens: getToks(rawCore),
    isReserveOrYouth,
  };
}

function normalizeTeamForMatching(name: string): string {
  return analyzeTeamForMatching(name, false).norm;
}

function consonantSkeleton(token: string): string {
  return token[0] + token.slice(1).replace(/[aeiouy]/g, '');
}

function tokensCloseMatch(tA: string, tB: string): boolean {
  if (tA === tB) return true;
  if (tA.length >= 4 && tB.length >= 4) {
    if (tA.startsWith(tB) || tB.startsWith(tA)) return true;
    if (
      Math.abs(tA.length - tB.length) <= 2 &&
      tA[0] === tB[0] &&
      consonantSkeleton(tA).length >= 2 &&
      consonantSkeleton(tA) === consonantSkeleton(tB)
    ) {
      return true;
    }
  }
  return false;
}

function pairTokenSimilarity(
  normA: string,
  tokensA: string[],
  normB: string,
  tokensB: string[]
): number {
  if (!normA || !normB) return 0;
  if (normA === normB) return 1;
  if (normA.length >= 4 && normB.length >= 4) {
    if (normA.includes(normB) || normB.includes(normA)) return 0.9;
  }
  if (tokensA.length === 0 || tokensB.length === 0) return 0;

  // Handle short 3-letter club acronyms matching full city-club names (e.g. "NAC" <-> "NAC Breda")
  const [shorter, longer] =
    tokensA.length <= tokensB.length ? [tokensA, tokensB] : [tokensB, tokensA];
  if (
    shorter.length >= 1 &&
    shorter.every((s) => s.length >= 3 && longer.some((l) => l === s))
  ) {
    return 0.88;
  }

  let shared = 0;
  for (const tA of tokensA) {
    if (tokensB.some((tB) => tokensCloseMatch(tA, tB))) {
      shared++;
    }
  }
  return shared / Math.max(tokensA.length, tokensB.length);
}

function teamInfoSimilarity(a: NormalizedTeamInfo, b: NormalizedTeamInfo): number {
  const reservePenalty = a.isReserveOrYouth !== b.isReserveOrYouth ? 0.35 : 0;
  const s1 = pairTokenSimilarity(a.norm, a.tokens, b.norm, b.tokens);
  const s2 = pairTokenSimilarity(a.rawNorm, a.rawTokens, b.rawNorm, b.rawTokens);
  return Math.max(0, Math.max(s1, s2) - reservePenalty);
}

const COUNTRY_ST_PREFIX_ALIASES: Record<string, string[]> = {
  netherlands: ['netherlands', 'holland'],
  england: ['england', 'baller league uk'],
  italy: ['italy'],
  spain: ['spain'],
  germany: ['germany'],
  france: ['france'],
  portugal: ['portugal'],
  belgium: ['belgium'],
  turkey: ['turkey', 'turkiye'],
  scotland: ['scotland'],
  switzerland: ['switzerland'],
  austria: ['austria'],
  greece: ['greece'],
  denmark: ['denmark'],
  norway: ['norway'],
  sweden: ['sweden'],
  poland: ['poland'],
  croatia: ['croatia'],
  'czech republic': ['czechia', 'czech republic', 'czech'],
  czechia: ['czechia', 'czech republic', 'czech'],
  serbia: ['serbia'],
  romania: ['romania'],
  ukraine: ['ukraine'],
  hungary: ['hungary'],
  brazil: ['brazil'],
  argentina: ['argentina'],
  usa: ['usa', 'united states', 'mls'],
  mexico: ['mexico'],
  colombia: ['colombia'],
  chile: ['chile'],
  uruguay: ['uruguay'],
  japan: ['japan'],
  'south korea': ['south korea', 'korea republic'],
  china: ['china'],
  australia: ['australia'],
  'saudi arabia': ['saudi arabia'],
  egypt: ['egypt'],
  morocco: ['morocco'],
  'south africa': ['south africa'],
  ireland: ['ireland', 'republic of ireland'],
  'northern ireland': ['northern ireland'],
  wales: ['wales'],
  finland: ['finland'],
  iceland: ['iceland'],
  slovakia: ['slovakia'],
  slovenia: ['slovenia'],
  bulgaria: ['bulgaria'],
  cyprus: ['cyprus'],
  israel: ['israel'],
  'north macedonia': ['north macedonia', 'macedonia'],
  'ivory coast': ['ivory coast', 'cote d ivoire'],
  'bosnia & herzegovina': ['bosnia'],
  uae: ['uae', 'united arab emirates'],
  estonia: ['estonia'],
  uzbekistan: ['uzbekistan'],
  russia: ['russia'],
  peru: ['peru'],
  ecuador: ['ecuador'],
  bolivia: ['bolivia'],
  paraguay: ['paraguay'],
  venezuela: ['venezuela'],
};

const CONTINENTAL_UMBRELLAS = new Set([
  'europe',
  'world',
  'south america',
  'north & central america',
  'asia',
  'africa',
  'australia & oceania',
]);

function normalizeLeagueText(raw: string): string {
  return raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\bkeuken\s+kampioen\s+divisie\b/g, 'eerste divisie')
    .replace(/\blaliga\s*2\b|\blaliga\s+hypermotion\b/g, 'segunda division')
    .replace(/\bliga\s+portugal\s*2\b/g, 'segunda liga')
    .replace(/\bchallenger\s+pro\s+league\b/g, 'first division b')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function evaluateLeagueCountryCompatibility(
  countryRaw: string,
  fsLeagueName: string,
  stLeagueNorm: string
): { conflict: boolean; sameCountry: boolean; sameLeague: boolean } {
  const cLower = countryRaw.trim().toLowerCase();
  if (!cLower || !stLeagueNorm) {
    return { conflict: false, sameCountry: false, sameLeague: false };
  }

  if (CONTINENTAL_UMBRELLAS.has(cLower)) {
    const isEuroCup =
      cLower === 'europe' &&
      /\b(uefa|champions league|europa league|conference league|nations league|euro)\b/.test(
        stLeagueNorm
      );
    return { conflict: false, sameCountry: isEuroCup, sameLeague: isEuroCup };
  }

  const aliases = COUNTRY_ST_PREFIX_ALIASES[cLower] || [
    cLower.replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim(),
  ];

  // Prevent "ireland" from matching "northern ireland"
  if (cLower === 'ireland' && stLeagueNorm.startsWith('northern ireland')) {
    return { conflict: true, sameCountry: false, sameLeague: false };
  }

  const matchesThisCountry = aliases.some(
    (al) => al && (stLeagueNorm === al || stLeagueNorm.startsWith(`${al} `))
  );

  if (matchesThisCountry) {
    const fsNorm = normalizeLeagueText(fsLeagueName.split(' - ')[0] || fsLeagueName);
    const fsTokens = fsNorm
      .split(' ')
      .filter((t) => t.length >= 3 && t !== 'league' && t !== 'division');
    const sameLeague =
      (fsNorm.length >= 4 && stLeagueNorm.includes(fsNorm)) ||
      (fsTokens.length > 0 && fsTokens.every((t) => stLeagueNorm.includes(t)));
    return { conflict: false, sameCountry: true, sameLeague };
  }

  // Check if ScoreTrend's league explicitly belongs to a DIFFERENT known country
  for (const [otherCountry, otherAliases] of Object.entries(COUNTRY_ST_PREFIX_ALIASES)) {
    if (otherCountry === cLower) continue;
    if (
      otherAliases.some(
        (al) => al && (stLeagueNorm === al || stLeagueNorm.startsWith(`${al} `))
      )
    ) {
      return { conflict: true, sameCountry: false, sameLeague: false };
    }
  }

  return { conflict: false, sameCountry: false, sameLeague: false };
}

function parseKvBlock(block: string): Record<string, string> {
  const result: Record<string, string> = {};
  const parts = block.split('¬');
  for (const part of parts) {
    const idx = part.indexOf('÷');
    if (idx > 0) {
      result[part.slice(0, idx)] = part.slice(idx + 1);
    }
  }
  return result;
}

function cleanTeamName(raw: string | undefined): string {
  if (!raw) return '';
  return raw.replace(/^\*/, '').trim();
}

function makeTeamCode(name: string, rawCode?: string): string {
  if (rawCode && rawCode.trim().length >= 2) {
    return rawCode.trim().slice(0, 3).toUpperCase();
  }
  const letters = name.replace(/[^A-Za-zÀ-ÿ]/g, '').toUpperCase();
  return (letters.slice(0, 3) || 'FC').padEnd(2, 'X');
}

function formatTimeRome(unixSeconds: number): string {
  try {
    return new Intl.DateTimeFormat('it-IT', {
      timeZone: 'Europe/Rome',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date(unixSeconds * 1000));
  } catch {
    const d = new Date(unixSeconds * 1000);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }
}

function formatShortDateRome(unixSeconds: number): string {
  try {
    return new Intl.DateTimeFormat('it-IT', {
      timeZone: 'Europe/Rome',
      day: '2-digit',
      month: '2-digit',
      year: '2-digit',
    }).format(new Date(unixSeconds * 1000));
  } catch {
    return '';
  }
}

const ROME_TZ = 'Europe/Rome';
const MIN_ALLOWED_DAY_OFFSET = -60;
const MAX_ALLOWED_DAY_OFFSET = 60;

function getDateKeyFromEpochMsRome(epochMs: number): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: ROME_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(epochMs));

  const yyyy = parts.find((p) => p.type === 'year')?.value || '2026';
  const mm = parts.find((p) => p.type === 'month')?.value || '01';
  const dd = parts.find((p) => p.type === 'day')?.value || '01';
  return `${yyyy}-${mm}-${dd}`;
}

function getTodayDateKeyRome(): string {
  return getDateKeyFromEpochMsRome(Date.now());
}

function getDateKeyFromTimestampRome(unixSeconds: number): string {
  return getDateKeyFromEpochMsRome(unixSeconds * 1000);
}

function parseIsoDateKeyParts(
  dateKey: string
): { year: number; month: number; day: number } | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return null;
  const [yStr, mStr, dStr] = dateKey.split('-');
  const year = Number.parseInt(yStr, 10);
  const month = Number.parseInt(mStr, 10);
  const day = Number.parseInt(dStr, 10);
  if (
    !Number.isFinite(year) ||
    !Number.isFinite(month) ||
    !Number.isFinite(day) ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31
  ) {
    return null;
  }
  const dt = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() + 1 !== month ||
    dt.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
}

function shiftIsoDateKey(dateKey: string, deltaDays: number): string {
  const parsed = parseIsoDateKeyParts(dateKey);
  if (!parsed) return getTodayDateKeyRome();
  const dt = new Date(
    Date.UTC(parsed.year, parsed.month - 1, parsed.day + deltaDays, 12, 0, 0)
  );
  const yyyy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function diffIsoDateKeys(targetDateKey: string, baseDateKey: string): number {
  const t = parseIsoDateKeyParts(targetDateKey);
  const b = parseIsoDateKeyParts(baseDateKey);
  if (!t || !b) return 0;
  const tMs = Date.UTC(t.year, t.month - 1, t.day);
  const bMs = Date.UTC(b.year, b.month - 1, b.day);
  return Math.round((tMs - bMs) / 86_400_000);
}

function getRomeUtcOffsetHoursForDateKey(dateKey: string): number {
  const parsed = parseIsoDateKeyParts(dateKey);
  const middayUtc = parsed
    ? new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day, 12, 0, 0))
    : new Date();
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: ROME_TZ,
    hour: '2-digit',
    hour12: false,
  }).formatToParts(middayUtc);
  const romeHour = Number.parseInt(
    parts.find((p) => p.type === 'hour')?.value || '13',
    10
  );
  const offset = romeHour - 12;
  return offset >= 1 && offset <= 2 ? offset : 1;
}

function getDateLabelForDateKey(dateKey: string): string {
  const parsed = parseIsoDateKeyParts(dateKey);
  const middayUtc = parsed
    ? new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day, 12, 0, 0))
    : new Date();
  return new Intl.DateTimeFormat('it-IT', {
    timeZone: ROME_TZ,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(middayUtc);
}

function getDateKeyForOffset(dayOffset: number): string {
  return shiftIsoDateKey(getTodayDateKeyRome(), dayOffset);
}

function computeLeaguePriority(
  countryRaw: string,
  leagueName: string,
  zccFlag?: string
): { priority: number; isPinned: boolean } {
  const c = countryRaw.toLowerCase();
  const l = leagueName.toLowerCase();

  const isYouthOrReserve =
    /\bu1[789]\b|\bu2[013]\b|\breserve|\byouth|\bprimavera|\bwomen|\bfemminile|\bamateur|\bregional|\btercera|\bserie d|\boberliga|\bnational 2|\bnational 3/i.test(
      l
    );

  if (!isYouthOrReserve) {
    if (
      c === 'europe' &&
      /champions league|europa league|conference league|nations league|euro|super cup/i.test(
        l
      )
    ) {
      return { priority: 1, isPinned: true };
    }
    if (c === 'italy' && /^(serie a|serie b|coppa italia|supercoppa)/i.test(l)) {
      return { priority: 1, isPinned: true };
    }
    if (
      c === 'england' &&
      /^(premier league|championship|efl cup|fa cup|carabao)/i.test(l)
    ) {
      return { priority: 1, isPinned: true };
    }
    if (c === 'spain' && /^(laliga|copa del rey|supercopa)/i.test(l)) {
      return { priority: 1, isPinned: true };
    }
    if (c === 'germany' && /^(bundesliga|2\. bundesliga|dfb pokal)/i.test(l)) {
      return { priority: 1, isPinned: true };
    }
    if (c === 'france' && /^(ligue 1|ligue 2|coupe de france)/i.test(l)) {
      return { priority: 1, isPinned: true };
    }
    if (
      (c === 'netherlands' && /^(eredivisie|knvb beker)/i.test(l)) ||
      (c === 'portugal' && /^(liga portugal|primeira liga|taca de portugal)/i.test(l)) ||
      (c === 'brazil' && /^(serie a|copa do brasil)/i.test(l)) ||
      (c === 'argentina' && /^(torneo betano|liga profesional|copa argentina)/i.test(l))
    ) {
      return { priority: 2, isPinned: true };
    }
  }

  if (zccFlag === '1' && !isYouthOrReserve) {
    return { priority: 2, isPinned: true };
  }

  const tier2Countries = new Set([
    'italy',
    'england',
    'spain',
    'germany',
    'france',
    'europe',
    'netherlands',
    'portugal',
    'belgium',
    'turkey',
    'scotland',
    'switzerland',
    'austria',
    'greece',
    'denmark',
    'norway',
    'sweden',
    'poland',
    'croatia',
    'czech republic',
    'czechia',
    'brazil',
    'argentina',
    'usa',
    'mexico',
    'japan',
    'saudi arabia',
    'world',
    'south america',
  ]);

  if (!isYouthOrReserve && tier2Countries.has(c)) {
    return { priority: 2, isPinned: false };
  }

  if (isYouthOrReserve) {
    return { priority: 4, isPinned: false };
  }

  return { priority: 3, isPinned: false };
}

async function fetchWithTimeout(
  url: string,
  options: RequestInit = {},
  timeoutMs = 6500
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function fetchFlashscoreFeedText(
  feedPath: string,
  timeoutMs = 6500
): Promise<string | null> {
  for (const base of FS_FEED_BASES) {
    try {
      const res = await fetchWithTimeout(
        `${base}/${feedPath}`,
        { headers: FS_HEADERS },
        timeoutMs
      );
      if (res.ok) {
        const text = await res.text();
        if (text && text.length >= 8) {
          return text;
        }
      }
    } catch {
      // Try next mirror
    }
  }
  return null;
}

// ============================================================================
// AsianTrend / ScoreTrend Connector — Pinnacle (Middle Row: Bet365 / Pinnacle / SBOBET)
// ============================================================================
function parseAsianBookieEntry(
  bkData:
    | {
        handicap1_2start?: { home?: string; away?: string };
        odds1_2start?: { home?: string; away?: string };
        handicapEnd1_2?: { home?: string; away?: string };
        oddsEnd1_2?: { home?: string; away?: string };
      }
    | undefined,
  label: string
): AsianBookmakerLine | null {
  if (!bkData) return null;

  const openLine = Number(bkData.handicap1_2start?.home);
  const openHome = Number(bkData.odds1_2start?.home);
  const openAway = Number(bkData.odds1_2start?.away);
  const closeLine = Number(bkData.handicapEnd1_2?.home);
  const closeHome = Number(bkData.oddsEnd1_2?.home);
  const closeAway = Number(bkData.oddsEnd1_2?.away);

  if (
    !Number.isFinite(openLine) ||
    !Number.isFinite(openHome) ||
    !Number.isFinite(openAway) ||
    !Number.isFinite(closeLine) ||
    !Number.isFinite(closeHome) ||
    !Number.isFinite(closeAway) ||
    openHome <= 1 ||
    openAway <= 1 ||
    closeHome <= 1 ||
    closeAway <= 1
  ) {
    return null;
  }

  const lineDelta = Number((closeLine - openLine).toFixed(2));
  return {
    bookmaker: label,
    openLine: Number(openLine.toFixed(2)),
    openHome: Number(openHome.toFixed(2)),
    openAway: Number(openAway.toFixed(2)),
    closeLine: Number(closeLine.toFixed(2)),
    closeHome: Number(closeHome.toFixed(2)),
    closeAway: Number(closeAway.toFixed(2)),
    lineDelta,
    lineShifted: Math.abs(lineDelta) >= 0.01,
  };
}

async function fetchScoreTrendEntriesByDateStr(
  dateStr: string,
  forceRefresh = false
): Promise<ScoreTrendMatchEntry[]> {
  const existing = scoreTrendCache.get(dateStr);
  if (!forceRefresh && existing && Date.now() - existing.fetchedAt < DAILY_TTL_MS) {
    return existing.items;
  }

  try {
    const fd = new FormData();
    fd.append('username', '');
    fd.append('password', '');
    fd.append('grant_type', 'password');

    const res = await fetchWithTimeout(
      `https://api_v2.scoretrend.net/get_asian_odds_full_data?date=${dateStr}`,
      {
        method: 'POST',
        headers: {
          'User-Agent': UA,
          Origin: 'https://asianodds.scoretrend.net',
          Referer: 'https://asianodds.scoretrend.net/it/soccer',
        },
        body: fd,
      },
      6500
    );

    if (!res.ok) return [];

    const rawList = (await res.json()) as Array<{
      event_id?: string | number;
      time?: string | number;
      event_data?: {
        time?: string | number;
        league?: { name?: string };
        home?: { name?: string };
        away?: { name?: string };
      };
      data?: Record<
        string,
        {
          handicap1_2start?: { home?: string; away?: string };
          odds1_2start?: { home?: string; away?: string };
          handicapEnd1_2?: { home?: string; away?: string };
          oddsEnd1_2?: { home?: string; away?: string };
        }
      >;
    }>;

    if (!Array.isArray(rawList)) return [];

    const parsedEntries: ScoreTrendMatchEntry[] = [];
    // Exact 3-row visual order on AsianTrend (asianodds.scoretrend.net):
    // 1. Bet365 (riga sopra)
    // 2. Pinnacle (la riga nel mezzo — primary!)
    // 3. SBOBET (riga sotto)
    const bookieOrder: Array<{ key: string; label: string }> = [
      { key: 'Bet365', label: 'Bet365' },
      { key: 'PinnacleSports', label: 'Pinnacle' },
      { key: 'SBOBET', label: 'SBOBET' },
    ];

    for (const item of rawList) {
      const homeName = item.event_data?.home?.name;
      const awayName = item.event_data?.away?.name;
      const leagueName = item.event_data?.league?.name || '';
      const ts = Number(item.event_data?.time || item.time || 0);
      if (!homeName || !awayName || !ts || !item.data) continue;

      const pinnacleLine = parseAsianBookieEntry(
        item.data.PinnacleSports,
        'Pinnacle'
      );
      const bet365Line = parseAsianBookieEntry(item.data.Bet365, 'Bet365');
      const sbobetLine = parseAsianBookieEntry(item.data.SBOBET, 'SBOBET');

      // Prefer Pinnacle (middle row on AsianTrend); fall back to SBOBET / Bet365 only if Pinnacle hasn't opened
      const primaryLine = pinnacleLine || sbobetLine || bet365Line;
      if (!primaryLine) continue;

      const bookmakerLines: AsianBookmakerLine[] = [];
      for (const bk of bookieOrder) {
        const parsed =
          bk.key === 'PinnacleSports'
            ? pinnacleLine
            : bk.key === 'Bet365'
              ? bet365Line
              : sbobetLine;
        if (parsed) {
          bookmakerLines.push(parsed);
        }
      }

      const invertedFavorite =
        (primaryLine.openLine < -0.01 && primaryLine.closeLine > 0.01) ||
        (primaryLine.openLine > 0.01 && primaryLine.closeLine < -0.01);

      const leagueYouth = isDedicatedYouthOrReserveLeague(leagueName);
      const homeInfo = analyzeTeamForMatching(homeName, leagueYouth);
      const awayInfo = analyzeTeamForMatching(awayName, leagueYouth);
      const contextStr = `${leagueName} ${homeName} ${awayName}`;

      parsedEntries.push({
        key: item.event_id
          ? String(item.event_id)
          : `${ts}-${homeInfo.norm}-${awayInfo.norm}`,
        timestamp: ts,
        leagueRaw: leagueName,
        leagueNorm: normalizeLeagueText(leagueName),
        isWomen: isWomenContext(contextStr),
        isDedicatedYouthLeague: leagueYouth,
        hasPinnacle: Boolean(pinnacleLine),
        home: homeInfo,
        away: awayInfo,
        asianOdds: {
          openLine: primaryLine.openLine,
          openHome: primaryLine.openHome,
          openAway: primaryLine.openAway,
          closeLine: primaryLine.closeLine,
          closeHome: primaryLine.closeHome,
          closeAway: primaryLine.closeAway,
          lineDelta: primaryLine.lineDelta,
          lineShifted: primaryLine.lineShifted,
          invertedFavorite,
          bookmaker: `${primaryLine.bookmaker} (AsianTrend)`,
          provider: 'scoretrend',
          bookmakers: bookmakerLines,
        },
      });
    }

    scoreTrendCache.set(dateStr, { fetchedAt: Date.now(), items: parsedEntries });
    return parsedEntries;
  } catch (err) {
    console.error('AsianTrend fetch warning:', err);
    return [];
  }
}

function shiftDateKeyByDays(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split('-').map((n) => Number.parseInt(n, 10));
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + deltaDays));
  const yyyy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yyyy}${mm}${dd}`;
}

async function fetchScoreTrendWindowByDateKey(
  dateKey: string,
  forceRefresh = false
): Promise<ScoreTrendMatchEntry[]> {
  const dateStrings = [
    shiftDateKeyByDays(dateKey, -1),
    dateKey.replace(/-/g, ''),
    shiftDateKeyByDays(dateKey, 1),
  ];

  const lists = await Promise.all(
    dateStrings.map((ds, idx) =>
      fetchScoreTrendEntriesByDateStr(ds, idx === 1 ? forceRefresh : false)
    )
  );

  const merged = new Map<string, ScoreTrendMatchEntry>();
  for (const list of lists) {
    for (const item of list) {
      merged.set(item.key, item);
    }
  }
  return Array.from(merged.values());
}

function scoreMatchAgainstScoreTrendEntry(
  homeInfo: NormalizedTeamInfo,
  awayInfo: NormalizedTeamInfo,
  mIsWomen: boolean,
  mIsYouthLeague: boolean,
  kickoffTimestamp: number,
  countryRaw: string,
  leagueName: string,
  st: ScoreTrendMatchEntry
): number {
  const timeDiff = Math.abs(kickoffTimestamp - st.timestamp);
  if (timeDiff > 7200) return 0;
  if (st.isWomen !== mIsWomen) return 0;

  // Prevent senior competition matches from matching dedicated youth/reserve league fixtures
  const mBothYouth =
    mIsYouthLeague || (homeInfo.isReserveOrYouth && awayInfo.isReserveOrYouth);
  const stBothYouth =
    st.isDedicatedYouthLeague ||
    (st.home.isReserveOrYouth && st.away.isReserveOrYouth);
  if (mBothYouth !== stBothYouth) return 0;

  const leagueCompat = evaluateLeagueCountryCompatibility(
    countryRaw,
    leagueName,
    st.leagueNorm
  );
  if (leagueCompat.conflict) return 0;

  const simHome = teamInfoSimilarity(homeInfo, st.home);
  const simAway = teamInfoSimilarity(awayInfo, st.away);
  const exactTimeBonus = timeDiff === 0 ? 0.15 : timeDiff <= 900 ? 0.1 : 0;
  const leagueBonus = leagueCompat.sameLeague
    ? 0.16
    : leagueCompat.sameCountry
      ? 0.08
      : 0;

  const combined = (simHome + simAway) / 2 + exactTimeBonus + leagueBonus;

  const qualifies =
    (simHome >= 0.5 && simAway >= 0.5) ||
    (timeDiff <= 900 &&
      ((simHome >= 0.85 && simAway >= 0.25) ||
        (simAway >= 0.85 && simHome >= 0.25))) ||
    (timeDiff <= 900 &&
      leagueCompat.sameLeague &&
      ((simHome >= 0.85 && simAway >= 0.15) ||
        (simAway >= 0.85 && simHome >= 0.15))) ||
    (timeDiff <= 900 &&
      ((simHome === 1 && homeInfo.norm.length >= 6) ||
        (simAway === 1 && awayInfo.norm.length >= 6)));

  return qualifies ? combined : 0;
}

function findScoreTrendAsianForTeamPair(
  homeTeam: string,
  awayTeam: string,
  kickoffTimestamp: number,
  stEntries: ScoreTrendMatchEntry[],
  leagueName = '',
  countryRaw = ''
): AsianHandicapOdds | null {
  if (stEntries.length === 0) return null;
  const mIsYouthLeague = isDedicatedYouthOrReserveLeague(leagueName);
  const homeInfo = analyzeTeamForMatching(homeTeam, mIsYouthLeague);
  const awayInfo = analyzeTeamForMatching(awayTeam, mIsYouthLeague);
  const mIsWomen =
    isWomenContext(leagueName) || isWomenContext(homeTeam) || isWomenContext(awayTeam);

  let bestScore = 0;
  let bestEntry: ScoreTrendMatchEntry | null = null;

  for (const st of stEntries) {
    const score = scoreMatchAgainstScoreTrendEntry(
      homeInfo,
      awayInfo,
      mIsWomen,
      mIsYouthLeague,
      kickoffTimestamp,
      countryRaw,
      leagueName,
      st
    );
    if (score > bestScore) {
      bestScore = score;
      bestEntry = st;
    }
  }

  return bestEntry ? bestEntry.asianOdds : null;
}

function attachScoreTrendToMatches(
  matches: MatchItem[],
  stEntries: ScoreTrendMatchEntry[]
): number {
  if (stEntries.length === 0 || matches.length === 0) return 0;

  // Build candidate pairs and assign greedily 1-to-1 by descending confidence score
  const candidates: Array<{
    matchIdx: number;
    stKey: string;
    asianOdds: AsianHandicapOdds;
    score: number;
  }> = [];

  for (let i = 0; i < matches.length; i++) {
    const m = matches[i];
    const mIsYouthLeague = isDedicatedYouthOrReserveLeague(m.leagueName);
    const homeInfo = analyzeTeamForMatching(m.homeTeam, mIsYouthLeague);
    const awayInfo = analyzeTeamForMatching(m.awayTeam, mIsYouthLeague);
    const mIsWomen =
      isWomenContext(m.leagueName) ||
      isWomenContext(m.homeTeam) ||
      isWomenContext(m.awayTeam);

    for (const st of stEntries) {
      const score = scoreMatchAgainstScoreTrendEntry(
        homeInfo,
        awayInfo,
        mIsWomen,
        mIsYouthLeague,
        m.kickoffTimestamp,
        m.countryRaw,
        m.leagueName,
        st
      );
      if (score > 0) {
        candidates.push({
          matchIdx: i,
          stKey: st.key,
          asianOdds: st.asianOdds,
          score,
        });
      }
    }
  }

  candidates.sort((a, b) => b.score - a.score);

  const assignedMatches = new Set<number>();
  const usedStKeys = new Set<string>();
  let matchedCount = 0;

  for (const c of candidates) {
    if (assignedMatches.has(c.matchIdx) || usedStKeys.has(c.stKey)) continue;
    matches[c.matchIdx].asianOdds = c.asianOdds;
    assignedMatches.add(c.matchIdx);
    usedStKeys.add(c.stKey);
    matchedCount++;
  }

  return matchedCount;
}

// ============================================================================
// Flashscore Form, Standings & Odds Parsers
// ============================================================================
function buildTeamFormSummary(records: PastMatchRecord[]): TeamFormSummary | null {
  const slice = records.slice(0, 5);
  if (slice.length === 0) return null;

  let points = 0;
  let goalsFor = 0;
  let goalsAgainst = 0;
  const form: MatchOutcomeCode[] = [];

  for (const r of slice) {
    points += r.points;
    form.push(r.outcome);
    if (r.venue === 'away') {
      goalsFor += r.awayGoals;
      goalsAgainst += r.homeGoals;
    } else {
      goalsFor += r.homeGoals;
      goalsAgainst += r.awayGoals;
    }
  }

  const ppg = Number((points / slice.length).toFixed(2));
  const avgTotalGoals = Number(((goalsFor + goalsAgainst) / slice.length).toFixed(2));

  return {
    ppg,
    matchesCount: slice.length,
    points,
    form,
    goalsFor,
    goalsAgainst,
    avgTotalGoals,
    recentMatches: slice,
  };
}

function outcomeFromWisOrScore(
  wis: string | undefined,
  venue: 'home' | 'away' | 'neutral',
  homeGoals: number,
  awayGoals: number,
  referenceTeam: string,
  matchHomeTeam: string
): { outcome: MatchOutcomeCode; points: number } {
  if (wis) {
    const w = wis.toLowerCase();
    if (w === 'w' || w === 'wo') return { outcome: 'V', points: 3 };
    if (w === 'd') return { outcome: 'N', points: 1 };
    if (w === 'l' || w === 'lo') return { outcome: 'P', points: 0 };
  }
  if (homeGoals === awayGoals) {
    return { outcome: 'N', points: 1 };
  }
  const isHome =
    venue === 'home' ||
    (venue === 'neutral' &&
      matchHomeTeam.toLowerCase() === referenceTeam.toLowerCase());
  const won = isHome ? homeGoals > awayGoals : awayGoals > homeGoals;
  return won ? { outcome: 'V', points: 3 } : { outcome: 'P', points: 0 };
}

async function fetchFlashscoreMatchForm(
  matchId: string,
  upcomingHome: string,
  upcomingAway: string
): Promise<{
  homeOverall: TeamFormSummary | null;
  awayOverall: TeamFormSummary | null;
  homeSplit: TeamFormSummary | null;
  awaySplit: TeamFormSummary | null;
  h2hMatches: PastMatchRecord[];
}> {
  try {
    const text = await fetchFlashscoreFeedText(`df_hh_1_${matchId}`, 5500);
    if (!text || text.length < 20) {
      return {
        homeOverall: null,
        awayOverall: null,
        homeSplit: null,
        awaySplit: null,
        h2hMatches: [],
      };
    }

    const blocks = text.split('~');
    let kaIndex = 0;
    let kbIndexInKa = 0;

    const homeOverallRaw: PastMatchRecord[] = [];
    const awayOverallRaw: PastMatchRecord[] = [];
    const h2hRaw: PastMatchRecord[] = [];
    const homeSplitRaw: PastMatchRecord[] = [];
    const awaySplitRaw: PastMatchRecord[] = [];

    for (const block of blocks) {
      const map = parseKvBlock(block);
      if (map.KA !== undefined) {
        kaIndex++;
        kbIndexInKa = 0;
        continue;
      }
      if (map.KB !== undefined) {
        kbIndexInKa++;
        continue;
      }
      if (!map.KC) continue;

      const ts = Number(map.KC) || 0;
      const recHome = cleanTeamName(map.FH || map.KJ);
      const recAway = cleanTeamName(map.FK || map.KK);
      const gH = Number.parseInt(map.KU ?? '', 10);
      const gA = Number.parseInt(map.KT ?? '', 10);
      if (Number.isNaN(gH) || Number.isNaN(gA)) continue;

      const venueRaw = (map.KS || '').toLowerCase();
      const venue: 'home' | 'away' | 'neutral' =
        venueRaw === 'home' ? 'home' : venueRaw === 'away' ? 'away' : 'neutral';

      let refTeam = upcomingHome;
      if (kaIndex === 1 && kbIndexInKa === 2) refTeam = upcomingAway;
      if (kaIndex === 3) refTeam = upcomingAway;

      const { outcome, points } = outcomeFromWisOrScore(
        map.WIS,
        venue,
        gH,
        gA,
        refTeam,
        recHome
      );

      const record: PastMatchRecord = {
        id: map.KP || `${ts}-${recHome}`,
        timestamp: ts,
        dateFormatted: ts ? formatShortDateRome(ts) : '',
        competition: map.KF || '',
        homeTeam: recHome,
        awayTeam: recAway,
        homeGoals: gH,
        awayGoals: gA,
        score: map.KL || `${gH}:${gA}`,
        venue,
        outcome,
        points,
      };

      if (kaIndex === 1) {
        if (kbIndexInKa === 1 && homeOverallRaw.length < 5) homeOverallRaw.push(record);
        else if (kbIndexInKa === 2 && awayOverallRaw.length < 5) awayOverallRaw.push(record);
        else if (kbIndexInKa === 3 && h2hRaw.length < 5) h2hRaw.push(record);
      } else if (kaIndex === 2) {
        if (kbIndexInKa === 1 && homeSplitRaw.length < 5) homeSplitRaw.push(record);
      } else if (kaIndex === 3) {
        if (kbIndexInKa === 1 && awaySplitRaw.length < 5) awaySplitRaw.push(record);
      }
    }

    return {
      homeOverall: buildTeamFormSummary(homeOverallRaw),
      awayOverall: buildTeamFormSummary(awayOverallRaw),
      homeSplit: buildTeamFormSummary(homeSplitRaw),
      awaySplit: buildTeamFormSummary(awaySplitRaw),
      h2hMatches: h2hRaw,
    };
  } catch {
    return {
      homeOverall: null,
      awayOverall: null,
      homeSplit: null,
      awaySplit: null,
      h2hMatches: [],
    };
  }
}

function parseOddNum(val: unknown): number | null {
  if (typeof val !== 'string' && typeof val !== 'number') return null;
  const num = Number(val);
  return Number.isFinite(num) && num > 1 ? Number(num.toFixed(2)) : null;
}

function extractFlashscoreAsianFallback(
  ahItems: Array<{
    eventParticipantId?: string | null;
    value?: string;
    opening?: string;
    active?: boolean;
    handicap?: { value?: string } | null;
  }>,
  homeParticipantId: string,
  awayParticipantId: string,
  bookmakerName: string
): AsianHandicapOdds | null {
  if (!homeParticipantId || !awayParticipantId || ahItems.length < 2) return null;

  const homeByLine = new Map<
    string,
    { line: number; open: number | null; close: number | null; active: boolean }
  >();
  const awayByLine = new Map<
    string,
    { line: number; open: number | null; close: number | null; active: boolean }
  >();

  for (const item of ahItems) {
    const hVal = Number(item.handicap?.value);
    if (!Number.isFinite(hVal)) continue;
    const key = hVal.toFixed(2);
    const open = parseOddNum(item.opening);
    const close = parseOddNum(item.value);
    const active = item.active !== false;

    if (item.eventParticipantId === homeParticipantId) {
      homeByLine.set(key, { line: hVal, open, close, active });
    } else if (item.eventParticipantId === awayParticipantId) {
      awayByLine.set(key, { line: hVal, open, close, active });
    }
  }

  let bestOpen: { line: number; home: number; away: number; diff: number } | null = null;
  let bestClose: {
    line: number;
    home: number;
    away: number;
    diff: number;
    active: boolean;
  } | null = null;

  for (const [, hEntry] of homeByLine.entries()) {
    const oppositeKey = (-hEntry.line).toFixed(2);
    const aEntry = awayByLine.get(oppositeKey);
    if (!aEntry) continue;

    if (
      hEntry.open !== null &&
      aEntry.open !== null &&
      hEntry.open >= 1.45 &&
      hEntry.open <= 2.55 &&
      aEntry.open >= 1.45 &&
      aEntry.open <= 2.55
    ) {
      const diff = Math.abs(hEntry.open - aEntry.open);
      if (!bestOpen || diff < bestOpen.diff) {
        bestOpen = { line: hEntry.line, home: hEntry.open, away: aEntry.open, diff };
      }
    }

    if (
      hEntry.close !== null &&
      aEntry.close !== null &&
      hEntry.close >= 1.45 &&
      hEntry.close <= 2.55 &&
      aEntry.close >= 1.45 &&
      aEntry.close <= 2.55
    ) {
      const bothActive = hEntry.active && aEntry.active;
      const diff = Math.abs(hEntry.close - aEntry.close);
      if (
        !bestClose ||
        (bothActive && !bestClose.active) ||
        (bothActive === bestClose.active && diff < bestClose.diff)
      ) {
        bestClose = {
          line: hEntry.line,
          home: hEntry.close,
          away: aEntry.close,
          diff,
          active: bothActive,
        };
      }
    }
  }

  if (!bestOpen && !bestClose) return null;
  const open = bestOpen || bestClose!;
  const close = bestClose || bestOpen!;

  const lineDelta = Number((close.line - open.line).toFixed(2));
  const lineShifted = Math.abs(lineDelta) >= 0.01;
  const invertedFavorite =
    (open.line < -0.01 && close.line > 0.01) ||
    (open.line > 0.01 && close.line < -0.01);

  const bkLine: AsianBookmakerLine = {
    bookmaker: bookmakerName,
    openLine: Number(open.line.toFixed(2)),
    openHome: open.home,
    openAway: open.away,
    closeLine: Number(close.line.toFixed(2)),
    closeHome: close.home,
    closeAway: close.away,
    lineDelta,
    lineShifted,
  };

  return {
    openLine: bkLine.openLine,
    openHome: bkLine.openHome,
    openAway: bkLine.openAway,
    closeLine: bkLine.closeLine,
    closeHome: bkLine.closeHome,
    closeAway: bkLine.closeAway,
    lineDelta,
    lineShifted,
    invertedFavorite,
    bookmaker: bookmakerName,
    provider: 'flashscore',
    bookmakers: [bkLine],
  };
}

type FlashscoreGraphqlOddsPayload = {
  settings?: {
    bookmakers?: Array<{
      bookmaker?: { id?: number; name?: string };
    }>;
  };
  odds?: Array<{
    bettingType?: string;
    bettingScope?: string;
    bookmakerId?: number;
    odds?: Array<{
      eventParticipantId?: string | null;
      value?: string;
      opening?: string;
      active?: boolean;
      selection?: string | null;
      bothTeamsToScore?: boolean | null;
      handicap?: { value?: string } | null;
    }>;
  }>;
};

async function fetchFlashscoreOddsGraphql(
  matchId: string,
  geoIpCode: string,
  geoIpSubdivisionCode: string
): Promise<{
  payload: FlashscoreGraphqlOddsPayload | null;
  transientError: boolean;
}> {
  const url = `https://global.ds.lsapp.eu/odds/pq_graphql?_hash=oce&eventId=${matchId}&projectId=2&geoIpCode=${geoIpCode}&geoIpSubdivisionCode=${geoIpSubdivisionCode}`;
  let lastTransient = false;

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetchWithTimeout(url, { headers: FS_HEADERS }, 6500);
      if (!res.ok) {
        lastTransient = res.status >= 500 || res.status === 429;
        if (lastTransient && attempt === 0) {
          await new Promise((r) => setTimeout(r, 250));
          continue;
        }
        return { payload: null, transientError: lastTransient };
      }

      const json = (await res.json()) as {
        data?: { findOddsByEventId?: FlashscoreGraphqlOddsPayload };
      };
      return {
        payload: json.data?.findOddsByEventId ?? null,
        transientError: false,
      };
    } catch {
      lastTransient = true;
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 250));
        continue;
      }
    }
  }

  return { payload: null, transientError: lastTransient };
}

function parseFlashscoreOddsPayload(
  payload: FlashscoreGraphqlOddsPayload | null,
  homeParticipantId: string,
  awayParticipantId: string
): { odds: MatchOdds | null; fallbackAsianOdds: AsianHandicapOdds | null } {
  if (!payload?.odds || payload.odds.length === 0) {
    return { odds: null, fallbackAsianOdds: null };
  }

  const bookieNames = new Map<number, string>();
  const preferredBookieOrder: number[] = [];
  for (const b of payload.settings?.bookmakers ?? []) {
    if (b.bookmaker?.id && b.bookmaker?.name) {
      bookieNames.set(b.bookmaker.id, b.bookmaker.name);
      preferredBookieOrder.push(b.bookmaker.id);
    }
  }

  const orderCandidates = (bettingType: string, preferMostLines = false) => {
    const candidates = payload.odds!.filter(
      (o) =>
        o.bettingType === bettingType &&
        (o.bettingScope === 'FULL_TIME' || !o.bettingScope) &&
        Array.isArray(o.odds) &&
        o.odds.length > 0
    );
    if (candidates.length === 0) return [];
    if (preferMostLines) {
      return [...candidates].sort(
        (a, b) => (b.odds?.length || 0) - (a.odds?.length || 0)
      );
    }
    const ordered: typeof candidates = [];
    const seen = new Set<(typeof candidates)[number]>();
    for (const prefId of preferredBookieOrder) {
      for (const c of candidates) {
        if (c.bookmakerId === prefId && !seen.has(c)) {
          ordered.push(c);
          seen.add(c);
        }
      }
    }
    for (const c of candidates) {
      if (!seen.has(c)) {
        ordered.push(c);
        seen.add(c);
      }
    }
    return ordered;
  };

  let odd1: number | null = null;
  let oddX: number | null = null;
  let odd2: number | null = null;
  let open1: number | null = null;
  let openX: number | null = null;
  let open2: number | null = null;
  let bookmaker: string | null = null;

  const extractHdaFromCandidate = (
    items: NonNullable<NonNullable<FlashscoreGraphqlOddsPayload['odds']>[number]['odds']>
  ) => {
    let h1: number | null = null;
    let hX: number | null = null;
    let h2: number | null = null;
    let o1: number | null = null;
    let oX: number | null = null;
    let o2: number | null = null;

    for (const item of items) {
      const sel = (item.selection || '').toUpperCase();
      if (
        (homeParticipantId && item.eventParticipantId === homeParticipantId) ||
        sel === 'HOME' ||
        sel === '1'
      ) {
        h1 = parseOddNum(item.value);
        o1 = parseOddNum(item.opening);
      } else if (
        (awayParticipantId && item.eventParticipantId === awayParticipantId) ||
        sel === 'AWAY' ||
        sel === '2'
      ) {
        h2 = parseOddNum(item.value);
        o2 = parseOddNum(item.opening);
      } else if (item.eventParticipantId === null || sel === 'DRAW' || sel === 'X') {
        hX = parseOddNum(item.value);
        oX = parseOddNum(item.opening);
      }
    }

    if ((h1 === null || h2 === null) && items.length >= 2) {
      const nonDraw = items.filter(
        (it) =>
          it.eventParticipantId !== null &&
          (it.selection || '').toUpperCase() !== 'DRAW' &&
          (it.selection || '').toUpperCase() !== 'X'
      );
      if (nonDraw.length === 2) {
        if (h1 === null) {
          h1 = parseOddNum(nonDraw[0]?.value);
          o1 = parseOddNum(nonDraw[0]?.opening);
        }
        if (h2 === null) {
          h2 = parseOddNum(nonDraw[1]?.value);
          o2 = parseOddNum(nonDraw[1]?.opening);
        }
      } else if (items.length === 3 && h1 === null && h2 === null) {
        h1 = parseOddNum(items[0]?.value);
        o1 = parseOddNum(items[0]?.opening);
        h2 = parseOddNum(items[1]?.value);
        o2 = parseOddNum(items[1]?.opening);
        if (hX === null) {
          hX = parseOddNum(items[2]?.value);
          oX = parseOddNum(items[2]?.opening);
        }
      }
    }

    return { h1, hX, h2, o1, oX, o2 };
  };

  let bestPartialHda: {
    h1: number | null;
    hX: number | null;
    h2: number | null;
    o1: number | null;
    oX: number | null;
    o2: number | null;
    bookie: string | null;
  } | null = null;

  for (const hda of orderCandidates('HOME_DRAW_AWAY')) {
    if (!hda.odds) continue;
    const ext = extractHdaFromCandidate(hda.odds);
    const bk =
      hda.bookmakerId && bookieNames.has(hda.bookmakerId)
        ? bookieNames.get(hda.bookmakerId) || null
        : null;

    if (ext.h1 !== null && ext.hX !== null && ext.h2 !== null) {
      odd1 = ext.h1;
      oddX = ext.hX;
      odd2 = ext.h2;
      open1 = ext.o1;
      openX = ext.oX;
      open2 = ext.o2;
      bookmaker = bk;
      break;
    }

    if (
      !bestPartialHda &&
      (ext.h1 !== null || ext.hX !== null || ext.h2 !== null)
    ) {
      bestPartialHda = { ...ext, bookie: bk };
    }
  }

  if (odd1 === null && oddX === null && odd2 === null && bestPartialHda) {
    odd1 = bestPartialHda.h1;
    oddX = bestPartialHda.hX;
    odd2 = bestPartialHda.h2;
    open1 = bestPartialHda.o1;
    openX = bestPartialHda.oX;
    open2 = bestPartialHda.o2;
    bookmaker = bestPartialHda.bookie;
  }

  let over25: number | null = null;
  let under25: number | null = null;
  for (const ou of orderCandidates('OVER_UNDER')) {
    if (!ou.odds) continue;
    let candOver: number | null = null;
    let candUnder: number | null = null;
    for (const item of ou.odds) {
      if (Number(item.handicap?.value) === 2.5) {
        if (item.selection === 'OVER') candOver = parseOddNum(item.value);
        else if (item.selection === 'UNDER') candUnder = parseOddNum(item.value);
      }
    }
    if (candOver !== null && candUnder !== null) {
      over25 = candOver;
      under25 = candUnder;
      break;
    }
    if (over25 === null && candOver !== null) over25 = candOver;
    if (under25 === null && candUnder !== null) under25 = candUnder;
  }

  let bttsYes: number | null = null;
  let bttsNo: number | null = null;
  for (const btts of orderCandidates('BOTH_TEAMS_TO_SCORE')) {
    if (!btts.odds) continue;
    let candYes: number | null = null;
    let candNo: number | null = null;
    for (const item of btts.odds) {
      if (item.bothTeamsToScore === true) candYes = parseOddNum(item.value);
      else if (item.bothTeamsToScore === false) candNo = parseOddNum(item.value);
    }
    if (candYes !== null && candNo !== null) {
      bttsYes = candYes;
      bttsNo = candNo;
      break;
    }
    if (bttsYes === null && candYes !== null) bttsYes = candYes;
    if (bttsNo === null && candNo !== null) bttsNo = candNo;
  }

  let fallbackAsianOdds: AsianHandicapOdds | null = null;
  const ahCandidates = orderCandidates('ASIAN_HANDICAP', true);
  for (const ahMarket of ahCandidates) {
    if (!ahMarket.odds) continue;
    const ahBookieName =
      (ahMarket.bookmakerId && bookieNames.get(ahMarket.bookmakerId)) ||
      bookmaker ||
      'Bookmaker';
    const parsedAh = extractFlashscoreAsianFallback(
      ahMarket.odds,
      homeParticipantId,
      awayParticipantId,
      ahBookieName
    );
    if (parsedAh) {
      fallbackAsianOdds = parsedAh;
      break;
    }
  }

  const odds: MatchOdds | null =
    odd1 === null && oddX === null && odd2 === null && over25 === null
      ? null
      : {
          odd1,
          oddX,
          odd2,
          open1,
          openX,
          open2,
          over25,
          under25,
          bttsYes,
          bttsNo,
          bookmaker,
        };

  return { odds, fallbackAsianOdds };
}

async function fetchFlashscoreMatchOdds(
  matchId: string,
  homeParticipantId: string,
  awayParticipantId: string
): Promise<{
  odds: MatchOdds | null;
  fallbackAsianOdds: AsianHandicapOdds | null;
  transientError: boolean;
}> {
  const itRes = await fetchFlashscoreOddsGraphql(matchId, 'IT', 'IT25');
  const itParsed = parseFlashscoreOddsPayload(
    itRes.payload,
    homeParticipantId,
    awayParticipantId
  );

  const hasComplete1X2 =
    itParsed.odds?.odd1 !== null &&
    itParsed.odds?.odd1 !== undefined &&
    itParsed.odds?.oddX !== null &&
    itParsed.odds?.oddX !== undefined &&
    itParsed.odds?.odd2 !== null &&
    itParsed.odds?.odd2 !== undefined;

  if (hasComplete1X2) {
    return {
      odds: itParsed.odds,
      fallbackAsianOdds: itParsed.fallbackAsianOdds,
      transientError: false,
    };
  }

  // Fallback to GB international bookmakers for cups/foreign leagues omitted by IT ADM feed
  const gbRes = await fetchFlashscoreOddsGraphql(matchId, 'GB', 'GBENG');
  const gbParsed = parseFlashscoreOddsPayload(
    gbRes.payload,
    homeParticipantId,
    awayParticipantId
  );

  let mergedOdds = itParsed.odds || gbParsed.odds;
  if (itParsed.odds && gbParsed.odds) {
    mergedOdds = {
      odd1: itParsed.odds.odd1 ?? gbParsed.odds.odd1,
      oddX: itParsed.odds.oddX ?? gbParsed.odds.oddX,
      odd2: itParsed.odds.odd2 ?? gbParsed.odds.odd2,
      open1: itParsed.odds.open1 ?? gbParsed.odds.open1,
      openX: itParsed.odds.openX ?? gbParsed.odds.openX,
      open2: itParsed.odds.open2 ?? gbParsed.odds.open2,
      over25: itParsed.odds.over25 ?? gbParsed.odds.over25,
      under25: itParsed.odds.under25 ?? gbParsed.odds.under25,
      bttsYes: itParsed.odds.bttsYes ?? gbParsed.odds.bttsYes,
      bttsNo: itParsed.odds.bttsNo ?? gbParsed.odds.bttsNo,
      bookmaker: itParsed.odds.bookmaker ?? gbParsed.odds.bookmaker,
    };
  }

  return {
    odds: mergedOdds,
    fallbackAsianOdds: itParsed.fallbackAsianOdds ?? gbParsed.fallbackAsianOdds,
    transientError: Boolean(
      !mergedOdds && (itRes.transientError || gbRes.transientError)
    ),
  };
}

async function loadLeagueStandingsByMatch(
  matchId: string,
  leagueCacheKey: string
): Promise<LeagueStandingsEntry> {
  if (leagueCacheKey) {
    const cached = leagueStandingsCache.get(leagueCacheKey);
    if (cached && Date.now() - cached.cachedAt < STANDINGS_TTL_MS) {
      return cached;
    }
    const inflight = leagueStandingsInFlight.get(leagueCacheKey);
    if (inflight) return inflight;
  }

  const fetcher = (async (): Promise<LeagueStandingsEntry> => {
    const byTeamId = new Map<string, number>();
    const byTeamNorm = new Map<string, number>();

    try {
      const text = await fetchFlashscoreFeedText(`df_to_1_${matchId}`, 5000);
      if (text && text.length > 20) {
        let tableScope = 'Overall';
        for (const block of text.split('~')) {
          const map = parseKvBlock(block);
          if (map.TZS !== undefined) {
            tableScope = map.TZS;
          }
          if (map.TR && (tableScope === 'Overall' || tableScope === '')) {
            const rank = Number.parseInt(map.TR, 10);
            if (!Number.isNaN(rank) && rank >= 1 && rank <= 200) {
              if (map.TI && !byTeamId.has(map.TI)) {
                byTeamId.set(map.TI, rank);
              }
              if (map.TN) {
                const norm = normalizeTeamForMatching(map.TN);
                if (norm && !byTeamNorm.has(norm)) {
                  byTeamNorm.set(norm, rank);
                }
              }
            }
          }
        }
      }
    } catch {
      // Cup or knockout competition without league table
    }

    const entry: LeagueStandingsEntry = {
      cachedAt: Date.now(),
      byTeamId,
      byTeamNorm,
    };
    if (leagueCacheKey) {
      leagueStandingsCache.set(leagueCacheKey, entry);
      leagueStandingsInFlight.delete(leagueCacheKey);
    }
    return entry;
  })();

  if (leagueCacheKey) {
    leagueStandingsInFlight.set(leagueCacheKey, fetcher);
  }
  return fetcher;
}

async function resolveMatchRanks(params: {
  matchId: string;
  leagueId: string;
  homeTeamId: string;
  awayTeamId: string;
  homeTeam: string;
  awayTeam: string;
}): Promise<{ homeRank: number | null; awayRank: number | null }> {
  const { matchId, leagueId, homeTeamId, awayTeamId, homeTeam, awayTeam } = params;
  if (!matchId || matchId.startsWith('espn-')) {
    return { homeRank: null, awayRank: null };
  }

  const table = await loadLeagueStandingsByMatch(matchId, leagueId);
  if (table.byTeamId.size === 0 && table.byTeamNorm.size === 0) {
    return { homeRank: null, awayRank: null };
  }

  const hRank =
    (homeTeamId && table.byTeamId.get(homeTeamId)) ||
    table.byTeamNorm.get(normalizeTeamForMatching(homeTeam)) ||
    null;

  const aRank =
    (awayTeamId && table.byTeamId.get(awayTeamId)) ||
    table.byTeamNorm.get(normalizeTeamForMatching(awayTeam)) ||
    null;

  return { homeRank: hRank, awayRank: aRank };
}

async function hydrateSingleMatch(match: MatchItem): Promise<HydrationPayload> {
  const existing = hydrationCache.get(match.id);
  if (existing) {
    const ttl = existing.hadTransientError ? 20_000 : HYDRATION_TTL_MS;
    if (Date.now() - existing.cachedAt < ttl) {
      return existing;
    }
  }

  const [formResult, oddsResult, ranksResult] = await Promise.all([
    fetchFlashscoreMatchForm(match.id, match.homeTeam, match.awayTeam),
    fetchFlashscoreMatchOdds(
      match.id,
      match.homeParticipantId || '',
      match.awayParticipantId || ''
    ),
    resolveMatchRanks({
      matchId: match.id,
      leagueId: match.leagueId || '',
      homeTeamId: match.homeTeamId || '',
      awayTeamId: match.awayTeamId || '',
      homeTeam: match.homeTeam,
      awayTeam: match.awayTeam,
    }),
  ]);

  const payload: HydrationPayload = {
    cachedAt: Date.now(),
    hadTransientError: oddsResult.transientError,
    homeRank: ranksResult.homeRank,
    awayRank: ranksResult.awayRank,
    homeOverall: formResult.homeOverall,
    awayOverall: formResult.awayOverall,
    homeSplit: formResult.homeSplit,
    awaySplit: formResult.awaySplit,
    h2hMatches: formResult.h2hMatches,
    odds: oddsResult.odds,
    fallbackAsianOdds: oddsResult.fallbackAsianOdds,
  };

  hydrationCache.set(match.id, payload);
  return payload;
}

function applyHydrationToMatch(
  match: MatchItem,
  payload: HydrationPayload,
  dateKey?: string
): MatchItem {
  const effectiveDateKey =
    dateKey || getDateKeyFromTimestampRome(match.kickoffTimestamp);

  if (match.status !== 'finished') {
    match.hydrated = true;
    match.homeRank = payload.homeRank;
    match.awayRank = payload.awayRank;
    match.homeOverall = payload.homeOverall;
    match.awayOverall = payload.awayOverall;
    match.homeSplit = payload.homeSplit;
    match.awaySplit = payload.awaySplit;
    match.h2hMatches = payload.h2hMatches;
    match.odds = payload.odds;
    recordPreMatchSnapshotForMatch(effectiveDateKey, match, {
      homeRank: payload.homeRank,
      awayRank: payload.awayRank,
      homeOverall: payload.homeOverall,
      awayOverall: payload.awayOverall,
      homeSplit: payload.homeSplit,
      awaySplit: payload.awaySplit,
    });
    return match;
  }

  match.hydrated = true;
  match.h2hMatches = payload.h2hMatches;
  match.odds = payload.odds;

  const snapMap = getOrResetTodayPreMatchMap(effectiveDateKey);
  const frozen = snapMap?.get(match.id);
  if (frozen) {
    match.homeRank = frozen.homeRank;
    match.awayRank = frozen.awayRank;
    match.homeOverall = frozen.homeOverall;
    match.awayOverall = frozen.awayOverall;
    match.homeSplit = frozen.homeSplit;
    match.awaySplit = frozen.awaySplit;
  } else {
    match.homeRank = payload.homeRank;
    match.awayRank = payload.awayRank;
    match.homeOverall = payload.homeOverall;
    match.awayOverall = payload.awayOverall;
    match.homeSplit = payload.homeSplit;
    match.awaySplit = payload.awaySplit;
  }
  return match;
}

async function runConcurrentPool<T>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<void>
): Promise<void> {
  if (items.length === 0) return;
  let cursor = 0;
  const runners = Array.from(
    { length: Math.min(concurrency, items.length) },
    async () => {
      while (cursor < items.length) {
        const idx = cursor++;
        await worker(items[idx]);
      }
    }
  );
  await Promise.all(runners);
}

function parseFlashscoreFeedMatches(text: string): MatchItem[] {
  const blocks = text.split('~');
  const matches: MatchItem[] = [];

  let currentCountryRaw = 'World';
  let currentCountryIt = 'Mondo';
  let currentLeagueId = 'global';
  let currentLeagueKey = 'world::competizione';
  let currentLeagueName = 'Competizione';
  let currentPriority = 3;
  let currentPinned = false;

  for (const block of blocks) {
    if (block.startsWith('ZA÷')) {
      const map = parseKvBlock(block);
      const rawZa = map.ZA || '';
      const rawCountry = map.ZY || rawZa.split(':')[0]?.trim() || 'World';
      currentCountryRaw = rawCountry;
      currentCountryIt = COUNTRY_IT_MAP[rawCountry] || rawCountry;

      const colonIdx = rawZa.indexOf(':');
      currentLeagueName =
        colonIdx >= 0 ? rawZa.slice(colonIdx + 1).trim() : rawZa.trim();
      currentLeagueId = map.ZEE || map.ZH || `${rawCountry}-${currentLeagueName}`;
      currentLeagueKey = makeLeagueKey(rawCountry, currentLeagueName);

      const prio = computeLeaguePriority(rawCountry, currentLeagueName, map.ZCC);
      currentPriority = prio.priority;
      currentPinned = prio.isPinned;
      continue;
    }

    if (!block.startsWith('AA÷')) continue;

    const map = parseKvBlock(block);
    const id = map.AA;
    const kickoffTs = Number(map.AD || map.ADE || 0);
    const homeTeam = cleanTeamName(map.AE || map.FH || map.CX);
    const awayTeam = cleanTeamName(map.AF || map.FK);

    if (!id || !homeTeam || !awayTeam || !kickoffTs) continue;

    const ab = map.AB || '1';
    const ac = map.AC || '1';
    let status: MatchItem['status'] = 'scheduled';
    let statusDetail: string | undefined;

    if (ab === '2') {
      status = 'live';
      statusDetail = map.BX && Number(map.BX) > 0 ? `${map.BX}'` : 'In corso';
    } else if (ab === '3') {
      status = 'finished';
      statusDetail = 'Finale';
    } else if (ac === '4' || ac === '5' || ac === '45' || ab === '4') {
      status = 'postponed';
      statusDetail = 'Rinviata';
    }

    const homeScore =
      map.AG !== undefined && map.AG !== '' ? Number.parseInt(map.AG, 10) : null;
    const awayScore =
      map.AH !== undefined && map.AH !== '' ? Number.parseInt(map.AH, 10) : null;

    const match: MatchItem = {
      id,
      kickoffTimestamp: kickoffTs,
      kickoffTime: formatTimeRome(kickoffTs),
      status,
      statusDetail,
      homeScore: Number.isNaN(homeScore as number) ? null : homeScore,
      awayScore: Number.isNaN(awayScore as number) ? null : awayScore,
      country: currentCountryIt,
      countryRaw: currentCountryRaw,
      leagueId: currentLeagueId,
      leagueKey: currentLeagueKey,
      leagueName: currentLeagueName,
      leaguePriority: currentPriority,
      isPinnedLeague: currentPinned,
      homeTeam,
      homeCode: makeTeamCode(homeTeam, map.WM),
      homeTeamId: map.PX || '',
      homeParticipantId: map.JA || '',
      awayTeam,
      awayCode: makeTeamCode(awayTeam, map.WN),
      awayTeamId: map.PY || '',
      awayParticipantId: map.JB || '',
      homeRank: null,
      awayRank: null,
      hydrated: false,
      homeOverall: null,
      awayOverall: null,
      homeSplit: null,
      awaySplit: null,
      h2hMatches: [],
      odds: null,
      asianOdds: null,
      source: 'flashscore',
    };

    matches.push(match);
  }

  return matches;
}

async function fetchRawFlashscoreFeed(
  fsDayOffset: number,
  fsTzOffset: number
): Promise<MatchItem[]> {
  if (fsDayOffset < -7 || fsDayOffset > 7) return [];
  const text = await fetchFlashscoreFeedText(
    `f_1_${fsDayOffset}_${fsTzOffset}_en_1`,
    7500
  );
  if (!text || text.length < 30 || !text.includes('~')) {
    return [];
  }
  return parseFlashscoreFeedMatches(text);
}

function getDominantRomeDateKey(matches: MatchItem[]): string | null {
  if (matches.length === 0) return null;
  const counts = new Map<string, number>();
  let bestKey: string | null = null;
  let bestCount = 0;

  for (const m of matches) {
    const dk = getDateKeyFromTimestampRome(m.kickoffTimestamp);
    const next = (counts.get(dk) || 0) + 1;
    counts.set(dk, next);
    if (next > bestCount) {
      bestCount = next;
      bestKey = dk;
    }
  }
  return bestKey;
}

async function fetchFlashscoreMatchesForDateKey(
  targetDateKey: string
): Promise<MatchItem[]> {
  const todayKey = getTodayDateKeyRome();
  const nominalDay = diffIsoDateKeys(targetDateKey, todayKey);

  // Flashscore daily feed covers [-7, +7] days around today
  if (nominalDay < -8 || nominalDay > 8) {
    throw new Error(`Date ${targetDateKey} outside Flashscore [-7, +7] window`);
  }

  // Flashscore feed timezone parameter has base 0 = UTC+1 (CET); CEST (UTC+2) = 1
  const fsTz = getRomeUtcOffsetHoursForDateKey(targetDateKey) - 1;
  const initialDay = Math.max(-7, Math.min(7, nominalDay));
  const primaryList = await fetchRawFlashscoreFeed(initialDay, fsTz);

  const mergedById = new Map<string, MatchItem>();
  for (const m of primaryList) {
    mergedById.set(m.id, m);
  }

  // Self-verify dominant Europe/Rome calendar date (handles 00:00-01:00 rollover & DST edges)
  const dominantKey = getDominantRomeDateKey(primaryList);
  if (dominantKey && dominantKey !== targetDateKey) {
    const correction = diffIsoDateKeys(targetDateKey, dominantKey);
    if (Math.abs(correction) >= 1 && Math.abs(correction) <= 2) {
      const correctedDay = initialDay + correction;
      if (correctedDay >= -7 && correctedDay <= 7 && correctedDay !== initialDay) {
        const correctedList = await fetchRawFlashscoreFeed(correctedDay, fsTz);
        for (const m of correctedList) {
          mergedById.set(m.id, m);
        }
      }
    }
  }

  // Filter strictly to matches kicking off on targetDateKey in Europe/Rome (00:00 - 23:59)
  const matches = Array.from(mergedById.values()).filter(
    (m) => getDateKeyFromTimestampRome(m.kickoffTimestamp) === targetDateKey
  );

  if (matches.length === 0) {
    throw new Error(`No Flashscore matches available for ${targetDateKey}`);
  }

  matches.sort((a, b) => {
    if (a.leaguePriority !== b.leaguePriority) {
      return a.leaguePriority - b.leaguePriority;
    }
    if (a.isPinnedLeague !== b.isPinnedLeague) {
      return a.isPinnedLeague ? -1 : 1;
    }
    if (a.kickoffTimestamp !== b.kickoffTimestamp) {
      return a.kickoffTimestamp - b.kickoffTimestamp;
    }
    return a.leagueName.localeCompare(b.leagueName);
  });

  return matches;
}

// Secondary Live & Extended-Date Connector via ESPN Public Soccer API
async function fetchEspnBackupMatchesByDateKey(
  targetDateKey: string
): Promise<MatchItem[]> {
  const dateParam = targetDateKey.replace(/-/g, '');

  const leagues = [
    { slug: 'ita.1', country: 'Italia', countryRaw: 'Italy', name: 'Serie A', prio: 1, pinned: true },
    { slug: 'ita.2', country: 'Italia', countryRaw: 'Italy', name: 'Serie B', prio: 1, pinned: true },
    { slug: 'ita.coppa_italia', country: 'Italia', countryRaw: 'Italy', name: 'Coppa Italia', prio: 1, pinned: true },
    { slug: 'uefa.champions', country: 'Europa', countryRaw: 'Europe', name: 'Champions League', prio: 1, pinned: true },
    { slug: 'uefa.europa', country: 'Europa', countryRaw: 'Europe', name: 'Europa League', prio: 1, pinned: true },
    { slug: 'uefa.europa.conf', country: 'Europa', countryRaw: 'Europe', name: 'Conference League', prio: 1, pinned: true },
    { slug: 'eng.1', country: 'Inghilterra', countryRaw: 'England', name: 'Premier League', prio: 1, pinned: true },
    { slug: 'eng.2', country: 'Inghilterra', countryRaw: 'England', name: 'Championship', prio: 1, pinned: true },
    { slug: 'eng.league_cup', country: 'Inghilterra', countryRaw: 'England', name: 'EFL Cup', prio: 1, pinned: true },
    { slug: 'esp.1', country: 'Spagna', countryRaw: 'Spain', name: 'LaLiga', prio: 1, pinned: true },
    { slug: 'ger.1', country: 'Germania', countryRaw: 'Germany', name: 'Bundesliga', prio: 1, pinned: true },
    { slug: 'fra.1', country: 'Francia', countryRaw: 'France', name: 'Ligue 1', prio: 1, pinned: true },
    { slug: 'ned.1', country: 'Paesi Bassi', countryRaw: 'Netherlands', name: 'Eredivisie', prio: 2, pinned: true },
    { slug: 'por.1', country: 'Portogallo', countryRaw: 'Portugal', name: 'Liga Portugal', prio: 2, pinned: true },
    { slug: 'bra.1', country: 'Brasile', countryRaw: 'Brazil', name: 'Serie A', prio: 2, pinned: true },
  ];

  const resultsById = new Map<string, MatchItem>();

  await Promise.all(
    leagues.map(async (lg) => {
      try {
        const res = await fetchWithTimeout(
          `https://site.api.espn.com/apis/site/v2/sports/soccer/${lg.slug}/scoreboard?dates=${dateParam}`,
          {},
          5500
        );
        if (!res.ok) return;
        const data = (await res.json()) as {
          events?: Array<{
            id?: string;
            date?: string;
            competitions?: Array<{
              status?: { type?: { state?: string; shortDetail?: string } };
              odds?: Array<{
                provider?: { name?: string };
                overUnder?: number;
                homeTeamOdds?: { moneyLine?: number };
                awayTeamOdds?: { moneyLine?: number };
                drawOdds?: { moneyLine?: number };
              }>;
              competitors?: Array<{
                homeAway?: string;
                form?: string;
                score?: string;
                team?: { displayName?: string; abbreviation?: string; id?: string };
              }>;
            }>;
          }>;
        };

        for (const ev of data.events ?? []) {
          if (!ev.date || !ev.id) continue;
          const ts = Math.floor(new Date(ev.date).getTime() / 1000);
          if (getDateKeyFromTimestampRome(ts) !== targetDateKey) continue;

          const comp = ev.competitions?.[0];
          if (!comp?.competitors || comp.competitors.length < 2) continue;
          const homeC =
            comp.competitors.find((c) => c.homeAway === 'home') || comp.competitors[0];
          const awayC =
            comp.competitors.find((c) => c.homeAway === 'away') || comp.competitors[1];

          const parseFormStr = (f?: string): TeamFormSummary | null => {
            if (!f) return null;
            const chars = f
              .toUpperCase()
              .split('')
              .filter((ch) => ch === 'W' || ch === 'D' || ch === 'L')
              .slice(0, 5);
            if (chars.length === 0) return null;
            const form: MatchOutcomeCode[] = chars.map((ch) =>
              ch === 'W' ? 'V' : ch === 'D' ? 'N' : 'P'
            );
            const pts = form.reduce(
              (acc, o) => acc + (o === 'V' ? 3 : o === 'N' ? 1 : 0),
              0
            );
            return {
              ppg: Number((pts / form.length).toFixed(2)),
              matchesCount: form.length,
              points: pts,
              form,
              goalsFor: 0,
              goalsAgainst: 0,
              avgTotalGoals: null,
              recentMatches: [],
            };
          };

          const mlToDec = (ml?: number): number | null => {
            if (typeof ml !== 'number' || ml === 0) return null;
            const dec = ml > 0 ? 1 + ml / 100 : 1 + 100 / Math.abs(ml);
            return Number(dec.toFixed(2));
          };

          const rawOdds = comp.odds?.[0];
          const odds: MatchOdds | null = rawOdds
            ? {
                odd1: mlToDec(rawOdds.homeTeamOdds?.moneyLine),
                oddX: mlToDec(rawOdds.drawOdds?.moneyLine),
                odd2: mlToDec(rawOdds.awayTeamOdds?.moneyLine),
                over25: rawOdds.overUnder === 2.5 ? 1.9 : null,
                under25: rawOdds.overUnder === 2.5 ? 1.9 : null,
                bttsYes: null,
                bttsNo: null,
                bookmaker: rawOdds.provider?.name || null,
              }
            : null;

          const st = comp.status?.type?.state;
          const status: MatchItem['status'] =
            st === 'in' ? 'live' : st === 'post' ? 'finished' : 'scheduled';

          const homeOverall = parseFormStr(homeC.form);
          const awayOverall = parseFormStr(awayC.form);
          const matchId = `espn-${ev.id}`;

          resultsById.set(matchId, {
            id: matchId,
            kickoffTimestamp: ts,
            kickoffTime: formatTimeRome(ts),
            status,
            statusDetail:
              status === 'finished' ? 'Finale' : comp.status?.type?.shortDetail,
            homeScore: homeC.score !== undefined ? Number(homeC.score) : null,
            awayScore: awayC.score !== undefined ? Number(awayC.score) : null,
            country: lg.country,
            countryRaw: lg.countryRaw,
            leagueId: lg.slug,
            leagueKey: makeLeagueKey(lg.countryRaw, lg.name),
            leagueName: lg.name,
            leaguePriority: lg.prio,
            isPinnedLeague: lg.pinned,
            homeTeam: homeC.team?.displayName || 'Casa',
            homeCode: makeTeamCode(
              homeC.team?.displayName || 'CAS',
              homeC.team?.abbreviation
            ),
            homeTeamId: homeC.team?.id || '',
            homeParticipantId: homeC.team?.id || '',
            awayTeam: awayC.team?.displayName || 'Ospite',
            awayCode: makeTeamCode(
              awayC.team?.displayName || 'OSP',
              awayC.team?.abbreviation
            ),
            awayTeamId: awayC.team?.id || '',
            awayParticipantId: awayC.team?.id || '',
            homeRank: null,
            awayRank: null,
            hydrated: true,
            homeOverall,
            awayOverall,
            homeSplit: homeOverall,
            awaySplit: awayOverall,
            h2hMatches: [],
            odds,
            asianOdds: null,
            source: 'live-backup',
          });
        }
      } catch {
        // Ignore single league failure
      }
    })
  );

  const results = Array.from(resultsById.values());
  results.sort((a, b) => a.kickoffTimestamp - b.kickoffTimestamp);
  return results;
}

export async function getDailyMatchesByDateKey(
  targetDateKey: string,
  forceRefresh = false
): Promise<DailyCacheEntry> {
  const existing = dailyCache.get(targetDateKey);
  if (existing) {
    for (const prevMatch of existing.matches) {
      if (prevMatch.hydrated && prevMatch.status !== 'finished') {
        recordPreMatchSnapshotForMatch(targetDateKey, prevMatch, {
          homeRank: prevMatch.homeRank,
          awayRank: prevMatch.awayRank,
          homeOverall: prevMatch.homeOverall,
          awayOverall: prevMatch.awayOverall,
          homeSplit: prevMatch.homeSplit,
          awaySplit: prevMatch.awaySplit,
        });
      }
    }
  }

  if (!forceRefresh && existing && Date.now() - existing.fetchedAt < DAILY_TTL_MS) {
    for (const m of existing.matches) {
      if (!m.hydrated) {
        const h = hydrationCache.get(m.id);
        if (h) applyHydrationToMatch(m, h, targetDateKey);
      } else {
        applyPreMatchSnapshotIfFinished(targetDateKey, m);
      }
    }
    return existing;
  }

  let source: 'flashscore' | 'live-backup' = 'flashscore';

  const [matchesResult, stEntries] = await Promise.all([
    fetchFlashscoreMatchesForDateKey(targetDateKey).catch(async () => {
      source = 'live-backup';
      return fetchEspnBackupMatchesByDateKey(targetDateKey);
    }),
    fetchScoreTrendWindowByDateKey(targetDateKey, forceRefresh),
  ]);

  const matches = matchesResult;
  const scoreTrendMatchedCount = attachScoreTrendToMatches(matches, stEntries);

  for (const m of matches) {
    if (m.hydrated && m.status !== 'finished') {
      recordPreMatchSnapshotForMatch(targetDateKey, m, {
        homeRank: m.homeRank,
        awayRank: m.awayRank,
        homeOverall: m.homeOverall,
        awayOverall: m.awayOverall,
        homeSplit: m.homeSplit,
        awaySplit: m.awaySplit,
      });
    } else if (m.status === 'finished') {
      applyPreMatchSnapshotIfFinished(targetDateKey, m);
    }

    const cached = hydrationCache.get(m.id);
    if (cached && Date.now() - cached.cachedAt < HYDRATION_TTL_MS) {
      applyHydrationToMatch(m, cached, targetDateKey);
    }
  }

  if (source === 'flashscore') {
    const initialCount = IS_SERVERLESS ? 10 : 28;
    const unhydratedPriority = matches.filter((m) => !m.hydrated).slice(0, initialCount);

    const hydratePromise = runConcurrentPool(unhydratedPriority, 8, async (match) => {
      const payload = await hydrateSingleMatch(match);
      applyHydrationToMatch(match, payload, targetDateKey);
    });

    if (IS_SERVERLESS) {
      await Promise.race([
        hydratePromise,
        new Promise<void>((resolve) => setTimeout(resolve, 3800)),
      ]);
    } else {
      await hydratePromise;
      const backgroundQueue = matches.filter((m) => !m.hydrated).slice(0, 60);
      if (backgroundQueue.length > 0) {
        void runConcurrentPool(backgroundQueue, 4, async (match) => {
          const payload = await hydrateSingleMatch(match);
          applyHydrationToMatch(match, payload, targetDateKey);
        });
      }
    }
  }

  const entry: DailyCacheEntry = {
    fetchedAt: Date.now(),
    dateKey: targetDateKey,
    dateLabel: getDateLabelForDateKey(targetDateKey),
    source,
    scoreTrendMatchedCount,
    matches,
  };

  dailyCache.set(targetDateKey, entry);
  return entry;
}

export async function getDailyMatchesWithHydration(
  dayOffset: number,
  forceRefresh = false
): Promise<DailyCacheEntry> {
  return getDailyMatchesByDateKey(getDateKeyForOffset(dayOffset), forceRefresh);
}

async function fetchFlashscoreDirectResult(matchId: string): Promise<{
  status: MatchItem['status'] | null;
  homeScore: number | null;
  awayScore: number | null;
}> {
  if (!matchId || matchId.startsWith('espn-') || matchId.startsWith('espn_')) {
    return { status: null, homeScore: null, awayScore: null };
  }
  try {
    const text = await fetchFlashscoreFeedText(`dc_1_${matchId}`, 5000);
    if (!text || text.length < 8) {
      return { status: null, homeScore: null, awayScore: null };
    }

    const firstBlock = text.split('~')[0] || '';
    const map = parseKvBlock(firstBlock);
    const da = map.DA || '';
    const db = map.DB || '';

    let status: MatchItem['status'] | null = null;
    if (da === '3') status = 'finished';
    else if (da === '2') status = 'live';
    else if (da === '4' || db === '4' || db === '5' || db === '45') status = 'postponed';
    else if (da === '1') status = 'scheduled';

    const hRaw =
      map.DE !== undefined && map.DE !== '' ? Number.parseInt(map.DE, 10) : null;
    const aRaw =
      map.DF !== undefined && map.DF !== '' ? Number.parseInt(map.DF, 10) : null;

    return {
      status,
      homeScore: hRaw !== null && !Number.isNaN(hRaw) ? hRaw : null,
      awayScore: aRaw !== null && !Number.isNaN(aRaw) ? aRaw : null,
    };
  } catch {
    return { status: null, homeScore: null, awayScore: null };
  }
}

// ============================================================================
// Shared HTTP Endpoint Handlers (Express + Vercel Serverless Compatible)
// ============================================================================
export async function handleGetMatches(
  req: IncomingMessage,
  res: ServerResponse
): Promise<void> {
  try {
    const parsedUrl = new URL(req.url || '/', 'http://localhost');
    const todayKey = getTodayDateKeyRome();
    const rawDate = (parsedUrl.searchParams.get('date') || '').trim();

    let dayOffset = 0;
    let targetDateKey = todayKey;

    if (parseIsoDateKeyParts(rawDate)) {
      const rawDiff = diffIsoDateKeys(rawDate, todayKey);
      dayOffset = Math.max(
        MIN_ALLOWED_DAY_OFFSET,
        Math.min(MAX_ALLOWED_DAY_OFFSET, rawDiff)
      );
      targetDateKey = shiftIsoDateKey(todayKey, dayOffset);
    } else {
      const rawDay = Number.parseInt(parsedUrl.searchParams.get('day') ?? '0', 10);
      dayOffset = Number.isNaN(rawDay)
        ? 0
        : Math.max(MIN_ALLOWED_DAY_OFFSET, Math.min(MAX_ALLOWED_DAY_OFFSET, rawDay));
      targetDateKey = shiftIsoDateKey(todayKey, dayOffset);
    }

    const forceRefresh = parsedUrl.searchParams.get('refresh') === '1';

    const entry = await getDailyMatchesByDateKey(targetDateKey, forceRefresh);
    const hydratedCount = entry.matches.filter((m) => m.hydrated).length;

    const response: MatchesResponse = {
      dayOffset,
      dateKey: entry.dateKey,
      dateLabel: entry.dateLabel,
      fetchedAt: new Date(entry.fetchedAt).toISOString(),
      totalMatches: entry.matches.length,
      hydratedCount,
      scoreTrendMatchedCount: entry.scoreTrendMatchedCount,
      source: entry.source,
      matches: entry.matches,
    };

    const cacheHeaders: Record<string, string> = forceRefresh
      ? { 'Cache-Control': 'no-store' }
      : { 'Cache-Control': 'public, s-maxage=60, stale-while-revalidate=120' };

    sendJson(res, 200, response, cacheHeaders);
  } catch (error) {
    console.error('Error in GET /api/matches:', error);
    sendJson(res, 500, {
      error: 'Impossibile recuperare il palinsesto giornaliero in questo momento.',
    });
  }
}

export async function handleHydrateMatches(
  req: IncomingMessage & { body?: unknown },
  res: ServerResponse
): Promise<void> {
  try {
    const body = await readJsonBody(req);
    const rawIds = body.matchIds;
    const rawItems = body.items;
    const rawDateKey = typeof body.dateKey === 'string' ? body.dateKey.trim() : '';
    const dayOffset = Number.parseInt(String(body.dayOffset ?? '0'), 10) || 0;

    const effectiveBodyDateKey = parseIsoDateKeyParts(rawDateKey)
      ? rawDateKey
      : undefined;

    // Stateless fast path (ideal for Vercel Serverless): client provides match stubs directly
    if (Array.isArray(rawItems) && rawItems.length > 0) {
      const targets: MatchItem[] = rawItems
        .filter(
          (it): it is MatchItem =>
            Boolean(it) &&
            typeof (it as MatchItem).id === 'string' &&
            typeof (it as MatchItem).homeTeam === 'string' &&
            typeof (it as MatchItem).awayTeam === 'string'
        )
        .slice(0, 25)
        .map((m) => ({ ...m }));

      await runConcurrentPool(targets, 12, async (match) => {
        if (match.source === 'flashscore') {
          const payload = await hydrateSingleMatch(match);
          applyHydrationToMatch(match, payload, effectiveBodyDateKey);
        }
      });

      sendJson(res, 200, { matches: targets });
      return;
    }

    if (!Array.isArray(rawIds) || rawIds.length === 0) {
      sendJson(res, 200, { matches: [] });
      return;
    }

    const ids = rawIds
      .filter((id): id is string => typeof id === 'string' && id.length > 0)
      .slice(0, 25);

    const targetDateKey = effectiveBodyDateKey ?? getDateKeyForOffset(dayOffset);

    let entry = dailyCache.get(targetDateKey);
    if (!entry) {
      entry = await getDailyMatchesByDateKey(targetDateKey, false);
    }

    const matchMap = new Map(entry.matches.map((m) => [m.id, m]));
    const targets = ids
      .map((id) => matchMap.get(id))
      .filter((m): m is MatchItem => Boolean(m));

    await runConcurrentPool(targets, 12, async (match) => {
      if (match.source === 'flashscore') {
        const payload = await hydrateSingleMatch(match);
        applyHydrationToMatch(match, payload, targetDateKey);
      }
    });

    sendJson(res, 200, { matches: targets });
  } catch (error) {
    console.error('Error in POST /api/matches/hydrate:', error);
    sendJson(res, 500, {
      error: 'Errore durante il caricamento dettagli PPG e quote.',
    });
  }
}

export async function handleSyncResults(
  req: IncomingMessage & { body?: unknown },
  res: ServerResponse
): Promise<void> {
  try {
    const body = await readJsonBody(req);
    const rawDateKey = String(body.dateKey ?? '').trim();
    const rawItems = body.items;

    if (!/^\d{4}-\d{2}-\d{2}$/.test(rawDateKey) || !Array.isArray(rawItems)) {
      sendJson(res, 400, { error: 'Parametri sync-results non validi.' });
      return;
    }

    const items = rawItems
      .filter(
        (it): it is {
          matchId: string;
          kickoffTimestamp: number;
          homeTeam: string;
          awayTeam: string;
        } =>
          Boolean(it) &&
          typeof (it as { matchId?: unknown }).matchId === 'string' &&
          typeof (it as { homeTeam?: unknown }).homeTeam === 'string' &&
          typeof (it as { awayTeam?: unknown }).awayTeam === 'string'
      )
      .slice(0, 60);

    if (items.length === 0) {
      sendJson(res, 200, { synced: [] });
      return;
    }

    const stEntries = await fetchScoreTrendWindowByDateKey(rawDateKey, true);
    const synced: SyncedMatchPayload[] = [];

    await runConcurrentPool(items, 12, async (item) => {
      const [directRes, formRes, oddsRes, ranksRes] = await Promise.all([
        fetchFlashscoreDirectResult(item.matchId),
        fetchFlashscoreMatchForm(item.matchId, item.homeTeam, item.awayTeam),
        fetchFlashscoreMatchOdds(item.matchId, '', ''),
        resolveMatchRanks({
          matchId: item.matchId,
          leagueId: '',
          homeTeamId: '',
          awayTeamId: '',
          homeTeam: item.homeTeam,
          awayTeam: item.awayTeam,
        }),
      ]);

      const stAsian = findScoreTrendAsianForTeamPair(
        item.homeTeam,
        item.awayTeam,
        Number(item.kickoffTimestamp) || 0,
        stEntries
      );

      const status = directRes.status || 'scheduled';
      const frozenSnap =
        status === 'finished'
          ? getOrResetTodayPreMatchMap(rawDateKey)?.get(item.matchId)
          : undefined;

      synced.push({
        matchId: item.matchId,
        status,
        homeScore: directRes.homeScore,
        awayScore: directRes.awayScore,
        homeRank: frozenSnap ? frozenSnap.homeRank : ranksRes.homeRank,
        awayRank: frozenSnap ? frozenSnap.awayRank : ranksRes.awayRank,
        homeOverallPPG: frozenSnap
          ? (frozenSnap.homeOverall?.ppg ?? null)
          : (formRes.homeOverall?.ppg ?? null),
        awayOverallPPG: frozenSnap
          ? (frozenSnap.awayOverall?.ppg ?? null)
          : (formRes.awayOverall?.ppg ?? null),
        homeSplitPPG: frozenSnap
          ? (frozenSnap.homeSplit?.ppg ?? null)
          : (formRes.homeSplit?.ppg ?? null),
        awaySplitPPG: frozenSnap
          ? (frozenSnap.awaySplit?.ppg ?? null)
          : (formRes.awaySplit?.ppg ?? null),
        homeForm: frozenSnap
          ? (frozenSnap.homeOverall?.form.join('-') ?? '')
          : (formRes.homeOverall?.form.join('-') ?? ''),
        awayForm: frozenSnap
          ? (frozenSnap.awayOverall?.form.join('-') ?? '')
          : (formRes.awayOverall?.form.join('-') ?? ''),
        odds: oddsRes.odds,
        asianOdds: stAsian,
      });
    });

    sendJson(res, 200, { synced });
  } catch (error) {
    console.error('Error in POST /api/matches/sync-results:', error);
    sendJson(res, 500, {
      error: 'Impossibile sincronizzare i risultati finali in questo momento.',
    });
  }
}
