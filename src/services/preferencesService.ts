import {
  doc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
  type DocumentData,
} from 'firebase/firestore';
import { OperationType, db, handleFirestoreError } from '../lib/firebase';
import type {
  OddsRangeFilter,
  PPGMode,
  SortDirection,
  SortField,
} from '../types/match';

export interface SyncedUserPreferences {
  selectedLeagueKeys: string[];
  onlyCheckedLeagues: boolean;
  ppgMode: PPGMode;
  theme: 'light' | 'dark';
  hideResults: boolean;
  groupByLeague: boolean;
  favoriteMatchIds: string[];
  minDiff: number;
  oddsFilter: OddsRangeFilter;
  onlyAhShift: boolean;
  onlyValueMatches: boolean;
  sortField: SortField;
  sortDirection: SortDirection;
}

export type PreferencesSyncStatus = 'idle' | 'syncing' | 'synced' | 'error';

const PREF_DOC_ID = 'app';
const MAX_SELECTED_LEAGUES = 500;
const MAX_LEAGUE_KEY_LEN = 160;
const MAX_FAVORITE_IDS = 400;
const MAX_FAVORITE_ID_LEN = 128;

const VALID_ODDS_FILTERS = new Set<OddsRangeFilter>([
  'all',
  'fav',
  'balanced',
  'underdog',
]);

const VALID_SORT_FIELDS = new Set<SortField>([
  'league',
  'kickoff',
  'homeOverallPPG',
  'awayOverallPPG',
  'overallDiff',
  'homeSplitPPG',
  'awaySplitPPG',
  'splitDiff',
  'odd1',
  'oddX',
  'odd2',
  'ahShift',
]);

function sanitizeUid(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  return cleaned || 'user';
}

function sanitizeStringList(
  raw: unknown,
  maxItems: number,
  maxItemLength: number,
  keepLatest = false
): string[] {
  if (!Array.isArray(raw)) return [];
  const deduped: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim().slice(0, maxItemLength);
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    deduped.push(trimmed);
  }
  if (deduped.length <= maxItems) return deduped;
  return keepLatest ? deduped.slice(-maxItems) : deduped.slice(0, maxItems);
}

function sanitizeMinDiff(raw: unknown): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return 0;
  const clamped = Math.max(0, Math.min(3, Number(raw.toFixed(2))));
  return clamped;
}

export function sanitizeUserPreferences(
  raw: Partial<SyncedUserPreferences> | DocumentData | undefined | null
): SyncedUserPreferences {
  const data = raw ?? {};
  const rawOdds = typeof data.oddsFilter === 'string' ? (data.oddsFilter as OddsRangeFilter) : 'all';
  const rawSort = typeof data.sortField === 'string' ? (data.sortField as SortField) : 'league';

  return {
    selectedLeagueKeys: sanitizeStringList(
      data.selectedLeagueKeys,
      MAX_SELECTED_LEAGUES,
      MAX_LEAGUE_KEY_LEN,
      true
    ),
    onlyCheckedLeagues:
      typeof data.onlyCheckedLeagues === 'boolean' ? data.onlyCheckedLeagues : true,
    ppgMode: data.ppgMode === 'split' ? 'split' : 'overall',
    theme: data.theme === 'dark' ? 'dark' : 'light',
    hideResults: typeof data.hideResults === 'boolean' ? data.hideResults : false,
    groupByLeague: typeof data.groupByLeague === 'boolean' ? data.groupByLeague : true,
    favoriteMatchIds: sanitizeStringList(
      data.favoriteMatchIds,
      MAX_FAVORITE_IDS,
      MAX_FAVORITE_ID_LEN,
      true
    ),
    minDiff: sanitizeMinDiff(data.minDiff),
    oddsFilter: VALID_ODDS_FILTERS.has(rawOdds) ? rawOdds : 'all',
    onlyAhShift: typeof data.onlyAhShift === 'boolean' ? data.onlyAhShift : false,
    onlyValueMatches:
      typeof data.onlyValueMatches === 'boolean' ? data.onlyValueMatches : false,
    sortField: VALID_SORT_FIELDS.has(rawSort) ? rawSort : 'league',
    sortDirection: data.sortDirection === 'desc' ? 'desc' : 'asc',
  };
}

export function computePreferencesHash(prefs: SyncedUserPreferences): string {
  const clean = sanitizeUserPreferences(prefs);
  return JSON.stringify({
    selectedLeagueKeys: [...clean.selectedLeagueKeys].sort(),
    onlyCheckedLeagues: clean.onlyCheckedLeagues,
    ppgMode: clean.ppgMode,
    theme: clean.theme,
    hideResults: clean.hideResults,
    groupByLeague: clean.groupByLeague,
    favoriteMatchIds: [...clean.favoriteMatchIds].sort(),
    minDiff: clean.minDiff,
    oddsFilter: clean.oddsFilter,
    onlyAhShift: clean.onlyAhShift,
    onlyValueMatches: clean.onlyValueMatches,
    sortField: clean.sortField,
    sortDirection: clean.sortDirection,
  });
}

export function getUserPreferencesPath(userUid: string): string {
  return `users/${sanitizeUid(userUid)}/preferences/${PREF_DOC_ID}`;
}

export function subscribeUserPreferences(
  userUid: string,
  onData: (prefs: SyncedUserPreferences | null) => void,
  onError?: (error: unknown) => void
): () => void {
  const safeUid = sanitizeUid(userUid);
  const path = getUserPreferencesPath(safeUid);
  const prefRef = doc(db, 'users', safeUid, 'preferences', PREF_DOC_ID);

  return onSnapshot(
    prefRef,
    (snapshot) => {
      if (!snapshot.exists()) {
        onData(null);
        return;
      }
      onData(sanitizeUserPreferences(snapshot.data()));
    },
    (error) => {
      onError?.(error);
      handleFirestoreError(error, OperationType.GET, path);
    }
  );
}

export async function saveUserPreferences(
  userUid: string,
  prefs: SyncedUserPreferences,
  existsInCloud: boolean
): Promise<SyncedUserPreferences> {
  const safeUid = sanitizeUid(userUid);
  const path = getUserPreferencesPath(safeUid);
  const prefRef = doc(db, 'users', safeUid, 'preferences', PREF_DOC_ID);
  const clean = sanitizeUserPreferences(prefs);

  if (!existsInCloud) {
    try {
      await setDoc(prefRef, {
        ownerId: safeUid,
        ...clean,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  } else {
    try {
      await updateDoc(prefRef, {
        ...clean,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }

  return clean;
}
