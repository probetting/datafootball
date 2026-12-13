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
  homeRank: number | null;
  awayRank: number | null;
  homeOverall: TeamFormSummary | null;
  awayOverall: TeamFormSummary | null;
  homeSplit: TeamFormSummary | null;
  awaySplit: TeamFormSummary | null;
  h2hMatches: PastMatchRecord[];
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
  odds: MatchOdds | null;
  asianOdds: AsianHandicapOdds | null;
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
  hasPpgSnapshot?: boolean;
  homeRank: number | null;
  awayRank: number | null;
  homeOverall: TeamFormSummary | null;
  awayOverall: TeamFormSummary | null;
  homeSplit: TeamFormSummary | null;
  awaySplit: TeamFormSummary | null;
  odds?: MatchOdds | null;
  asianOdds?: AsianHandicapOdds | null;
}

const hydrationCache = new Map<string, HydrationPayload>();
const leagueStandingsCache = new Map<string, LeagueStandingsEntry>();
const leagueStandingsInFlight = new Map<string, Promise<LeagueStandingsEntry>>();
const dailyCache = new Map<string, DailyCacheEntry>();
const dailyInFlight = new Map<string, Promise<DailyCacheEntry>>();
const dailyPreMatchSnapshot = new Map<string, Map<string, DailyPreMatchSnapshot>>();
const scoreTrendCache = new Map<
  string,
  { fetchedAt: number; items: ScoreTrendMatchEntry[] }
>();

const HYDRATION_TTL_MS = 20 * 60 * 1000;
const STANDINGS_TTL_MS = 30 * 60 * 1000;
const DAILY_TTL_MS = 4 * 60 * 1000;

function pruneInMemoryCaches(): void {
  const now = Date.now();
  if (hydrationCache.size > 1500) {
    for (const [k, v] of hydrationCache) {
      if (now - v.cachedAt >= HYDRATION_TTL_MS) {
        hydrationCache.delete(k);
      }
      if (hydrationCache.size <= 1000) break;
    }
    while (hydrationCache.size > 1500) {
      const oldestKey = hydrationCache.keys().next().value;
      if (oldestKey === undefined) break;
      hydrationCache.delete(oldestKey);
    }
  }

  if (leagueStandingsCache.size > 400) {
    for (const [k, v] of leagueStandingsCache) {
      if (now - v.cachedAt >= STANDINGS_TTL_MS) {
        leagueStandingsCache.delete(k);
      }
      if (leagueStandingsCache.size <= 250) break;
    }
  }

  if (dailyCache.size > 20) {
    for (const [k, v] of dailyCache) {
      if (now - v.fetchedAt >= DAILY_TTL_MS * 6) {
        dailyCache.delete(k);
      }
      if (dailyCache.size <= 14) break;
    }
  }

  if (scoreTrendCache.size > 24) {
    for (const [k, v] of scoreTrendCache) {
      if (now - v.fetchedAt >= DAILY_TTL_MS * 6) {
        scoreTrendCache.delete(k);
      }
      if (scoreTrendCache.size <= 16) break;
    }
  }
}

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
  data: {
    homeRank: number | null;
    awayRank: number | null;
    homeOverall: TeamFormSummary | null;
    awayOverall: TeamFormSummary | null;
    homeSplit: TeamFormSummary | null;
    awaySplit: TeamFormSummary | null;
  }
): void {
  if (match.status === 'finished' || !hasAnyPpgOrRank(data)) return;
  const map = getOrResetTodayPreMatchMap(dateKey);
  if (!map) return;
  const existing = map.get(match.id);
  map.set(match.id, {
    hasPpgSnapshot: true,
    homeRank: data.homeRank,
    awayRank: data.awayRank,
    homeOverall: data.homeOverall,
    awayOverall: data.awayOverall,
    homeSplit: data.homeSplit,
    awaySplit: data.awaySplit,
    odds: existing?.odds ?? match.odds ?? null,
    asianOdds: existing?.asianOdds ?? match.asianOdds ?? null,
  });
}

