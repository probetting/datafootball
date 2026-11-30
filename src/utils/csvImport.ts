import type {
  AsianHandicapOdds,
  MatchItem,
  MatchOdds,
  MatchStatusType,
  TeamFormSummary,
} from '../types/match';
import { DEFAULT_SELECTED_LEAGUE_KEYS } from './analytics';

export interface CsvParsedFile {
  id: string;
  fileName: string;
  loadedAt: number;
  dateLabel: string;
  format: 'quotappg' | 'generic';
  matches: MatchItem[];
  genericHeaders: string[];
  genericRows: string[][];
}

function normalizeHeaderName(raw: string): string {
  return raw
    .replace(/^\uFEFF/, '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function detectDelimiter(headerLine: string): string {
  let inQuotes = false;
  let semicolons = 0;
  let commas = 0;
  let tabs = 0;

  for (let i = 0; i < headerLine.length; i++) {
    const ch = headerLine[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (!inQuotes) {
      if (ch === ';') semicolons++;
      else if (ch === ',') commas++;
      else if (ch === '\t') tabs++;
    }
  }

  if (semicolons >= commas && semicolons >= tabs && semicolons > 0) return ';';
  if (tabs > commas && tabs > 0) return '\t';
  if (commas > 0) return ',';
  return ';';
}

function parseCsvMatrix(rawText: string): string[][] {
  const cleaned = rawText.replace(/^\uFEFF/, '');
  const firstBreak = cleaned.search(/\r?\n/);
  const firstLine = firstBreak === -1 ? cleaned : cleaned.slice(0, firstBreak);
  const delimiter = detectDelimiter(firstLine);

  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentCell = '';
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    const next = cleaned[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        currentCell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentCell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      currentRow.push(currentCell.trim());
      currentCell = '';
    } else if (ch === '\r' && next === '\n') {
      currentRow.push(currentCell.trim());
      if (currentRow.some((c) => c !== '')) rows.push(currentRow);
      currentRow = [];
      currentCell = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      currentRow.push(currentCell.trim());
      if (currentRow.some((c) => c !== '')) rows.push(currentRow);
      currentRow = [];
      currentCell = '';
    } else {
      currentCell += ch;
    }
  }

  currentRow.push(currentCell.trim());
  if (currentRow.some((c) => c !== '')) {
    rows.push(currentRow);
  }

  return rows;
}

function parseOptionalNumber(raw: string | undefined): number | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed === '-' || trimmed === '—') return null;
  const normalized = trimmed.replace(',', '.').replace(/^\+/, '');
  const num = Number(normalized);
  return Number.isFinite(num) ? num : null;
}

function parseOptionalInt(raw: string | undefined): number | null {
  const num = parseOptionalNumber(raw);
  if (num === null) return null;
  const intVal = Math.trunc(num);
  return Number.isFinite(intVal) ? intVal : null;
}

function buildCsvTeamForm(ppg: number | null): TeamFormSummary | null {
  if (ppg === null) return null;
  return {
    ppg,
    matchesCount: 5,
    points: Math.round(ppg * 5),
    form: [],
    goalsFor: 0,
    goalsAgainst: 0,
    avgTotalGoals: null,
    recentMatches: [],
  };
}

function parseMatchStatus(raw: string | undefined): MatchStatusType {
  const val = (raw ?? '').trim().toLowerCase();
  if (val.includes('conclus') || val === 'ft' || val === 'finished') return 'finished';
  if (val.includes('corso') || val === 'live') return 'live';
  if (val.includes('rinvi') || val === 'postponed') return 'postponed';
  return 'scheduled';
}

function parseKickoffTimestamp(dateStr: string, timeStr: string): number {
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  const timeMatch = /^(\d{1,2}):(\d{2})$/.exec(timeStr.trim());
  const year = dateMatch ? Number(dateMatch[1]) : 2026;
  const month = dateMatch ? Number(dateMatch[2]) - 1 : 0;
  const day = dateMatch ? Number(dateMatch[3]) : 1;
  const hour = timeMatch ? Number(timeMatch[1]) : 12;
  const min = timeMatch ? Number(timeMatch[2]) : 0;
  return Date.UTC(year, month, day, hour, min, 0);
}

