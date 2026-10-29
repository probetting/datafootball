import type {
  AsianHandicapOdds,
  MatchItem,
  PPGMode,
  TeamFormSummary,
} from '../types/match';

export const DEFAULT_SELECTED_LEAGUE_KEYS: string[] = [
  'italy::serie a',
  'italy::serie b',
  'italy::coppa italia',
  'europe::champions league',
  'europe::europa league',
  'europe::conference league',
  'england::premier league',
  'england::championship',
  'england::efl cup',
  'england::fa cup',
  'spain::laliga',
  'spain::copa del rey',
  'germany::bundesliga',
  'germany::2. bundesliga',
  'germany::dfb pokal',
  'france::ligue 1',
  'france::coupe de france',
  'netherlands::eredivisie',
  'netherlands::knvb beker',
  'portugal::liga portugal',
  'portugal::taca de portugal',
  'brazil::serie a',
  'argentina::copa argentina',
];

export function normalizeSearchText(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

export function matchesSearchQuery(match: MatchItem, rawQuery: string): boolean {
  const q = normalizeSearchText(rawQuery);
  if (!q) return true;

  const tokens = q.split(/\s+/).filter(Boolean);
  const haystack = normalizeSearchText(
    `${match.homeTeam} ${match.awayTeam} ${match.homeCode} ${match.awayCode} ${match.leagueName} ${match.country} ${match.countryRaw}`
  );

  return tokens.every((token) => haystack.includes(token));
}

export function getActiveTeamForm(
  match: MatchItem,
  side: 'home' | 'away',
  mode: PPGMode
): TeamFormSummary | null {
  if (mode === 'split') {
    const split = side === 'home' ? match.homeSplit : match.awaySplit;
    if (split && split.ppg !== null) return split;
  }
  return side === 'home' ? match.homeOverall : match.awayOverall;
}

export function getMatchPPGs(
  match: MatchItem,
  mode: PPGMode
): {
  homePPG: number | null;
  awayPPG: number | null;
  ppgDiff: number | null;
  homeForm: TeamFormSummary | null;
  awayForm: TeamFormSummary | null;
} {
  const homeForm = getActiveTeamForm(match, 'home', mode);
  const awayForm = getActiveTeamForm(match, 'away', mode);
  const homePPG = homeForm?.ppg ?? null;
  const awayPPG = awayForm?.ppg ?? null;
  const ppgDiff =
    homePPG !== null && awayPPG !== null
      ? Number((homePPG - awayPPG).toFixed(2))
      : null;

  return { homePPG, awayPPG, ppgDiff, homeForm, awayForm };
}

export function getAllMatchPPGs(match: MatchItem): {
  homeOverallPPG: number | null;
  awayOverallPPG: number | null;
  overallDiff: number | null;
  homeSplitPPG: number | null;
  awaySplitPPG: number | null;
  splitDiff: number | null;
} {
  const homeOverallPPG = match.homeOverall?.ppg ?? null;
  const awayOverallPPG = match.awayOverall?.ppg ?? null;
  const overallDiff =
    homeOverallPPG !== null && awayOverallPPG !== null
      ? Number((homeOverallPPG - awayOverallPPG).toFixed(2))
      : null;

  const homeSplitPPG = match.homeSplit?.ppg ?? null;
  const awaySplitPPG = match.awaySplit?.ppg ?? null;
  const splitDiff =
    homeSplitPPG !== null && awaySplitPPG !== null
      ? Number((homeSplitPPG - awaySplitPPG).toFixed(2))
      : null;

  return {
    homeOverallPPG,
    awayOverallPPG,
    overallDiff,
    homeSplitPPG,
    awaySplitPPG,
    splitDiff,
  };
}

export function isValueMatch(match: MatchItem, mode: PPGMode): {
  isValue: boolean;
  lean: '1' | '2' | null;
  targetOdd: number | null;
} {
  const { ppgDiff, homePPG, awayPPG } = getMatchPPGs(match, mode);
  const odds = match.odds;
  if (ppgDiff === null || !odds) {
    return { isValue: false, lean: null, targetOdd: null };
  }

  if (ppgDiff >= 0.8 && (homePPG ?? 0) >= 1.8 && odds.odd1 && odds.odd1 >= 1.65) {
    return { isValue: true, lean: '1', targetOdd: odds.odd1 };
  }

  if (ppgDiff <= -0.8 && (awayPPG ?? 0) >= 1.8 && odds.odd2 && odds.odd2 >= 1.75) {
    return { isValue: true, lean: '2', targetOdd: odds.odd2 };
  }

  return { isValue: false, lean: null, targetOdd: null };
}

export function getMin1X2Odd(match: MatchItem): number | null {
  const o = match.odds;
  if (!o) return null;
  const vals = [o.odd1, o.oddX, o.odd2].filter(
    (v): v is number => typeof v === 'number' && v > 1
  );
  return vals.length > 0 ? Math.min(...vals) : null;
}

export function formatPPG(val: number | null): string {
  if (val === null || Number.isNaN(val)) return '—';
  return val.toFixed(2);
}

export function formatSignedDiff(val: number | null): string {
  if (val === null || Number.isNaN(val)) return '—';
  if (val > 0) return `+${val.toFixed(2)}`;
  if (val < 0) return val.toFixed(2);
  return '0.00';
}

export function formatOdd(val: number | null | undefined): string {
  if (val === null || val === undefined || Number.isNaN(val)) return '—';
  return val.toFixed(2);
}

export function formatAsianLine(line: number | null | undefined): string {
  if (line === null || line === undefined || Number.isNaN(line)) return '—';
  if (Math.abs(line) < 0.001) return '0.00';
  const formatted = Number.isInteger(line * 2)
    ? line.toFixed(2)
    : line.toFixed(2);
  return line > 0 ? `+${formatted}` : formatted;
}

export function describeSpreadShift(ah: AsianHandicapOdds | null): {
  shifted: boolean;
  shortLabel: string;
  detailLabel: string;
  direction: 'home' | 'away' | 'inverted' | 'none';
} {
  if (!ah || !ah.lineShifted) {
    return {
      shifted: false,
      shortLabel: 'Stabile',
      detailLabel: 'Nessuna variazione di linea tra apertura e chiusura',
      direction: 'none',
    };
  }

  const fromStr = formatAsianLine(ah.openLine);
  const toStr = formatAsianLine(ah.closeLine);

  if (ah.invertedFavorite) {
    return {
      shifted: true,
      shortLabel: `Inversione (${fromStr} → ${toStr})`,
      detailLabel: `Inversione di favorita: linea passata da ${fromStr} a ${toStr}`,
      direction: 'inverted',
    };
  }

  // Negative lineDelta means Home handicap moved lower (e.g. -0.25 -> -0.50 or +0.50 -> +0.25) = Home strengthened
  if (ah.lineDelta < 0) {
    return {
      shifted: true,
      shortLabel: `Casa (${fromStr} → ${toStr})`,
      detailLabel: `Mercato verso Casa: spread da ${fromStr} a ${toStr} (${ah.lineDelta.toFixed(2)})`,
      direction: 'home',
    };
  }

  return {
    shifted: true,
    shortLabel: `Ospite (${fromStr} → ${toStr})`,
    detailLabel: `Mercato verso Ospite: spread da ${fromStr} a ${toStr} (+${ah.lineDelta.toFixed(2)})`,
    direction: 'away',
  };
}