function recordPreMatchOddsSnapshotForMatch(
  dateKey: string,
  match: MatchItem
): void {
  if (!match.odds && !match.asianOdds) return;
  const map = getOrResetTodayPreMatchMap(dateKey);
  if (!map) return;
  const existing = map.get(match.id);
  const nextOdds = existing?.odds ?? match.odds ?? null;
  const nextAsianOdds = existing?.asianOdds ?? match.asianOdds ?? null;
  if (
    existing &&
    existing.odds === nextOdds &&
    existing.asianOdds === nextAsianOdds
  ) {
    return;
  }
  map.set(match.id, {
    hasPpgSnapshot: existing?.hasPpgSnapshot ?? false,
    homeRank: existing?.homeRank ?? match.homeRank,
    awayRank: existing?.awayRank ?? match.awayRank,
    homeOverall: existing?.homeOverall ?? match.homeOverall,
    awayOverall: existing?.awayOverall ?? match.awayOverall,
    homeSplit: existing?.homeSplit ?? match.homeSplit,
    awaySplit: existing?.awaySplit ?? match.awaySplit,
    odds: nextOdds,
    asianOdds: nextAsianOdds,
  });
}

function applyAndFreezePreMatchOddsForMatch(
  dateKey: string,
  match: MatchItem
): MatchItem {
  const map = getOrResetTodayPreMatchMap(dateKey);
  if (!map) return match;
  const snap = map.get(match.id);
  if (snap?.odds) {
    match.odds = snap.odds;
  }
  if (snap?.asianOdds) {
    match.asianOdds = snap.asianOdds;
  }
  if ((match.odds && !snap?.odds) || (match.asianOdds && !snap?.asianOdds)) {
    recordPreMatchOddsSnapshotForMatch(dateKey, match);
  }
  return match;
}