const TOP_LEAGUE_SET = new Set(DEFAULT_SELECTED_LEAGUE_KEYS);

export function parseCsvText(fileName: string, content: string): CsvParsedFile {
  const matrix = parseCsvMatrix(content);
  if (matrix.length === 0) {
    throw new Error(`Il file "${fileName}" è vuoto.`);
  }

  const headers = matrix[0];
  const dataRows = matrix.slice(1);
  const headerIndex = new Map<string, number>();
  headers.forEach((h, idx) => {
    const key = normalizeHeaderName(h);
    if (key && !headerIndex.has(key)) {
      headerIndex.set(key, idx);
    }
  });

  const hasHomeTeam = headerIndex.has('squadra casa');
  const hasAwayTeam = headerIndex.has('squadra ospite');
  const fileId = `csv_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  if (!hasHomeTeam || !hasAwayTeam) {
    return {
      id: fileId,
      fileName,
      loadedAt: Date.now(),
      dateLabel: '',
      format: 'generic',
      matches: [],
      genericHeaders: headers,
      genericRows: dataRows,
    };
  }

  const getCell = (row: string[], colName: string): string => {
    const idx = headerIndex.get(colName);
    return idx !== undefined ? (row[idx] ?? '') : '';
  };

  const uniqueDates = new Set<string>();
  const matches: MatchItem[] = [];

  dataRows.forEach((row, idx) => {
    const homeTeam = getCell(row, 'squadra casa');
    const awayTeam = getCell(row, 'squadra ospite');
    if (!homeTeam && !awayTeam) return;

    const dateVal = getCell(row, 'data');
    if (dateVal) uniqueDates.add(dateVal);

    const kickoffTime = getCell(row, 'ora') || '--:--';
    const country = getCell(row, 'nazione') || 'Altro';
    const leagueName = getCell(row, 'campionato') || 'Campionato';
    const leagueKey = `${country.toLowerCase()}::${leagueName.toLowerCase()}`;
    const isTop = TOP_LEAGUE_SET.has(leagueKey);

    const homeRankRaw = parseOptionalInt(getCell(row, 'pos casa'));
    const awayRankRaw = parseOptionalInt(getCell(row, 'pos ospite'));
    const homeRank = homeRankRaw !== null && homeRankRaw > 0 ? homeRankRaw : null;
    const awayRank = awayRankRaw !== null && awayRankRaw > 0 ? awayRankRaw : null;

    const status = parseMatchStatus(getCell(row, 'stato'));
    const homeScore = parseOptionalInt(getCell(row, 'gol casa'));
    const awayScore = parseOptionalInt(getCell(row, 'gol ospite'));

    const homeOverallPpg = parseOptionalNumber(getCell(row, 'ppg casa overall'));
    const awayOverallPpg = parseOptionalNumber(getCell(row, 'ppg ospite overall'));
    const homeSplitPpg = parseOptionalNumber(getCell(row, 'ppg u5 casa'));
    const awaySplitPpg = parseOptionalNumber(getCell(row, 'ppg u5 away'));

    const odd1 = parseOptionalNumber(getCell(row, 'quota 1'));
    const oddX = parseOptionalNumber(getCell(row, 'quota x'));
    const odd2 = parseOptionalNumber(getCell(row, 'quota 2'));
    const over25 = parseOptionalNumber(getCell(row, 'over 2.5'));
    const under25 = parseOptionalNumber(getCell(row, 'under 2.5'));
    const bttsYes = parseOptionalNumber(getCell(row, 'goal (btts si)'));
    const bttsNo = parseOptionalNumber(getCell(row, 'no goal (btts no)'));

    const hasOdds =
      odd1 !== null ||
      oddX !== null ||
      odd2 !== null ||
      over25 !== null ||
      under25 !== null ||
      bttsYes !== null ||
      bttsNo !== null;

    const odds: MatchOdds | null = hasOdds
      ? {
          odd1,
          oddX,
          odd2,
          over25,
          under25,
          bttsYes,
          bttsNo,
          bookmaker: null,
        }
      : null;

    const ahBookmaker = getCell(row, 'bookmaker asian');
    const openLine = parseOptionalNumber(getCell(row, 'ah linea apertura'));
    const openHome = parseOptionalNumber(getCell(row, 'ah quota casa ap'));
    const openAway = parseOptionalNumber(getCell(row, 'ah quota ospite ap'));
    const closeLine = parseOptionalNumber(getCell(row, 'ah linea chiusura'));
    const closeHome = parseOptionalNumber(getCell(row, 'ah quota casa ch'));
    const closeAway = parseOptionalNumber(getCell(row, 'ah quota ospite ch'));
    const lineDeltaRaw = parseOptionalNumber(getCell(row, 'delta spread ah'));
    const shiftFlagRaw = getCell(row, 'cambio spread').trim().toUpperCase();

    let asianOdds: AsianHandicapOdds | null = null;
    if (openLine !== null && closeLine !== null) {
      const lineDelta =
        lineDeltaRaw !== null
          ? lineDeltaRaw
          : Number((closeLine - openLine).toFixed(2));
      const lineShifted =
        shiftFlagRaw === 'SI' || shiftFlagRaw === 'SÌ' || Math.abs(lineDelta) >= 0.01;
      const invertedFavorite =
        (openLine < 0 && closeLine > 0) || (openLine > 0 && closeLine < 0);
      const bookmakerLabel = ahBookmaker || 'ScoreTrend';
      const safeOpenHome = openHome ?? 1.9;
      const safeOpenAway = openAway ?? 1.9;
      const safeCloseHome = closeHome ?? safeOpenHome;
      const safeCloseAway = closeAway ?? safeOpenAway;

      asianOdds = {
        openLine,
        openHome: safeOpenHome,
        openAway: safeOpenAway,
        closeLine,
        closeHome: safeCloseHome,
        closeAway: safeCloseAway,
        lineDelta,
        lineShifted,
        invertedFavorite,
        bookmaker: bookmakerLabel,
        provider: 'scoretrend',
        bookmakers: [
          {
            bookmaker: bookmakerLabel,
            openLine,
            openHome: safeOpenHome,
            openAway: safeOpenAway,
            closeLine,
            closeHome: safeCloseHome,
            closeAway: safeCloseAway,
            lineDelta,
            lineShifted,
          },
        ],
      };
    }

    matches.push({
      id: `csv::${dateVal || fileName}::${kickoffTime}::${homeTeam}::${awayTeam}::${idx}`,
      kickoffTimestamp: parseKickoffTimestamp(dateVal, kickoffTime),
      kickoffTime,
      status,
      statusDetail: dateVal || undefined,
      homeScore,
      awayScore,
      country,
      countryRaw: country,
      leagueId: leagueKey,
      leagueKey,
      leagueName,
      leaguePriority: isTop ? 1 : 3,
      isPinnedLeague: isTop,
      homeTeam,
      homeCode: '',
      homeTeamId: '',
      homeParticipantId: '',
      awayTeam,
      awayCode: '',
      awayTeamId: '',
      awayParticipantId: '',
      homeRank,
      awayRank,
      hydrated: true,
      homeOverall: buildCsvTeamForm(homeOverallPpg),
      awayOverall: buildCsvTeamForm(awayOverallPpg),
      homeSplit: buildCsvTeamForm(homeSplitPpg),
      awaySplit: buildCsvTeamForm(awaySplitPpg),
      h2hMatches: [],
      odds,
      asianOdds,
      source: 'flashscore',
    });
  });

  if (matches.length === 0) {
    throw new Error(`Nessuna partita trovata nel file "${fileName}".`);
  }

  return {
    id: fileId,
    fileName,
    loadedAt: Date.now(),
    dateLabel: Array.from(uniqueDates).join(', '),
    format: 'quotappg',
    matches,
    genericHeaders: [],
    genericRows: [],
  };
}
