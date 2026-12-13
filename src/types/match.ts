export type MatchOutcomeCode = 'V' | 'N' | 'P';

export interface PastMatchRecord {
  id: string;
  timestamp: number;
  dateFormatted: string;
  competition: string;
  homeTeam: string;
  awayTeam: string;
  homeGoals: number;
  awayGoals: number;
  score: string;
  venue: 'home' | 'away' | 'neutral';
  outcome: MatchOutcomeCode;
  points: number;
}

export interface TeamFormSummary {
  ppg: number | null;
  matchesCount: number;
  points: number;
  form: MatchOutcomeCode[];
  goalsFor: number;
  goalsAgainst: number;
  avgTotalGoals: number | null;
  recentMatches: PastMatchRecord[];
}

export interface AsianBookmakerLine {
  bookmaker: string;
  openLine: number;
  openHome: number;
  openAway: number;
  closeLine: number;
  closeHome: number;
  closeAway: number;
  lineDelta: number;
  lineShifted: boolean;
}

export interface AsianHandicapOdds {
  openLine: number;
  openHome: number;
  openAway: number;
  closeLine: number;
  closeHome: number;
  closeAway: number;
  lineDelta: number;
  lineShifted: boolean;
  invertedFavorite: boolean;
  bookmaker: string;
  provider: 'scoretrend' | 'flashscore';
  bookmakers: AsianBookmakerLine[];
}

export interface MatchOdds {
  odd1: number | null;
  oddX: number | null;
  odd2: number | null;
  open1?: number | null;
  openX?: number | null;
  open2?: number | null;
  over25: number | null;
  under25: number | null;
  bttsYes: number | null;
  bttsNo: number | null;
  bookmaker: string | null;
}

export type MatchStatusType = 'scheduled' | 'live' | 'finished' | 'postponed';

export interface MatchItem {
  id: string;
  kickoffTimestamp: number;
  kickoffTime: string;
  status: MatchStatusType;
  statusDetail?: string;
  homeScore: number | null;
  awayScore: number | null;
  country: string;
  countryRaw: string;
  leagueId: string;
  leagueKey: string;
  leagueName: string;
  leaguePriority: number;
  isPinnedLeague: boolean;
  homeTeam: string;
  homeCode: string;
  homeTeamId: string;
  homeParticipantId: string;
  awayTeam: string;
  awayCode: string;
  awayTeamId: string;
  awayParticipantId: string;
  homeRank: number | null;
  awayRank: number | null;
  hydrated: boolean;
  homeOverall: TeamFormSummary | null;
  awayOverall: TeamFormSummary | null;
  homeSplit: TeamFormSummary | null;
  awaySplit: TeamFormSummary | null;
  h2hMatches: PastMatchRecord[];
  odds: MatchOdds | null;
  asianOdds: AsianHandicapOdds | null;
  source: 'flashscore' | 'live-backup';
}

export interface MatchesResponse {
  dayOffset: number;
  dateKey: string;
  dateLabel: string;
  fetchedAt: string;
  totalMatches: number;
  hydratedCount: number;
  scoreTrendMatchedCount: number;
  source: 'flashscore' | 'live-backup';
  matches: MatchItem[];
}

export type PPGMode = 'overall' | 'split';

export type ViewTab = 'matches' | 'favorites' | 'archive' | 'history';

export type OddsRangeFilter = 'all' | 'fav' | 'balanced' | 'underdog';
export type StatusFilter = 'all' | 'scheduled' | 'live' | 'finished';

export type SortField =
  | 'league'
  | 'kickoff'
  | 'homeOverallPPG'
  | 'awayOverallPPG'
  | 'overallDiff'
  | 'homeSplitPPG'
  | 'awaySplitPPG'
  | 'splitDiff'
  | 'odd1'
  | 'oddX'
  | 'odd2'
  | 'ahShift';

export type SortDirection = 'asc' | 'desc';

export type FinalResultCode = '-' | '1' | 'X' | '2';

export interface DailyArchiveRecord {
  ownerId: string;
  dateKey: string;
  dateLabel: string;
  notes: string;
  totalMatches: number;
  finishedCount: number;
  ahShiftedCount: number;
  strongPpgCount: number;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface ArchivedMatchRecord {
  ownerId: string;
  dateKey: string;
  matchId: string;
  kickoffTimestamp: number;
  kickoffTime: string;
  country: string;
  leagueKey: string;
  leagueName: string;
  homeTeam: string;
  awayTeam: string;
  homeRank?: number; // -1 if N/A
  awayRank?: number; // -1 if N/A
  status: MatchStatusType;
  homeScore: number;
  awayScore: number;
  finalResult: FinalResultCode;
  homeOverallPPG: number;
  awayOverallPPG: number;
  homeSplitPPG: number;
  awaySplitPPG: number;
  homeForm: string;
  awayForm: string;
  odd1: number;
  oddX: number;
  odd2: number;
  over25: number;
  under25: number;
  bttsYes: number;
  bttsNo: number;
  hasAsian: boolean;
  ahBookmaker: string;
  ahOpenLine: number;
  ahOpenHome: number;
  ahOpenAway: number;
  ahCloseLine: number;
  ahCloseHome: number;
  ahCloseAway: number;
  ahLineDelta: number;
  ahLineShifted: boolean;
  userNote: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface SyncedMatchPayload {
  matchId: string;
  status: MatchStatusType;
  homeScore: number | null;
  awayScore: number | null;
  homeRank: number | null;
  awayRank: number | null;
  homeOverallPPG: number | null;
  awayOverallPPG: number | null;
  homeSplitPPG: number | null;
  awaySplitPPG: number | null;
  homeForm: string;
  awayForm: string;
  odds: MatchOdds | null;
  asianOdds: AsianHandicapOdds | null;
}