function applyPreMatchSnapshotIfFinished(
  dateKey: string,
  match: MatchItem
): MatchItem {
  if (match.status !== 'finished') return match;
  const map = getOrResetTodayPreMatchMap(dateKey);
  const snap = map?.get(match.id);
  if (!snap || !snap.hasPpgSnapshot) return match;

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
  const folded = name
    .toLowerCase()
    .replace(/ø/g, 'o')
    .replace(/æ/g, 'ae')
    .replace(/œ/g, 'oe')
    .replace(/ß/g, 'ss')
    .replace(/ł/g, 'l')
    .replace(/đ/g, 'd')
    .replace(/ı/g, 'i')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();

  const preCleaned = folded
    .replace(/^m\.\s+/, 'maccabi ')
    .replace(/^h\.\s+/, 'hapoel ')
    .replace(/\bdyn\.?\b/g, ' dynamo ')
    .replace(/\bdin\.?\b/g, ' dynamo ')
    .replace(/\bkiev\b/g, ' kyiv ')
    .replace(/\(w\)|\(f\)|\bwomen\b|\bfemminile\b|\bladies\b/g, ' ')
    .replace(/\s+w$/g, ' ')
    .replace(/\bb\.?\s*monchengladbach\b|\bm['’]?\s*gladbach\b|\bmonchengladbach\b/g, ' borussia gladbach ')
    .replace(/\bborussia\s+m\s+gladbach\b|\bborussia\s+monchengladbach\b/g, ' borussia gladbach ')
    .replace(/\bnec\s+nijmegen\b|\bnijmegen\b/g, ' nec ')
    .replace(/\bb\.?\s*dortmund\b/g, ' borussia dortmund ')
    .replace(/\bwolverhampton\s+wanderers\b|\bwolves\b/g, ' wolverhampton ')
    .replace(/\btottenham\s+hotspur\b|\bspurs\b/g, ' tottenham ')
    .replace(/\bman\.?\s*utd\b|\bmanchester\s+utd\b/g, ' manchester united ')
    .replace(/\bman\.?\s*city\b/g, ' manchester city ')
    .replace(/\bparis\s+saint[-\s]+germain\b|\bparis\s+sg\b/g, ' psg ')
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
type ScoreTrendRaw1X2Triplet = {
  home?: string | number;
  draw?: string | number;
  away?: string | number;
};

type ScoreTrendRawHandicapPair = {
  home?: string | number;
  away?: string | number;
};

type ScoreTrendRawOverUnderPair = {
  over?: string | number;
  under?: string | number;
};

type ScoreTrendRawBookieData = {
  handicap1_2start?: ScoreTrendRawHandicapPair;
  odds1_2start?: ScoreTrendRawHandicapPair;
  time1_2start?: string;
  handicapEnd1_2?: ScoreTrendRawHandicapPair;
  oddsEnd1_2?: ScoreTrendRawHandicapPair;
  timeEnd1_2?: string;
  handicap1_5start?: ScoreTrendRawHandicapPair;
  odds1_5start?: ScoreTrendRawHandicapPair;
  handicapEnd1_5?: ScoreTrendRawHandicapPair;
  oddsEnd1_5?: ScoreTrendRawHandicapPair;
  open1_1?: ScoreTrendRaw1X2Triplet;
  start1_1?: ScoreTrendRaw1X2Triplet;
  current1_1?: ScoreTrendRaw1X2Triplet;
  open1_8?: ScoreTrendRaw1X2Triplet;
  start1_8?: ScoreTrendRaw1X2Triplet;
  current1_8?: ScoreTrendRaw1X2Triplet;
  handicap1_3start?: ScoreTrendRawOverUnderPair;
  handicap1_3end?: ScoreTrendRawOverUnderPair;
  open1_3?: ScoreTrendRawOverUnderPair;
  start1_3?: ScoreTrendRawOverUnderPair;
  current1_3?: ScoreTrendRawOverUnderPair;
  od1_3start?: ScoreTrendRawOverUnderPair;
  od1_3end?: ScoreTrendRawOverUnderPair;
};

const INTERNATIONAL_LEAGUE_RE =
  /friendl|international|world cup|nations league|olympic|copa america|africa cup|africa(n)? nations|asian cup|gold cup|confederations|european championship|euro 20|kirin|cosafa|king'?s cup|emirates cup/i;

function negateHandicapVal(val: string | number | undefined): string | number | undefined {
  if (val === undefined || val === null || val === '') return val;
  const num = Number(val);
  if (!Number.isFinite(num) || num === 0) return val;
  return typeof val === 'number' ? -num : String(-num);
}

function parseScoreTrendUtcTimeSec(raw?: string): number | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  const match = /^(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2})(?::(\d{2}))?$/.exec(trimmed);
  if (!match) return null;
  const iso = `${match[1]}T${match[2]}:${match[3] || '00'}Z`;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : null;
}

function isScoreTrendClosingAfterKickoff(
  bkData: ScoreTrendRawBookieData | undefined,
  kickoffTs: number,
  nowSec: number
): boolean {
  if (!bkData || !kickoffTs || kickoffTs > nowSec) return false;
  const endTs = parseScoreTrendUtcTimeSec(bkData.timeEnd1_2);
  return endTs !== null && endTs > kickoffTs + 900;
}

function extractScoreTrendTriplet(
  bkData: ScoreTrendRawBookieData | undefined,
  allowStart = true
): { home: number; draw: number; away: number } | null {
  if (!bkData) return null;
  const fields = allowStart
    ? (['start1_1', 'open1_1'] as const)
    : (['open1_1'] as const);
  for (const field of fields) {
    const t = bkData[field];
    const home = parseOddNum(t?.home);
    const draw = parseOddNum(t?.draw);
    const away = parseOddNum(t?.away);
    if (home !== null && draw !== null && away !== null) {
      return { home, draw, away };
    }
  }
  return null;
}

function alignScoreTrendSbobetIfInverted(
  data: Record<string, ScoreTrendRawBookieData>,
  leagueName: string
): Record<string, ScoreTrendRawBookieData> {
  if (!data.SBOBET || !INTERNATIONAL_LEAGUE_RE.test(leagueName)) {
    return data;
  }

  let ref1x2: { home: number; draw: number; away: number } | null = null;
  for (const refKey of ['Bet365', 'PinnacleSports'] as const) {
    const candidate = extractScoreTrendTriplet(data[refKey]);
    if (candidate) {
      ref1x2 = candidate;
      break;
    }
  }
  const sb1x2 = extractScoreTrendTriplet(data.SBOBET);
  if (!ref1x2 || !sb1x2) return data;

  const t = { h: 1 / ref1x2.home, d: 1 / ref1x2.draw, a: 1 / ref1x2.away };
  const r = { h: 1 / sb1x2.home, d: 1 / sb1x2.draw, a: 1 / sb1x2.away };
  if (Math.max(t.h, t.a) / Math.min(t.h, t.a) < 1.8) return data;

  const alignedDist = Math.abs(t.h - r.h) + Math.abs(t.a - r.a);
  const invertedDist = Math.abs(t.h - r.a) + Math.abs(t.a - r.h);
  if (!(invertedDist < alignedDist * 0.35 && Math.abs(t.d - r.d) < 0.12)) {
    return data;
  }

  const sb = { ...data.SBOBET };
  const swapPair = (p?: ScoreTrendRawHandicapPair): ScoreTrendRawHandicapPair | undefined =>
    p ? { home: p.away, away: p.home } : p;
  const swapNegPair = (p?: ScoreTrendRawHandicapPair): ScoreTrendRawHandicapPair | undefined =>
    p ? { home: negateHandicapVal(p.away), away: negateHandicapVal(p.home) } : p;
  const swapTriplet = (tObj?: ScoreTrendRaw1X2Triplet): ScoreTrendRaw1X2Triplet | undefined =>
    tObj ? { home: tObj.away, draw: tObj.draw, away: tObj.home } : tObj;

  sb.oddsEnd1_2 = swapPair(sb.oddsEnd1_2);
  sb.odds1_2start = swapPair(sb.odds1_2start);
  sb.handicapEnd1_2 = swapNegPair(sb.handicapEnd1_2);
  sb.handicap1_2start = swapNegPair(sb.handicap1_2start);
  sb.oddsEnd1_5 = swapPair(sb.oddsEnd1_5);
  sb.odds1_5start = swapPair(sb.odds1_5start);
  sb.handicapEnd1_5 = swapNegPair(sb.handicapEnd1_5);
  sb.handicap1_5start = swapNegPair(sb.handicap1_5start);
  sb.open1_1 = swapTriplet(sb.open1_1);
  sb.start1_1 = swapTriplet(sb.start1_1);
  sb.current1_1 = swapTriplet(sb.current1_1);
  sb.open1_8 = swapTriplet(sb.open1_8);
  sb.start1_8 = swapTriplet(sb.start1_8);
  sb.current1_8 = swapTriplet(sb.current1_8);

  return { ...data, SBOBET: sb };
}

function parseAsianBookieEntry(
  bkData: ScoreTrendRawBookieData | undefined,
  label: string,
  kickoffTs: number,
  nowSec: number
): { line: AsianBookmakerLine; closingLeaked: boolean } | null {
  if (!bkData) return null;

  const openLine = Number(bkData.handicap1_2start?.home);
  const openHome = Number(bkData.odds1_2start?.home);
  const openAway = Number(bkData.odds1_2start?.away);
  if (
    !Number.isFinite(openLine) ||
    !Number.isFinite(openHome) ||
    !Number.isFinite(openAway) ||
    openHome <= 1 ||
    openAway <= 1
  ) {
    return null;
  }

  const closingLeaked = isScoreTrendClosingAfterKickoff(bkData, kickoffTs, nowSec);
  const rawCloseLine = Number(bkData.handicapEnd1_2?.home);
  const rawCloseHome = Number(bkData.oddsEnd1_2?.home);
  const rawCloseAway = Number(bkData.oddsEnd1_2?.away);

  const hasValidClose =
    !closingLeaked &&
    Number.isFinite(rawCloseLine) &&
    Number.isFinite(rawCloseHome) &&
    Number.isFinite(rawCloseAway) &&
    rawCloseHome > 1 &&
    rawCloseAway > 1;

  const closeLine = hasValidClose ? rawCloseLine : openLine;
  const closeHome = hasValidClose ? rawCloseHome : openHome;
  const closeAway = hasValidClose ? rawCloseAway : openAway;

  const lineDelta = Number((closeLine - openLine).toFixed(2));
  return {
    closingLeaked,
    line: {
      bookmaker: label,
      openLine: Number(openLine.toFixed(2)),
      openHome: Number(openHome.toFixed(2)),
      openAway: Number(openAway.toFixed(2)),
      closeLine: Number(closeLine.toFixed(2)),
      closeHome: Number(closeHome.toFixed(2)),
      closeAway: Number(closeAway.toFixed(2)),
      lineDelta,
      lineShifted: Math.abs(lineDelta) >= 0.01,
    },
  };
}

function parseScoreTrend1X2Odds(
  data: Record<string, ScoreTrendRawBookieData>,
  kickoffTs: number,
  nowSec: number
): MatchOdds | null {
  const isStarted = kickoffTs > 0 && kickoffTs <= nowSec;
  // Once a match has kicked off, ScoreTrend mirrors live current1_* into PinnacleSports.start1_*,
  // whereas Bet365 and SBOBET keep genuine pre-match closing start1_* lines.
  const priorityOrder: Array<{ key: string; label: string }> = isStarted
    ? [
        { key: 'Bet365', label: 'Bet365' },
        { key: 'SBOBET', label: 'SBOBET' },
        { key: 'PinnacleSports', label: 'Pinnacle' },
      ]
    : [
        { key: 'PinnacleSports', label: 'Pinnacle' },
        { key: 'Bet365', label: 'Bet365' },
        { key: 'SBOBET', label: 'SBOBET' },
      ];

  let odd1: number | null = null;
  let oddX: number | null = null;
  let odd2: number | null = null;
  let open1: number | null = null;
  let openX: number | null = null;
  let open2: number | null = null;
  let bookmaker: string | null = null;

  for (const bk of priorityOrder) {
    const entry = data[bk.key];
    if (!entry) continue;

    const allowStart =
      !(isStarted && bk.key === 'PinnacleSports') &&
      !isScoreTrendClosingAfterKickoff(entry, kickoffTs, nowSec);
    const closeTriplet = extractScoreTrendTriplet(entry, allowStart);
    if (closeTriplet) {
      odd1 = closeTriplet.home;
      oddX = closeTriplet.draw;
      odd2 = closeTriplet.away;
      open1 = parseOddNum(entry.open1_1?.home);
      openX = parseOddNum(entry.open1_1?.draw);
      open2 = parseOddNum(entry.open1_1?.away);
      bookmaker = `${bk.label} (ScoreTrend)`;
      break;
    }
  }

  let over25: number | null = null;
  let under25: number | null = null;
  for (const bk of priorityOrder) {
    const entry = data[bk.key];
    if (!entry) continue;

    const allowStart =
      !(isStarted && bk.key === 'PinnacleSports') &&
      !isScoreTrendClosingAfterKickoff(entry, kickoffTs, nowSec);
    const endLine = Number(entry.handicap1_3end?.over);
    if (allowStart && endLine === 2.5) {
      const ov =
        parseOddNum(entry.start1_3?.over) ??
        parseOddNum(entry.od1_3end?.over);
      const un =
        parseOddNum(entry.start1_3?.under) ??
        parseOddNum(entry.od1_3end?.under);
      if (ov !== null && un !== null) {
        over25 = ov;
        under25 = un;
        break;
      }
    }

    const startLine = Number(entry.handicap1_3start?.over);
    if (startLine === 2.5) {
      const ov = parseOddNum(entry.open1_3?.over) ?? parseOddNum(entry.od1_3start?.over);
      const un = parseOddNum(entry.open1_3?.under) ?? parseOddNum(entry.od1_3start?.under);
      if (ov !== null && un !== null) {
        over25 = ov;
        under25 = un;
        break;
      }
    }
  }

  if (odd1 === null && oddX === null && odd2 === null && over25 === null) {
    return null;
  }

  return {
    odd1,
    oddX,
    odd2,
    open1,
    openX,
    open2,
    over25,
    under25,
    bttsYes: null,
    bttsNo: null,
    bookmaker,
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

  for (let attempt = 0; attempt < 2; attempt++) {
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
        7500
      );

      if (!res.ok) {
        if ((res.status >= 500 || res.status === 429) && attempt === 0) {
          await new Promise((r) => setTimeout(r, 250));
          continue;
        }
        return existing?.items ?? [];
      }

      const rawList = (await res.json()) as Array<{
        event_id?: string | number;
        time?: string | number;
        event_data?: {
          time?: string | number;
          league?: { name?: string };
          home?: { name?: string };
          away?: { name?: string };
        };
        data?: Record<string, ScoreTrendRawBookieData>;
      }>;

      if (!Array.isArray(rawList)) return existing?.items ?? [];

      const parsedEntries: ScoreTrendMatchEntry[] = [];
      const nowSec = Math.floor(Date.now() / 1000);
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

        const alignedData = alignScoreTrendSbobetIfInverted(item.data, leagueName);

        const pinnacleParsed = parseAsianBookieEntry(
          alignedData.PinnacleSports,
          'Pinnacle',
          ts,
          nowSec
        );
        const bet365Parsed = parseAsianBookieEntry(
          alignedData.Bet365,
          'Bet365',
          ts,
          nowSec
        );
        const sbobetParsed = parseAsianBookieEntry(
          alignedData.SBOBET,
          'SBOBET',
          ts,
          nowSec
        );

        // Prefer Pinnacle pre-match line; if Pinnacle leaked live End odds after kickoff, prefer clean pre-match SBOBET/Bet365
        const primaryLine =
          (pinnacleParsed && !pinnacleParsed.closingLeaked
            ? pinnacleParsed.line
            : null) ||
          (sbobetParsed && !sbobetParsed.closingLeaked
            ? sbobetParsed.line
            : null) ||
          (bet365Parsed && !bet365Parsed.closingLeaked
            ? bet365Parsed.line
            : null) ||
          pinnacleParsed?.line ||
          sbobetParsed?.line ||
          bet365Parsed?.line ||
          null;
        const odds = parseScoreTrend1X2Odds(alignedData, ts, nowSec);
        if (!primaryLine && !odds) continue;

        let asianOdds: AsianHandicapOdds | null = null;
        if (primaryLine) {
          const bookmakerLines: AsianBookmakerLine[] = [];
          for (const bk of bookieOrder) {
            const parsed =
              bk.key === 'PinnacleSports'
                ? pinnacleParsed?.line
                : bk.key === 'Bet365'
                  ? bet365Parsed?.line
                  : sbobetParsed?.line;
            if (parsed) {
              bookmakerLines.push(parsed);
            }
          }

          const invertedFavorite =
            (primaryLine.openLine < -0.01 && primaryLine.closeLine > 0.01) ||
            (primaryLine.openLine > 0.01 && primaryLine.closeLine < -0.01);

          asianOdds = {
            openLine: primaryLine.openLine,
            openHome: primaryLine.openHome,
            openAway: primaryLine.openAway,
            closeLine: primaryLine.closeLine,
            closeHome: primaryLine.closeHome,
            closeAway: primaryLine.closeAway,
            lineDelta: primaryLine.lineDelta,
            lineShifted: primaryLine.lineShifted,
            invertedFavorite,
            bookmaker: `${primaryLine.bookmaker} (ScoreTrend)`,
            provider: 'scoretrend',
            bookmakers: bookmakerLines,
          };
        }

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
          hasPinnacle: Boolean(pinnacleParsed),
          home: homeInfo,
          away: awayInfo,
          odds,
          asianOdds,
        });
      }

      scoreTrendCache.set(dateStr, { fetchedAt: Date.now(), items: parsedEntries });
      return parsedEntries;
    } catch (err) {
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 250));
        continue;
      }
      console.error('ScoreTrend fetch warning:', err);
      return existing?.items ?? [];
    }
  }

  return existing?.items ?? [];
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
    dateStrings.map((ds) => fetchScoreTrendEntriesByDateStr(ds, forceRefresh))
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
    (timeDiff <= 300 &&
      leagueCompat.sameLeague &&
      (simHome === 1 || simAway === 1)) ||
    (timeDiff <= 900 &&
      ((simHome === 1 && homeInfo.norm.length >= 6) ||
        (simAway === 1 && awayInfo.norm.length >= 6)));

  return qualifies ? combined : 0;
}

function findScoreTrendMarketsForTeamPair(
  homeTeam: string,
  awayTeam: string,
  kickoffTimestamp: number,
  stEntries: ScoreTrendMatchEntry[],
  leagueName = '',
  countryRaw = ''
): { odds: MatchOdds | null; asianOdds: AsianHandicapOdds | null } {
  if (stEntries.length === 0) return { odds: null, asianOdds: null };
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

  return bestEntry
    ? { odds: bestEntry.odds, asianOdds: bestEntry.asianOdds }
    : { odds: null, asianOdds: null };
}

function findLowerBoundTimestamp(
  sorted: ScoreTrendMatchEntry[],
  minTimestamp: number
): number {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid].timestamp < minTimestamp) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  return lo;
}

function attachScoreTrendToMatches(
  matches: MatchItem[],
  stEntries: ScoreTrendMatchEntry[]
): number {
  if (stEntries.length === 0 || matches.length === 0) return 0;

  const sortedSt = [...stEntries].sort((a, b) => a.timestamp - b.timestamp);

  // Build candidate pairs within +-2h window and assign greedily 1-to-1 by descending confidence score
  const candidates: Array<{
    matchIdx: number;
    stKey: string;
    odds: MatchOdds | null;
    asianOdds: AsianHandicapOdds | null;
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

    const minTs = m.kickoffTimestamp - 7200;
    const maxTs = m.kickoffTimestamp + 7200;
    const startIdx = findLowerBoundTimestamp(sortedSt, minTs);

    for (let j = startIdx; j < sortedSt.length; j++) {
      const st = sortedSt[j];
      if (st.timestamp > maxTs) break;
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
          odds: st.odds,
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
    matches[c.matchIdx].odds = c.odds;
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

// 1X2 & Asian odds are sourced exclusively from ScoreTrend above.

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
  if (existing && Date.now() - existing.cachedAt < HYDRATION_TTL_MS) {
    return existing;
  }

  const [formResult, ranksResult] = await Promise.all([
    fetchFlashscoreMatchForm(match.id, match.homeTeam, match.awayTeam),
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
    homeRank: ranksResult.homeRank,
    awayRank: ranksResult.awayRank,
    homeOverall: formResult.homeOverall,
    awayOverall: formResult.awayOverall,
    homeSplit: formResult.homeSplit,
    awaySplit: formResult.awaySplit,
    h2hMatches: formResult.h2hMatches,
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

  const snapMap = getOrResetTodayPreMatchMap(effectiveDateKey);
  const frozen = snapMap?.get(match.id);
  if (frozen && frozen.hasPpgSnapshot) {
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
      const rawBx = (map.BX || '').trim();
      if (rawBx && /^\d+(\+\d+)?$/.test(rawBx) && rawBx !== '0') {
        statusDetail = `${rawBx}'`;
      } else if (ac === '38') {
        statusDetail = 'Int.';
      } else if (ac === '6' || ac === '7') {
        statusDetail = 'Suppl.';
      } else {
        const ao = Number(map.AO || 0);
        const nowSec = Math.floor(Date.now() / 1000);
        if (ao > 0 && nowSec >= ao) {
          const elapsedMin = Math.floor((nowSec - ao) / 60) + 1;
          if (ac === '12') {
            statusDetail = elapsedMin > 45 ? "45+'" : `${Math.max(1, elapsedMin)}'`;
          } else if (ac === '13') {
            const m2 = 45 + elapsedMin;
            statusDetail = m2 > 90 ? "90+'" : `${m2}'`;
          } else {
            statusDetail = 'In corso';
          }
        } else {
          statusDetail = 'In corso';
        }
      }
    } else if (ab === '3') {
      status = 'finished';
      statusDetail = ac === '10' ? 'DTS' : ac === '11' ? 'Rig.' : 'Finale';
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

          const odds: MatchOdds | null = null;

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
      recordPreMatchOddsSnapshotForMatch(targetDateKey, prevMatch);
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
      applyAndFreezePreMatchOddsForMatch(targetDateKey, m);
      if (!m.hydrated) {
        const h = hydrationCache.get(m.id);
        if (h) applyHydrationToMatch(m, h, targetDateKey);
      } else {
        applyPreMatchSnapshotIfFinished(targetDateKey, m);
      }
    }
    return existing;
  }

  if (!forceRefresh) {
    const inflight = dailyInFlight.get(targetDateKey);
    if (inflight) return inflight;
  }

  const loader = (async (): Promise<DailyCacheEntry> => {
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
      applyAndFreezePreMatchOddsForMatch(targetDateKey, m);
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
    pruneInMemoryCaches();
    return entry;
  })();

  if (!forceRefresh) {
    dailyInFlight.set(targetDateKey, loader);
  }
  try {
    return await loader;
  } finally {
    if (dailyInFlight.get(targetDateKey) === loader) {
      dailyInFlight.delete(targetDateKey);
    }
  }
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
          leagueId?: string;
          homeTeamId?: string;
          awayTeamId?: string;
          leagueName?: string;
          countryRaw?: string;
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
      const [directRes, formRes, ranksRes] = await Promise.all([
        fetchFlashscoreDirectResult(item.matchId),
        fetchFlashscoreMatchForm(item.matchId, item.homeTeam, item.awayTeam),
        resolveMatchRanks({
          matchId: item.matchId,
          leagueId: typeof item.leagueId === 'string' ? item.leagueId : '',
          homeTeamId: typeof item.homeTeamId === 'string' ? item.homeTeamId : '',
          awayTeamId: typeof item.awayTeamId === 'string' ? item.awayTeamId : '',
          homeTeam: item.homeTeam,
          awayTeam: item.awayTeam,
        }),
      ]);

      const stMarkets = findScoreTrendMarketsForTeamPair(
        item.homeTeam,
        item.awayTeam,
        Number(item.kickoffTimestamp) || 0,
        stEntries,
        typeof item.leagueName === 'string' ? item.leagueName : '',
        typeof item.countryRaw === 'string' ? item.countryRaw : ''
      );

      const status = directRes.status || 'scheduled';
      const todaySnap = getOrResetTodayPreMatchMap(rawDateKey)?.get(item.matchId);
      const frozenPpg =
        status === 'finished' && todaySnap?.hasPpgSnapshot ? todaySnap : undefined;

      synced.push({
        matchId: item.matchId,
        status,
        homeScore: directRes.homeScore,
        awayScore: directRes.awayScore,
        homeRank: frozenPpg ? frozenPpg.homeRank : ranksRes.homeRank,
        awayRank: frozenPpg ? frozenPpg.awayRank : ranksRes.awayRank,
        homeOverallPPG: frozenPpg
          ? (frozenPpg.homeOverall?.ppg ?? null)
          : (formRes.homeOverall?.ppg ?? null),
        awayOverallPPG: frozenPpg
          ? (frozenPpg.awayOverall?.ppg ?? null)
          : (formRes.awayOverall?.ppg ?? null),
        homeSplitPPG: frozenPpg
          ? (frozenPpg.homeSplit?.ppg ?? null)
          : (formRes.homeSplit?.ppg ?? null),
        awaySplitPPG: frozenPpg
          ? (frozenPpg.awaySplit?.ppg ?? null)
          : (formRes.awaySplit?.ppg ?? null),
        homeForm: frozenPpg
          ? (frozenPpg.homeOverall?.form.join('-') ?? '')
          : (formRes.homeOverall?.form.join('-') ?? ''),
        awayForm: frozenPpg
          ? (frozenPpg.awayOverall?.form.join('-') ?? '')
          : (formRes.awayOverall?.form.join('-') ?? ''),
        odds: todaySnap?.odds ?? stMarkets.odds,
        asianOdds: todaySnap?.asianOdds ?? stMarkets.asianOdds,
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
