import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import { TopBar } from './components/TopBar';
import { LeagueSidebar } from './components/LeagueSidebar';
import { MatchToolbar } from './components/MatchToolbar';
import { MatchesTable } from './components/MatchesTable';
import { MatchDetailDrawer } from './components/MatchDetailDrawer';
import { CsvViewerPage } from './components/CsvViewerPage';
import { ArchiveView } from './components/ArchiveView';
import { CloudAccountModal } from './components/CloudAccountModal';
import { OfflineIndicator } from './components/OfflineIndicator';
import {
  isFirebaseUserVerified,
  signInWithGoogle,
  signOutGoogle,
  subscribeToAuth,
} from './lib/firebase';
import {
  deleteArchivedDay,
  saveDailyArchiveToCloud,
  subscribeUserArchives,
  syncArchivedDayResults,
  updateArchiveNotes,
  updateArchivedMatchNote,
} from './services/archiveService';
import {
  computePreferencesHash,
  saveUserPreferences,
  subscribeUserPreferences,
  type PreferencesSyncStatus,
  type SyncedUserPreferences,
} from './services/preferencesService';
import type {
  ArchivedMatchRecord,
  AsianHandicapOdds,
  DailyArchiveRecord,
  MatchItem,
  MatchOdds,
  MatchesResponse,
  OddsRangeFilter,
  PPGMode,
  SortDirection,
  SortField,
  StatusFilter,
  TeamFormSummary,
  ViewTab,
} from './types/match';
import {
  exportMatchesToCSV,
  hydrateMatchesForExport,
} from './utils/csvExport';
import type { CsvParsedFile } from './utils/csvImport';
import {
  DEFAULT_SELECTED_LEAGUE_KEYS,
  getAllMatchPPGs,
  getMatchPPGs,
  getMin1X2Odd,
  isValueMatch,
  matchesSearchQuery,
} from './utils/analytics';
import { fetchApiJson } from './utils/apiClient';
import {
  clampDateKeyAroundToday,
  diffIsoDateKeys,
  formatFullItalianDate,
  getTodayDateKeyRome,
} from './utils/dateUtils';

const FAVORITES_STORAGE_KEY = 'quotappg_favorites_v1';
const PPG_MODE_STORAGE_KEY = 'quotappg_ppg_mode_v1';
const SELECTED_LEAGUES_STORAGE_KEY = 'quotappg_selected_leagues_v1';
const ONLY_CHECKED_LEAGUES_STORAGE_KEY = 'quotappg_only_checked_leagues_v1';
const GROUP_BY_LEAGUE_STORAGE_KEY = 'quotappg_group_by_league_v1';
const THEME_STORAGE_KEY = 'quotappg_theme_v1';
const HIDE_RESULTS_STORAGE_KEY = 'quotappg_hide_results_v1';
const FILTERS_SORT_STORAGE_KEY = 'quotappg_filters_sort_v1';
const DAILY_PREMATCH_SNAPSHOT_KEY = 'quotappg_daily_prematch_snapshot_v1';
const PREFS_DIRTY_STORAGE_KEY = 'quotappg_prefs_dirty_v1';
const LAST_SYNCED_UID_STORAGE_KEY = 'quotappg_last_synced_uid_v1';
const MAX_SAVED_LEAGUE_KEYS = 500;

function readPrefsDirtyFlag(): boolean {
  try {
    return localStorage.getItem(PREFS_DIRTY_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function writePrefsDirtyFlag(dirty: boolean): void {
  try {
    if (dirty) {
      localStorage.setItem(PREFS_DIRTY_STORAGE_KEY, '1');
    } else {
      localStorage.removeItem(PREFS_DIRTY_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

function readLastSyncedUid(): string | null {
  try {
    return localStorage.getItem(LAST_SYNCED_UID_STORAGE_KEY);
  } catch {
    return null;
  }
}

function writeLastSyncedUid(uid: string | null): void {
  try {
    if (uid) {
      localStorage.setItem(LAST_SYNCED_UID_STORAGE_KEY, uid);
    } else {
      localStorage.removeItem(LAST_SYNCED_UID_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

function trimLeagueKeysToCap(keys: Set<string>): Set<string> {
  if (keys.size <= MAX_SAVED_LEAGUE_KEYS) return keys;
  const arr = Array.from(keys);
  return new Set(arr.slice(-MAX_SAVED_LEAGUE_KEYS));
}

interface SavedFilterSortPrefs {
  minDiff?: number;
  oddsFilter?: OddsRangeFilter;
  onlyAhShift?: boolean;
  onlyValueMatches?: boolean;
  sortField?: SortField;
  sortDirection?: SortDirection;
}

function readSavedFilterSortPrefs(): SavedFilterSortPrefs {
  try {
    const raw = localStorage.getItem(FILTERS_SORT_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as SavedFilterSortPrefs;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

interface DailyPreMatchSnapshotItem {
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

interface DailyPreMatchSnapshotStore {
  dateKey: string;
  items: Record<string, DailyPreMatchSnapshotItem>;
}

function hasSnapshotPpgOrRank(m: {
  homeRank: number | null;
  awayRank: number | null;
  homeOverall: TeamFormSummary | null;
  awayOverall: TeamFormSummary | null;
  homeSplit: TeamFormSummary | null;
  awaySplit: TeamFormSummary | null;
}): boolean {
  return (
    m.homeOverall !== null ||
    m.awayOverall !== null ||
    m.homeSplit !== null ||
    m.awaySplit !== null ||
    m.homeRank !== null ||
    m.awayRank !== null
  );
}

function readDailyPreMatchSnapshot(todayKey: string): DailyPreMatchSnapshotStore {
  try {
    const raw = localStorage.getItem(DAILY_PREMATCH_SNAPSHOT_KEY);
    if (!raw) return { dateKey: todayKey, items: {} };
    const parsed = JSON.parse(raw) as Partial<DailyPreMatchSnapshotStore>;
    if (!parsed || parsed.dateKey !== todayKey || !parsed.items || typeof parsed.items !== 'object') {
      localStorage.removeItem(DAILY_PREMATCH_SNAPSHOT_KEY);
      return { dateKey: todayKey, items: {} };
    }
    return { dateKey: todayKey, items: parsed.items };
  } catch {
    return { dateKey: todayKey, items: {} };
  }
}

function stripRecentMatchesForStorage(summary: TeamFormSummary | null): TeamFormSummary | null {
  if (!summary) return null;
  return {
    ...summary,
    recentMatches: [],
  };
}

function writeDailyPreMatchSnapshot(store: DailyPreMatchSnapshotStore): void {
  try {
    localStorage.setItem(DAILY_PREMATCH_SNAPSHOT_KEY, JSON.stringify(store));
  } catch {
    try {
      const compactItems: Record<string, DailyPreMatchSnapshotItem> = {};
      for (const [id, item] of Object.entries(store.items)) {
        compactItems[id] = {
          hasPpgSnapshot: item.hasPpgSnapshot,
          homeRank: item.homeRank,
          awayRank: item.awayRank,
          homeOverall: stripRecentMatchesForStorage(item.homeOverall),
          awayOverall: stripRecentMatchesForStorage(item.awayOverall),
          homeSplit: stripRecentMatchesForStorage(item.homeSplit),
          awaySplit: stripRecentMatchesForStorage(item.awaySplit),
          odds: item.odds ?? null,
          asianOdds: item.asianOdds ?? null,
        };
      }
      localStorage.setItem(
        DAILY_PREMATCH_SNAPSHOT_KEY,
        JSON.stringify({ dateKey: store.dateKey, items: compactItems })
      );
    } catch {
      try {
        const ultraCompactItems: Record<string, DailyPreMatchSnapshotItem> = {};
        for (const [id, item] of Object.entries(store.items)) {
          ultraCompactItems[id] = {
            hasPpgSnapshot: item.hasPpgSnapshot,
            homeRank: item.homeRank,
            awayRank: item.awayRank,
            homeOverall: stripRecentMatchesForStorage(item.homeOverall),
            awayOverall: stripRecentMatchesForStorage(item.awayOverall),
            homeSplit: stripRecentMatchesForStorage(item.homeSplit),
            awaySplit: stripRecentMatchesForStorage(item.awaySplit),
            odds: item.odds ?? null,
            asianOdds: item.asianOdds
              ? { ...item.asianOdds, bookmakers: [] }
              : null,
          };
        }
        localStorage.setItem(
          DAILY_PREMATCH_SNAPSHOT_KEY,
          JSON.stringify({ dateKey: store.dateKey, items: ultraCompactItems })
        );
      } catch {
        // Ignore storage quota errors
      }
    }
  }
}

export default function App() {
  // Switchable Dark / Light theme state persisted in localStorage
  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY);
      if (saved === 'dark') return true;
      if (saved === 'light') return false;
      return window.matchMedia('(prefers-color-scheme: dark)').matches;
    } catch {
      return false;
    }
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, isDark ? 'dark' : 'light');
    } catch {
      // Ignore storage errors
    }
  }, [isDark]);

  const handleToggleTheme = useCallback(() => {
    writePrefsDirtyFlag(true);
    setIsDark((prev) => !prev);
  }, []);

  const [hideResults, setHideResults] = useState<boolean>(() => {
    try {
      return localStorage.getItem(HIDE_RESULTS_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  });

  const handleToggleHideResults = useCallback(() => {
    writePrefsDirtyFlag(true);
    setHideResults((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(HIDE_RESULTS_STORAGE_KEY, next ? '1' : '0');
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);

  const [activeTab, setActiveTab] = useState<ViewTab>('matches');
  const [todayDateKey, setTodayDateKey] = useState<string>(() => getTodayDateKeyRome());
  const [selectedDateKey, setSelectedDateKey] = useState<string>(() =>
    getTodayDateKeyRome()
  );
  const dayOffset = useMemo(
    () => diffIsoDateKeys(selectedDateKey, todayDateKey),
    [selectedDateKey, todayDateKey]
  );

  const [matches, setMatches] = useState<MatchItem[]>([]);
  const [dateKey, setDateKey] = useState<string>(() => getTodayDateKeyRome());
  const [dateLabel, setDateLabel] = useState<string>(() =>
    formatFullItalianDate(getTodayDateKeyRome())
  );
  const [fetchedAt, setFetchedAt] = useState<string>('');
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [isExportingCsv, setIsExportingCsv] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [toolbarFiltersOpen, setToolbarFiltersOpen] = useState<boolean>(false);

  // Saved customizable checkbox league filter
  const [selectedLeagueKeys, setSelectedLeagueKeys] = useState<Set<string>>(() => {
    try {
      const saved = localStorage.getItem(SELECTED_LEAGUES_STORAGE_KEY);
      if (saved !== null) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          return new Set(parsed);
        }
      }
    } catch {
      // Fall back to default top leagues
    }
    return new Set(DEFAULT_SELECTED_LEAGUE_KEYS);
  });

  const [onlyCheckedLeagues, setOnlyCheckedLeagues] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(ONLY_CHECKED_LEAGUES_STORAGE_KEY);
      return saved === null ? true : saved === '1';
    } catch {
      return true;
    }
  });

  // Search & Analytical Filter states (persisted locally + synced in Firestore)
  const initialFilterSort = useMemo(() => readSavedFilterSortPrefs(), []);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [ppgMode, setPPGMode] = useState<PPGMode>(() => {
    try {
      const saved = localStorage.getItem(PPG_MODE_STORAGE_KEY);
      return saved === 'split' ? 'split' : 'overall';
    } catch {
      return 'overall';
    }
  });
  const [onlyAhShift, setOnlyAhShift] = useState<boolean>(
    Boolean(initialFilterSort.onlyAhShift)
  );
  const [onlyValueMatches, setOnlyValueMatches] = useState<boolean>(
    Boolean(initialFilterSort.onlyValueMatches)
  );
  const [minDiff, setMinDiff] = useState<number>(
    typeof initialFilterSort.minDiff === 'number' ? initialFilterSort.minDiff : 0
  );
  const [oddsFilter, setOddsFilter] = useState<OddsRangeFilter>(
    initialFilterSort.oddsFilter ?? 'all'
  );
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [groupByLeague, setGroupByLeague] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(GROUP_BY_LEAGUE_STORAGE_KEY);
      return saved === null ? true : saved === '1';
    } catch {
      return true;
    }
  });

  // Sorting & Pagination
  const [sortField, setSortField] = useState<SortField>(
    initialFilterSort.sortField ?? 'league'
  );
  const [sortDirection, setSortDirection] = useState<SortDirection>(
    initialFilterSort.sortDirection === 'desc' ? 'desc' : 'asc'
  );
  const [visibleLimit, setVisibleLimit] = useState<number>(100);

  // Sidebar & Drawer
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState<boolean>(false);
  const [selectedMatchId, setSelectedMatchId] = useState<string | null>(null);
  const [csvFiles, setCsvFiles] = useState<CsvParsedFile[]>([]);

  // Firebase Auth, Cloud Archive & Preferences Sync states
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState<boolean>(false);
  const [accountModalOpen, setAccountModalOpen] = useState<boolean>(false);
  const [archives, setArchives] = useState<DailyArchiveRecord[]>([]);
  const [selectedArchiveDateKey, setSelectedArchiveDateKey] = useState<string | null>(null);
  const [isArchivingCurrentDay, setIsArchivingCurrentDay] = useState<boolean>(false);
  const [archiveProgressText, setArchiveProgressText] = useState<string | null>(null);
  const [archiveBannerMessage, setArchiveBannerMessage] = useState<string | null>(null);
  const [isSyncingResults, setIsSyncingResults] = useState<boolean>(false);
  const [prefsSyncStatus, setPrefsSyncStatus] = useState<PreferencesSyncStatus>('idle');

  // Favorites persisted in localStorage + Firestore
  const [favorites, setFavorites] = useState<Set<string>>(() => {
    try {
      const raw = localStorage.getItem(FAVORITES_STORAGE_KEY);
      if (!raw) return new Set();
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? new Set(parsed) : new Set();
    } catch {
      return new Set();
    }
  });

  const inFlightHydrationRef = useRef<Set<string>>(new Set());
  const hydrationRetriesRef = useRef<Map<string, number>>(new Map());
  const drawerH2hFetchedRef = useRef<Set<string>>(new Set());
  const loadRequestSeqRef = useRef<number>(0);
  const matchesRef = useRef<MatchItem[]>(matches);
  matchesRef.current = matches;
  const matchesDateKeyRef = useRef<string>(dateKey);
  matchesDateKeyRef.current = dateKey;
  const preMatchSnapshotRef = useRef<DailyPreMatchSnapshotStore>(
    readDailyPreMatchSnapshot(getTodayDateKeyRome())
  );

  // Refs for Cloud preferences sync race-safety
  const prefsCloudLoadedForUidRef = useRef<string | null>(null);
  const prefsExistsInCloudRef = useRef<boolean>(false);
  const lastSyncedPrefsHashRef = useRef<string>('');
  const isApplyingCloudPrefsRef = useRef<boolean>(false);
  const hasExplicitLeagueEditRef = useRef<boolean>(false);
  const activeVerifiedUidRef = useRef<string | null>(null);

  const captureAndApplyPreMatchFreeze = useCallback(
    (
      targetDateKey: string,
      freshToday: string,
      incomingMatches: MatchItem[]
    ): MatchItem[] => {
      if (targetDateKey !== freshToday) {
        if (preMatchSnapshotRef.current.dateKey !== freshToday) {
          preMatchSnapshotRef.current = readDailyPreMatchSnapshot(freshToday);
        }
        return incomingMatches;
      }

      if (preMatchSnapshotRef.current.dateKey !== freshToday) {
        preMatchSnapshotRef.current = readDailyPreMatchSnapshot(freshToday);
      }

      const items = { ...preMatchSnapshotRef.current.items };
      let changed = false;

      const recordMatchIntoSnapshot = (m: MatchItem) => {
        const existing = items[m.id];
        const canUpdatePpg =
          m.hydrated && m.status !== 'finished' && hasSnapshotPpgOrRank(m);
        const lockedOdds = existing?.odds ?? m.odds ?? null;
        const lockedAsian = existing?.asianOdds ?? m.asianOdds ?? null;
        const oddsAdded =
          Boolean(lockedOdds && !existing?.odds) ||
          Boolean(lockedAsian && !existing?.asianOdds);

        if (!canUpdatePpg && !oddsAdded) return;

        items[m.id] = {
          hasPpgSnapshot: canUpdatePpg
            ? true
            : (existing?.hasPpgSnapshot ?? (existing ? hasSnapshotPpgOrRank(existing) : false)),
          homeRank: canUpdatePpg ? m.homeRank : (existing?.homeRank ?? null),
          awayRank: canUpdatePpg ? m.awayRank : (existing?.awayRank ?? null),
          homeOverall: canUpdatePpg ? m.homeOverall : (existing?.homeOverall ?? null),
          awayOverall: canUpdatePpg ? m.awayOverall : (existing?.awayOverall ?? null),
          homeSplit: canUpdatePpg ? m.homeSplit : (existing?.homeSplit ?? null),
          awaySplit: canUpdatePpg ? m.awaySplit : (existing?.awaySplit ?? null),
          odds: lockedOdds,
          asianOdds: lockedAsian,
        };
        changed = true;
      };

      if (matchesDateKeyRef.current === freshToday) {
        for (const prevM of matchesRef.current) {
          recordMatchIntoSnapshot(prevM);
        }
      }

      for (const m of incomingMatches) {
        recordMatchIntoSnapshot(m);
      }

      if (changed) {
        preMatchSnapshotRef.current = { dateKey: freshToday, items };
        writeDailyPreMatchSnapshot(preMatchSnapshotRef.current);
      }

      return incomingMatches.map((m) => {
        const snap = items[m.id];
        if (!snap) return m;

        const frozenOdds = snap.odds ?? m.odds;
        const frozenAsianOdds = snap.asianOdds ?? m.asianOdds;
        const applyFinishedPpg =
          m.status === 'finished' &&
          (snap.hasPpgSnapshot ?? hasSnapshotPpgOrRank(snap));

        if (
          !applyFinishedPpg &&
          frozenOdds === m.odds &&
          frozenAsianOdds === m.asianOdds
        ) {
          return m;
        }

        if (applyFinishedPpg) {
          return {
            ...m,
            hydrated: true,
            homeRank: snap.homeRank,
            awayRank: snap.awayRank,
            homeOverall: snap.homeOverall,
            awayOverall: snap.awayOverall,
            homeSplit: snap.homeSplit,
            awaySplit: snap.awaySplit,
            odds: frozenOdds,
            asianOdds: frozenAsianOdds,
          };
        }

        return {
          ...m,
          odds: frozenOdds,
          asianOdds: frozenAsianOdds,
        };
      });
    },
    []
  );

  useEffect(() => {
    try {
      localStorage.setItem(ONLY_CHECKED_LEAGUES_STORAGE_KEY, onlyCheckedLeagues ? '1' : '0');
    } catch {
      // Ignore storage errors
    }
  }, [onlyCheckedLeagues]);

  useEffect(() => {
    try {
      localStorage.setItem(GROUP_BY_LEAGUE_STORAGE_KEY, groupByLeague ? '1' : '0');
    } catch {
      // Ignore storage errors
    }
  }, [groupByLeague]);

  useEffect(() => {
    try {
      localStorage.setItem(
        FILTERS_SORT_STORAGE_KEY,
        JSON.stringify({
          minDiff,
          oddsFilter,
          onlyAhShift,
          onlyValueMatches,
          sortField,
          sortDirection,
        })
      );
    } catch {
      // Ignore storage errors
    }
  }, [
    minDiff,
    oddsFilter,
    onlyAhShift,
    onlyValueMatches,
    sortField,
    sortDirection,
  ]);

  const currentPrefs = useMemo<SyncedUserPreferences>(
    () => ({
      selectedLeagueKeys: Array.from(selectedLeagueKeys),
      onlyCheckedLeagues,
      ppgMode,
      theme: isDark ? 'dark' : 'light',
      hideResults,
      groupByLeague,
      favoriteMatchIds: Array.from(favorites),
      minDiff,
      oddsFilter,
      onlyAhShift,
      onlyValueMatches,
      sortField,
      sortDirection,
    }),
    [
      selectedLeagueKeys,
      onlyCheckedLeagues,
      ppgMode,
      isDark,
      hideResults,
      groupByLeague,
      favorites,
      minDiff,
      oddsFilter,
      onlyAhShift,
      onlyValueMatches,
      sortField,
      sortDirection,
    ]
  );

  const currentPrefsRef = useRef<SyncedUserPreferences>(currentPrefs);
  currentPrefsRef.current = currentPrefs;

  // Firebase Authentication listener
  useEffect(() => {
    const unsub = subscribeToAuth((nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
    });
    return () => unsub();
  }, []);

  const isVerifiedUser = isFirebaseUserVerified(user);
  activeVerifiedUidRef.current = user && isVerifiedUser ? user.uid : null;

  const flushPrefsPayload = useCallback(
    (uid: string, payload: SyncedUserPreferences, existsInCloud: boolean) => {
      const targetHash = computePreferencesHash(payload);
      setPrefsSyncStatus('syncing');
      return saveUserPreferences(uid, payload, existsInCloud)
        .then(() => {
          prefsExistsInCloudRef.current = true;
          lastSyncedPrefsHashRef.current = targetHash;
          writeLastSyncedUid(uid);
          if (computePreferencesHash(currentPrefsRef.current) === targetHash) {
            writePrefsDirtyFlag(false);
          }
          setPrefsSyncStatus('synced');
        })
        .catch(() => {
          setPrefsSyncStatus('error');
        });
    },
    []
  );

  // Subscribe to Cloud Archives & UserPreferences once authenticated & verified
  useEffect(() => {
    prefsCloudLoadedForUidRef.current = null;
    prefsExistsInCloudRef.current = false;
    lastSyncedPrefsHashRef.current = '';

    if (!user || !isVerifiedUser) {
      setArchives([]);
      setPrefsSyncStatus('idle');
      return;
    }

    const uid = user.uid;
    setPrefsSyncStatus('syncing');

    const unsubArchives = subscribeUserArchives(uid, (list) => {
      setArchives(list);
    });

    const unsubPrefs = subscribeUserPreferences(
      uid,
      (cloudPrefs) => {
        if (!cloudPrefs) {
          prefsExistsInCloudRef.current = false;
          prefsCloudLoadedForUidRef.current = uid;
          const initialPayload = currentPrefsRef.current;
          void flushPrefsPayload(uid, initialPayload, false);
          return;
        }

        prefsExistsInCloudRef.current = true;
        const incomingHash = computePreferencesHash(cloudPrefs);
        const isFirstHydrationForSession = prefsCloudLoadedForUidRef.current !== uid;
        const dirtyLocally = readPrefsDirtyFlag();
        const lastSyncedUid = readLastSyncedUid();
        const preserveLocalDirtyEdits =
          isFirstHydrationForSession &&
          dirtyLocally &&
          (lastSyncedUid === uid || !lastSyncedUid);

        if (preserveLocalDirtyEdits) {
          prefsCloudLoadedForUidRef.current = uid;
          const localPayload = currentPrefsRef.current;
          const localHash = computePreferencesHash(localPayload);
          if (localHash !== incomingHash) {
            void flushPrefsPayload(uid, localPayload, true);
          } else {
            lastSyncedPrefsHashRef.current = incomingHash;
            writeLastSyncedUid(uid);
            writePrefsDirtyFlag(false);
            setPrefsSyncStatus('synced');
          }
          return;
        }

        if (incomingHash !== lastSyncedPrefsHashRef.current) {
          isApplyingCloudPrefsRef.current = true;
          lastSyncedPrefsHashRef.current = incomingHash;

          const leagueSet = new Set(cloudPrefs.selectedLeagueKeys);
          const favSet = new Set(cloudPrefs.favoriteMatchIds);

          setSelectedLeagueKeys(leagueSet);
          setOnlyCheckedLeagues(cloudPrefs.onlyCheckedLeagues);
          setPPGMode(cloudPrefs.ppgMode);
          setIsDark(cloudPrefs.theme === 'dark');
          setHideResults(cloudPrefs.hideResults);
          setGroupByLeague(cloudPrefs.groupByLeague);
          setFavorites(favSet);
          setMinDiff(cloudPrefs.minDiff);
          setOddsFilter(cloudPrefs.oddsFilter);
          setOnlyAhShift(cloudPrefs.onlyAhShift);
          setOnlyValueMatches(cloudPrefs.onlyValueMatches);
          setSortField(cloudPrefs.sortField);
          setSortDirection(cloudPrefs.sortDirection);

          try {
            localStorage.setItem(
              SELECTED_LEAGUES_STORAGE_KEY,
              JSON.stringify(cloudPrefs.selectedLeagueKeys)
            );
            localStorage.setItem(
              ONLY_CHECKED_LEAGUES_STORAGE_KEY,
              cloudPrefs.onlyCheckedLeagues ? '1' : '0'
            );
            localStorage.setItem(PPG_MODE_STORAGE_KEY, cloudPrefs.ppgMode);
            localStorage.setItem(THEME_STORAGE_KEY, cloudPrefs.theme);
            localStorage.setItem(
              HIDE_RESULTS_STORAGE_KEY,
              cloudPrefs.hideResults ? '1' : '0'
            );
            localStorage.setItem(
              GROUP_BY_LEAGUE_STORAGE_KEY,
              cloudPrefs.groupByLeague ? '1' : '0'
            );
            localStorage.setItem(
              FAVORITES_STORAGE_KEY,
              JSON.stringify(cloudPrefs.favoriteMatchIds)
            );
            localStorage.setItem(
              FILTERS_SORT_STORAGE_KEY,
              JSON.stringify({
                minDiff: cloudPrefs.minDiff,
                oddsFilter: cloudPrefs.oddsFilter,
                onlyAhShift: cloudPrefs.onlyAhShift,
                onlyValueMatches: cloudPrefs.onlyValueMatches,
                sortField: cloudPrefs.sortField,
                sortDirection: cloudPrefs.sortDirection,
              })
            );
          } catch {
            // Ignore storage errors
          }

          window.setTimeout(() => {
            isApplyingCloudPrefsRef.current = false;
          }, 0);
        }

        writeLastSyncedUid(uid);
        writePrefsDirtyFlag(false);
        prefsCloudLoadedForUidRef.current = uid;
        setPrefsSyncStatus('synced');
      },
      () => {
        setPrefsSyncStatus('error');
      }
    );

    return () => {
      unsubArchives();
      unsubPrefs();
    };
  }, [user, isVerifiedUser, flushPrefsPayload]);

  // Quick debounced upload + immediate flush on page hide/unload so fast reloads never drop picks
  useEffect(() => {
    if (!user || !isVerifiedUser) return;
    if (prefsCloudLoadedForUidRef.current !== user.uid) return;
    if (isApplyingCloudPrefsRef.current) return;

    const nextHash = computePreferencesHash(currentPrefs);
    if (nextHash === lastSyncedPrefsHashRef.current) return;

    setPrefsSyncStatus('syncing');
    const uid = user.uid;
    const timer = window.setTimeout(() => {
      void flushPrefsPayload(uid, currentPrefs, prefsExistsInCloudRef.current);
    }, 450);

    return () => window.clearTimeout(timer);
  }, [user, isVerifiedUser, currentPrefs, flushPrefsPayload]);

  useEffect(() => {
    const flushNowIfNeeded = () => {
      const uid = activeVerifiedUidRef.current;
      if (!uid || prefsCloudLoadedForUidRef.current !== uid) return;
      if (isApplyingCloudPrefsRef.current) return;
      const latest = currentPrefsRef.current;
      const nextHash = computePreferencesHash(latest);
      if (nextHash === lastSyncedPrefsHashRef.current && !readPrefsDirtyFlag()) return;
      void flushPrefsPayload(uid, latest, prefsExistsInCloudRef.current);
    };

    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        flushNowIfNeeded();
      }
    };
    window.addEventListener('pagehide', flushNowIfNeeded);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', flushNowIfNeeded);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [flushPrefsPayload]);

  const persistLeagueKeys = useCallback((next: Set<string>, markDirty = true) => {
    const capped = trimLeagueKeysToCap(next);
    if (markDirty) {
      hasExplicitLeagueEditRef.current = true;
      writePrefsDirtyFlag(true);
    }
    try {
      localStorage.setItem(
        SELECTED_LEAGUES_STORAGE_KEY,
        JSON.stringify(Array.from(capped))
      );
    } catch {
      // Ignore storage errors
    }
  }, []);

  const handleToggleLeagueKey = useCallback(
    (leagueKey: string) => {
      writePrefsDirtyFlag(true);
      setSelectedLeagueKeys((prev) => {
        const next = new Set(prev);
        if (next.has(leagueKey)) {
          next.delete(leagueKey);
        } else {
          next.delete(leagueKey);
          next.add(leagueKey);
        }
        const capped = trimLeagueKeysToCap(next);
        persistLeagueKeys(capped, true);
        return capped;
      });
      setOnlyCheckedLeagues(true);
    },
    [persistLeagueKeys]
  );

  const handleToggleMultipleLeagueKeys = useCallback(
    (keys: string[], checked: boolean) => {
      writePrefsDirtyFlag(true);
      setSelectedLeagueKeys((prev) => {
        const next = new Set(prev);
        for (const k of keys) {
          if (checked) {
            next.delete(k);
            next.add(k);
          } else {
            next.delete(k);
          }
        }
        const capped = trimLeagueKeysToCap(next);
        persistLeagueKeys(capped, true);
        return capped;
      });
      setOnlyCheckedLeagues(true);
    },
    [persistLeagueKeys]
  );

  const handleApplyPresetTop = useCallback(() => {
    writePrefsDirtyFlag(true);
    const next = new Set(DEFAULT_SELECTED_LEAGUE_KEYS);
    for (const m of matches) {
      if (m.isPinnedLeague || m.leaguePriority === 1) {
        next.add(m.leagueKey);
      }
    }
    const capped = trimLeagueKeysToCap(next);
    setSelectedLeagueKeys(capped);
    persistLeagueKeys(capped, true);
    setOnlyCheckedLeagues(true);
  }, [matches, persistLeagueKeys]);

  const handleSelectAllToday = useCallback(() => {
    writePrefsDirtyFlag(true);
    setSelectedLeagueKeys((prev) => {
      const next = new Set(prev);
      for (const m of matches) {
        next.delete(m.leagueKey);
        next.add(m.leagueKey);
      }
      const capped = trimLeagueKeysToCap(next);
      persistLeagueKeys(capped, true);
      return capped;
    });
    setOnlyCheckedLeagues(true);
  }, [matches, persistLeagueKeys]);

  const handleClearAllLeagues = useCallback(() => {
    writePrefsDirtyFlag(true);
    const empty = new Set<string>();
    setSelectedLeagueKeys(empty);
    persistLeagueKeys(empty, true);
    setOnlyCheckedLeagues(true);
  }, [persistLeagueKeys]);

  const handleOnlyCheckedLeaguesChange = useCallback((val: boolean) => {
    writePrefsDirtyFlag(true);
    setOnlyCheckedLeagues(val);
  }, []);

  const handleGroupByLeagueChange = useCallback((val: boolean) => {
    writePrefsDirtyFlag(true);
    setGroupByLeague(val);
  }, []);

  const handleMinDiffChange = useCallback((val: number) => {
    writePrefsDirtyFlag(true);
    setMinDiff(val);
  }, []);

  const handleOddsFilterChange = useCallback((val: OddsRangeFilter) => {
    writePrefsDirtyFlag(true);
    setOddsFilter(val);
  }, []);

  const handleOnlyAhShiftChange = useCallback((val: boolean) => {
    writePrefsDirtyFlag(true);
    setOnlyAhShift(val);
  }, []);

  const handleOnlyValueMatchesChange = useCallback((val: boolean) => {
    writePrefsDirtyFlag(true);
    setOnlyValueMatches(val);
  }, []);

  const handlePPGModeChange = (mode: PPGMode) => {
    writePrefsDirtyFlag(true);
    setPPGMode(mode);
    try {
      localStorage.setItem(PPG_MODE_STORAGE_KEY, mode);
    } catch {
      // Ignore storage errors
    }
  };

  const handleToggleFavorite = useCallback((matchId: string) => {
    writePrefsDirtyFlag(true);
    setFavorites((prev) => {
      const next = new Set(prev);
      if (next.has(matchId)) next.delete(matchId);
      else next.add(matchId);
      try {
        localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(Array.from(next)));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);

  const loadMatches = useCallback(
    async (targetDateKey: string, forceRefresh = false) => {
      const requestId = ++loadRequestSeqRef.current;
      const freshToday = getTodayDateKeyRome();
      setTodayDateKey(freshToday);

      if (forceRefresh) {
        setIsRefreshing(true);
      } else {
        setIsLoading(true);
      }
      setErrorMessage(null);
      setDateKey(targetDateKey);
      setDateLabel(formatFullItalianDate(targetDateKey));

      try {
        const url = `/api/matches?date=${encodeURIComponent(targetDateKey)}${
          forceRefresh ? '&refresh=1' : ''
        }`;
        const data = await fetchApiJson<MatchesResponse>(url, undefined, {
          maxRetries: 4,
        });

        if (requestId !== loadRequestSeqRef.current) return;

        inFlightHydrationRef.current.clear();
        hydrationRetriesRef.current.clear();
        drawerH2hFetchedRef.current.clear();

        if (
          localStorage.getItem(SELECTED_LEAGUES_STORAGE_KEY) === null &&
          !prefsCloudLoadedForUidRef.current &&
          !hasExplicitLeagueEditRef.current
        ) {
          setSelectedLeagueKeys((prev) => {
            const next = new Set(prev);
            for (const m of data.matches) {
              if (m.isPinnedLeague || m.leaguePriority === 1) {
                next.add(m.leagueKey);
              }
            }
            const capped = trimLeagueKeysToCap(next);
            persistLeagueKeys(capped, false);
            return capped;
          });
        }

        const stabilizedMatches = captureAndApplyPreMatchFreeze(
          data.dateKey,
          freshToday,
          data.matches
        );
        setMatches(stabilizedMatches);
        setDateKey(data.dateKey);
        setDateLabel(data.dateLabel);
        setFetchedAt(data.fetchedAt);
      } catch (err) {
        if (requestId !== loadRequestSeqRef.current) return;
        console.warn(
          'Feed partite temporaneamente non raggiungibile:',
          err instanceof Error ? err.message : String(err)
        );
        setErrorMessage(
          'Impossibile connettersi al feed delle partite in questo istante. Riprova tra pochi secondi.'
        );
      } finally {
        if (requestId === loadRequestSeqRef.current) {
          setIsLoading(false);
          setIsRefreshing(false);
        }
      }
    },
    [persistLeagueKeys, captureAndApplyPreMatchFreeze]
  );

  useEffect(() => {
    void loadMatches(selectedDateKey, false);
  }, [selectedDateKey, loadMatches]);

  // Toggle between past and future days without resetting active view, filters, search, or sort
  const handleSelectDateKey = useCallback(
    (nextRawDateKey: string) => {
      const freshToday = getTodayDateKeyRome();
      setTodayDateKey(freshToday);
      const clamped = clampDateKeyAroundToday(nextRawDateKey, freshToday);
      setSelectedDateKey(clamped);
      setSelectedMatchId(null);
    },
    []
  );

  const handleSelectTab = (tab: ViewTab) => {
    setActiveTab(tab);
  };

  const handleSort = (field: SortField) => {
    writePrefsDirtyFlag(true);
    if (sortField === field) {
      setSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      const defaultDesc =
        field === 'homeOverallPPG' ||
        field === 'awayOverallPPG' ||
        field === 'overallDiff' ||
        field === 'homeSplitPPG' ||
        field === 'awaySplitPPG' ||
        field === 'splitDiff' ||
        field === 'ahShift';
      setSortDirection(defaultDesc ? 'desc' : 'asc');
    }
  };

  const handleResetFilters = () => {
    writePrefsDirtyFlag(true);
    setSearchQuery('');
    setOnlyAhShift(false);
    setOnlyValueMatches(false);
    setMinDiff(0);
    setOddsFilter('all');
    setStatusFilter('all');
  };

  useEffect(() => {
    setVisibleLimit(100);
  }, [
    searchQuery,
    onlyAhShift,
    onlyValueMatches,
    minDiff,
    oddsFilter,
    statusFilter,
    selectedLeagueKeys,
    onlyCheckedLeagues,
    activeTab,
    selectedDateKey,
  ]);

  // Matches scoped to the user's saved checked leagues
  const matchesInLeagueScope = useMemo(() => {
    if (!onlyCheckedLeagues || activeTab === 'favorites') {
      return matches;
    }
    return matches.filter((m) => selectedLeagueKeys.has(m.leagueKey));
  }, [matches, onlyCheckedLeagues, activeTab, selectedLeagueKeys]);

  // Count how many search hits exist outside checked leagues
  const hiddenSearchMatchesCount = useMemo(() => {
    if (!searchQuery.trim() || !onlyCheckedLeagues || activeTab === 'favorites') return 0;
    let count = 0;
    for (const m of matches) {
      if (!selectedLeagueKeys.has(m.leagueKey) && matchesSearchQuery(m, searchQuery)) {
        count++;
      }
    }
    return count;
  }, [matches, searchQuery, onlyCheckedLeagues, activeTab, selectedLeagueKeys]);

  // Summary KPIs scoped to the user's selected leagues (or favorites in Preferiti tab)
  const statsSummary = useMemo(() => {
    let strongDiffCount = 0;
    let ahShiftCount = 0;
    let valueCount = 0;
    let liveCount = 0;
    let favInDayCount = 0;
    const activeLeagueSet = new Set<string>();

    for (const m of matches) {
      if (favorites.has(m.id)) favInDayCount++;
    }

    const kpiScope =
      activeTab === 'favorites'
        ? matches.filter((m) => favorites.has(m.id))
        : matchesInLeagueScope;

    for (const m of kpiScope) {
      activeLeagueSet.add(m.leagueKey);
      if (m.status === 'live') liveCount++;
      const { ppgDiff } = getMatchPPGs(m, ppgMode);
      if (ppgDiff !== null && Math.abs(ppgDiff) >= 1.0) strongDiffCount++;
      if (m.asianOdds?.lineShifted) ahShiftCount++;
      if (isValueMatch(m, ppgMode).isValue) valueCount++;
    }

    return {
      strongDiffCount,
      ahShiftCount,
      valueCount,
      liveCount,
      favInDayCount,
      scopeTotalCount: kpiScope.length,
      activeLeaguesToday: activeLeagueSet.size,
    };
  }, [matches, matchesInLeagueScope, ppgMode, favorites, activeTab]);

  // Apply Search Bar + Analytical Filters + Sort
  const filteredAndSortedMatches = useMemo(() => {
    const filtered = matchesInLeagueScope.filter((m) => {
      if (!matchesSearchQuery(m, searchQuery)) return false;

      if (activeTab === 'favorites' && !favorites.has(m.id)) return false;

      if (onlyAhShift && !m.asianOdds?.lineShifted) return false;
      if (onlyValueMatches && !isValueMatch(m, ppgMode).isValue) return false;

      if (statusFilter !== 'all' && m.status !== statusFilter) return false;

      if (minDiff > 0) {
        const { ppgDiff } = getMatchPPGs(m, ppgMode);
        if (ppgDiff === null || Math.abs(ppgDiff) < minDiff) return false;
      }

      if (oddsFilter !== 'all') {
        const minOdd = getMin1X2Odd(m);
        if (minOdd === null) return false;
        if (oddsFilter === 'fav' && (minOdd < 1.35 || minOdd > 1.85)) return false;
        if (oddsFilter === 'balanced' && (minOdd <= 1.85 || minOdd > 2.5)) return false;
        if (oddsFilter === 'underdog' && minOdd <= 2.5) return false;
      }

      return true;
    });

    const dir = sortDirection === 'asc' ? 1 : -1;

    filtered.sort((a, b) => {
      if (groupByLeague && sortField === 'league') {
        if (a.leaguePriority !== b.leaguePriority) {
          return (a.leaguePriority - b.leaguePriority) * dir;
        }
        const cCmp = a.country.localeCompare(b.country, 'it');
        if (cCmp !== 0) return cCmp * dir;
        const lCmp = a.leagueName.localeCompare(b.leagueName, 'it');
        if (lCmp !== 0) return lCmp * dir;
        return a.kickoffTimestamp - b.kickoffTimestamp;
      }

      const ppgA = getAllMatchPPGs(a);
      const ppgB = getAllMatchPPGs(b);

      const compareNullable = (
        valA: number | null | undefined,
        valB: number | null | undefined
      ) => {
        const validA = typeof valA === 'number' && !Number.isNaN(valA);
        const validB = typeof valB === 'number' && !Number.isNaN(valB);
        if (!validA && !validB) return a.kickoffTimestamp - b.kickoffTimestamp;
        if (!validA) return 1;
        if (!validB) return -1;
        if (valA === valB) return a.kickoffTimestamp - b.kickoffTimestamp;
        return (valA - valB) * dir;
      };

      switch (sortField) {
        case 'kickoff':
          return (
            (a.kickoffTimestamp - b.kickoffTimestamp) * dir ||
            a.leaguePriority - b.leaguePriority
          );
        case 'homeOverallPPG':
          return compareNullable(ppgA.homeOverallPPG, ppgB.homeOverallPPG);
        case 'awayOverallPPG':
          return compareNullable(ppgA.awayOverallPPG, ppgB.awayOverallPPG);
        case 'overallDiff':
          return compareNullable(
            ppgA.overallDiff !== null ? Math.abs(ppgA.overallDiff) : null,
            ppgB.overallDiff !== null ? Math.abs(ppgB.overallDiff) : null
          );
        case 'homeSplitPPG':
          return compareNullable(ppgA.homeSplitPPG, ppgB.homeSplitPPG);
        case 'awaySplitPPG':
          return compareNullable(ppgA.awaySplitPPG, ppgB.awaySplitPPG);
        case 'splitDiff':
          return compareNullable(
            ppgA.splitDiff !== null ? Math.abs(ppgA.splitDiff) : null,
            ppgB.splitDiff !== null ? Math.abs(ppgB.splitDiff) : null
          );
        case 'odd1':
          return compareNullable(a.odds?.odd1, b.odds?.odd1);
        case 'oddX':
          return compareNullable(a.odds?.oddX, b.odds?.oddX);
        case 'odd2':
          return compareNullable(a.odds?.odd2, b.odds?.odd2);
        case 'ahShift':
          return compareNullable(
            a.asianOdds ? Math.abs(a.asianOdds.lineDelta) : null,
            b.asianOdds ? Math.abs(b.asianOdds.lineDelta) : null
          );
        case 'league':
        default: {
          if (a.leaguePriority !== b.leaguePriority) {
            return (a.leaguePriority - b.leaguePriority) * dir;
          }
          const cCmp = a.country.localeCompare(b.country, 'it');
          if (cCmp !== 0) return cCmp * dir;
          const lCmp = a.leagueName.localeCompare(b.leagueName, 'it');
          if (lCmp !== 0) return lCmp * dir;
          return a.kickoffTimestamp - b.kickoffTimestamp;
        }
      }
    });

    return filtered;
  }, [
    matchesInLeagueScope,
    searchQuery,
    activeTab,
    favorites,
    ppgMode,
    onlyAhShift,
    onlyValueMatches,
    statusFilter,
    minDiff,
    oddsFilter,
    sortField,
    sortDirection,
    groupByLeague,
  ]);

  // Priority hydration for visible matches in the user's checked leagues
  useEffect(() => {
    const visibleSlice = filteredAndSortedMatches.slice(0, visibleLimit);
    const neededItems: MatchItem[] = [];
    const seenIds = new Set<string>();

    const canHydrate = (m: MatchItem) =>
      !m.hydrated &&
      !inFlightHydrationRef.current.has(m.id) &&
      (hydrationRetriesRef.current.get(m.id) ?? 0) < 2;

    if (selectedMatchId) {
      const sel = matches.find((m) => m.id === selectedMatchId);
      const needsDrawerH2h =
        sel &&
        sel.source === 'flashscore' &&
        sel.h2hMatches.length === 0 &&
        !drawerH2hFetchedRef.current.has(sel.id) &&
        !inFlightHydrationRef.current.has(sel.id);
      if (sel && (canHydrate(sel) || needsDrawerH2h)) {
        neededItems.push(sel);
        seenIds.add(sel.id);
      }
    }

    for (const m of visibleSlice) {
      if (neededItems.length >= 20) break;
      if (canHydrate(m) && !seenIds.has(m.id)) {
        neededItems.push(m);
        seenIds.add(m.id);
      }
    }

    if (neededItems.length === 0) return;

    const neededIds = neededItems.map((m) => m.id);
    const activeSeq = loadRequestSeqRef.current;
    const requestedDateKey = selectedDateKey;
    const openedIdSnapshot = selectedMatchId;

    const timer = setTimeout(async () => {
      for (const id of neededIds) {
        inFlightHydrationRef.current.add(id);
        hydrationRetriesRef.current.set(
          id,
          (hydrationRetriesRef.current.get(id) ?? 0) + 1
        );
        if (openedIdSnapshot && id === openedIdSnapshot) {
          drawerH2hFetchedRef.current.add(id);
        }
      }

      try {
        const data = await fetchApiJson<{ matches?: MatchItem[] }>(
          '/api/matches/hydrate',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              matchIds: neededIds,
              items: neededItems,
              dateKey: requestedDateKey,
              dayOffset,
            }),
          },
          { maxRetries: 2 }
        );
        if (activeSeq !== loadRequestSeqRef.current) return;
        if (!data.matches || data.matches.length === 0) return;

        const freshToday = getTodayDateKeyRome();
        const stabilized = captureAndApplyPreMatchFreeze(
          requestedDateKey,
          freshToday,
          data.matches
        );
        const updatedMap = new Map(stabilized.map((m) => [m.id, m]));
        setMatches((prev) => prev.map((item) => updatedMap.get(item.id) ?? item));
      } catch {
        // Retry allowed via finally cleanup below up to max 2 attempts
      } finally {
        for (const id of neededIds) {
          inFlightHydrationRef.current.delete(id);
        }
      }
    }, 120);

    return () => clearTimeout(timer);
  }, [
    filteredAndSortedMatches,
    visibleLimit,
    selectedMatchId,
    matches,
    selectedDateKey,
    dayOffset,
    captureAndApplyPreMatchFreeze,
  ]);

  const handleExportCsv = useCallback(async () => {
    if (isExportingCsv || filteredAndSortedMatches.length === 0) return;
    setIsExportingCsv(true);
    try {
      const hydrated = await hydrateMatchesForExport(
        filteredAndSortedMatches.slice(0, 300),
        dayOffset,
        dateKey
      );
      const stabilized = captureAndApplyPreMatchFreeze(
        dateKey,
        getTodayDateKeyRome(),
        hydrated
      );
      const prefix =
        activeTab === 'favorites' ? 'quotappg_preferiti' : 'quotappg_partite';
      exportMatchesToCSV(dateKey || 'oggi', stabilized, prefix);
    } finally {
      setIsExportingCsv(false);
    }
  }, [
    isExportingCsv,
    filteredAndSortedMatches,
    dayOffset,
    dateKey,
    activeTab,
    captureAndApplyPreMatchFreeze,
  ]);

  const handleCloseDrawer = useCallback(() => {
    setSelectedMatchId(null);
  }, []);

  const handleAddCsvFiles = useCallback((incoming: CsvParsedFile[]) => {
    setCsvFiles((prev) => {
      const incomingNames = new Set(incoming.map((f) => f.fileName));
      const kept = prev.filter((f) => !incomingNames.has(f.fileName));
      return [...kept, ...incoming];
    });
  }, []);

  const handleRemoveCsvFile = useCallback((fileId: string) => {
    setCsvFiles((prev) => prev.filter((f) => f.id !== fileId));
  }, []);

  const handleClearCsvFiles = useCallback(() => {
    setCsvFiles([]);
  }, []);

  const handleSignIn = useCallback(async () => {
    await signInWithGoogle();
  }, []);

  const handleSignOut = useCallback(async () => {
    await signOutGoogle();
  }, []);

  const handleArchiveCurrentDay = useCallback(async () => {
    if (!user || !isVerifiedUser) {
      setAccountModalOpen(true);
      return;
    }
    if (isArchivingCurrentDay) return;

    const targetMatches =
      matchesInLeagueScope.length > 0 ? matchesInLeagueScope : matches;
    if (targetMatches.length === 0) return;

    setIsArchivingCurrentDay(true);
    setArchiveProgressText('Preparazione salvataggio...');
    setArchiveBannerMessage(null);
    try {
      const res = await saveDailyArchiveToCloud({
        userUid: user.uid,
        dateKey,
        dateLabel,
        dayOffset,
        matchesToSave: targetMatches,
        onProgress: setArchiveProgressText,
      });
      setSelectedArchiveDateKey(dateKey);
      setArchiveBannerMessage(
        `Giornata ${dateKey} salvata in Archivio Cloud (${res.savedCount} partite aggiornate${
          res.lockedFinishedSkipped > 0
            ? `, ${res.lockedFinishedSkipped} finali già bloccate`
            : ''
        }).`
      );
      window.setTimeout(() => setArchiveBannerMessage(null), 5000);
    } catch (err) {
      console.error('Errore salvataggio archivio Cloud:', err);
      setErrorMessage(
        'Impossibile salvare la giornata nel database Cloud. Verifica la connessione e riprova.'
      );
    } finally {
      setIsArchivingCurrentDay(false);
      setArchiveProgressText(null);
    }
  }, [
    user,
    isVerifiedUser,
    isArchivingCurrentDay,
    matchesInLeagueScope,
    matches,
    dateKey,
    dateLabel,
    dayOffset,
  ]);

  const handleSyncDayResults = useCallback(
    async (archive: DailyArchiveRecord, existingMatches: ArchivedMatchRecord[]) => {
      if (!user || !isVerifiedUser || isSyncingResults) return;
      setIsSyncingResults(true);
      setArchiveProgressText('Sincronizzazione risultati finali...');
      try {
        await syncArchivedDayResults({
          userUid: user.uid,
          archive,
          existingMatches,
          onProgress: setArchiveProgressText,
        });
      } catch (err) {
        console.error('Errore sync archivio Cloud:', err);
        setErrorMessage(
          'Impossibile aggiornare i risultati finali in archivio in questo momento.'
        );
      } finally {
        setIsSyncingResults(false);
        setArchiveProgressText(null);
      }
    },
    [user, isVerifiedUser, isSyncingResults]
  );

  const handleSaveNotes = useCallback(
    async (targetDateKey: string, notes: string) => {
      if (!user || !isVerifiedUser) return;
      await updateArchiveNotes(user.uid, targetDateKey, notes);
    },
    [user, isVerifiedUser]
  );

  const handleSaveMatchNote = useCallback(
    async (targetDateKey: string, matchId: string, userNote: string) => {
      if (!user || !isVerifiedUser) return;
      await updateArchivedMatchNote(user.uid, targetDateKey, matchId, userNote);
    },
    [user, isVerifiedUser]
  );

  const handleDeleteArchive = useCallback(
    async (targetDateKey: string) => {
      if (!user || !isVerifiedUser) return;
      await deleteArchivedDay(user.uid, targetDateKey);
      setSelectedArchiveDateKey((prev) => (prev === targetDateKey ? null : prev));
    },
    [user, isVerifiedUser]
  );

  const archivedDateKeys = useMemo(
    () => new Set(archives.map((a) => a.dateKey)),
    [archives]
  );

  const isCurrentDayArchived = useMemo(
    () => archivedDateKeys.has(dateKey),
    [archivedDateKeys, dateKey]
  );

  const selectedMatch = useMemo(
    () => matches.find((m) => m.id === selectedMatchId) ?? null,
    [matches, selectedMatchId]
  );

  const hasActiveFilters =
    searchQuery.trim() !== '' ||
    onlyAhShift ||
    onlyValueMatches ||
    minDiff > 0 ||
    oddsFilter !== 'all' ||
    statusFilter !== 'all';

  const formattedUpdatedTime = useMemo(() => {
    if (!fetchedAt) return '';
    try {
      return new Intl.DateTimeFormat('it-IT', {
        hour: '2-digit',
        minute: '2-digit',
      }).format(new Date(fetchedAt));
    } catch {
      return '';
    }
  }, [fetchedAt]);

  return (
    <div
      id="top"
      className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 transition-colors"
    >
      <TopBar
        activeTab={activeTab}
        onSelectTab={handleSelectTab}
        selectedDateKey={selectedDateKey}
        todayDateKey={todayDateKey}
        onSelectDateKey={handleSelectDateKey}
        favoritesCount={statsSummary.favInDayCount}
        archivesCount={archives.length}
        isLoading={isLoading}
        isRefreshing={isRefreshing}
        onRefresh={() => void loadMatches(selectedDateKey, true)}
        isDark={isDark}
        onToggleTheme={handleToggleTheme}
        user={user}
        prefsSyncStatus={prefsSyncStatus}
        onOpenAccountModal={() => setAccountModalOpen(true)}
        archivedDateKeys={archivedDateKeys}
      />

      <div className="flex-1 flex max-w-[1640px] w-full mx-auto">
        {activeTab === 'history' ? (
          <CsvViewerPage
            files={csvFiles}
            onAddFiles={handleAddCsvFiles}
            onRemoveFile={handleRemoveCsvFile}
            onClearAll={handleClearCsvFiles}
            favorites={favorites}
            onToggleFavorite={handleToggleFavorite}
            ppgMode={ppgMode}
            onPPGModeChange={handlePPGModeChange}
            hideResults={hideResults}
            onToggleHideResults={handleToggleHideResults}
          />
        ) : activeTab === 'archive' ? (
          <ArchiveView
            user={user}
            authReady={authReady}
            archives={archives}
            selectedDateKey={selectedArchiveDateKey}
            onSelectDateKey={setSelectedArchiveDateKey}
            onSignIn={handleSignIn}
            onSignOut={handleSignOut}
            currentDayKey={dateKey}
            currentDayLabel={dateLabel}
            currentDayMatchesCount={matchesInLeagueScope.length || matches.length}
            currentDayMatches={matchesInLeagueScope.length > 0 ? matchesInLeagueScope : matches}
            isArchivingCurrentDay={isArchivingCurrentDay}
            archiveProgressText={archiveProgressText}
            onArchiveCurrentDay={handleArchiveCurrentDay}
            onSyncDayResults={handleSyncDayResults}
            isSyncingResults={isSyncingResults}
            onSaveNotes={handleSaveNotes}
            onSaveMatchNote={handleSaveMatchNote}
            onDeleteArchive={handleDeleteArchive}
            hideResults={hideResults}
            onToggleHideResults={handleToggleHideResults}
            selectedLeagueKeys={selectedLeagueKeys}
          />
        ) : (
          <>
          <LeagueSidebar
            allDayMatches={matches}
            selectedLeagueKeys={selectedLeagueKeys}
            onToggleLeagueKey={handleToggleLeagueKey}
            onToggleMultipleLeagueKeys={handleToggleMultipleLeagueKeys}
            onApplyPresetTop={handleApplyPresetTop}
            onSelectAllToday={handleSelectAllToday}
            onClearAllLeagues={handleClearAllLeagues}
            onlyCheckedLeagues={onlyCheckedLeagues}
            onOnlyCheckedLeaguesChange={handleOnlyCheckedLeaguesChange}
            mobileOpen={mobileSidebarOpen}
            onCloseMobile={() => setMobileSidebarOpen(false)}
            isCloudSynced={isVerifiedUser}
          />

          <main className="flex-1 min-w-0 px-3 sm:px-4 pb-2.5 space-y-2">
            {/* Persistent Context/KPI Strip & Toolbar */}
            <div
              className={`sticky top-[var(--topbar-h,49px)] -mx-3 sm:-mx-4 px-3 sm:px-4 pt-2 sm:pt-2.5 pb-2 space-y-1.5 sm:space-y-2 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 transition-colors ${
                toolbarFiltersOpen ? 'z-40' : 'z-20'
              }`}
            >
              {/* Compact Single-Line Context & KPI Strip */}
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs">
                <div className="flex flex-wrap items-baseline gap-1.5 min-w-0">
                  <h1 className="font-display text-sm sm:text-base font-bold tracking-tight text-slate-900 dark:text-slate-100">
                    {activeTab === 'favorites' ? 'Preferiti' : 'Partite del Giorno'}
                  </h1>
                  <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                    ·
                  </span>
                  <span className="text-slate-600 dark:text-slate-400 capitalize">
                    {dateLabel || 'Caricamento...'}
                  </span>
                  {formattedUpdatedTime && (
                    <>
                      <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                        ·
                      </span>
                      <span className="font-mono tabular-nums text-[11px] text-slate-400 dark:text-slate-500">
                        Agg. {formattedUpdatedTime}
                      </span>
                    </>
                  )}
                  {isCurrentDayArchived && (
                    <>
                      <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                        ·
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedArchiveDateKey(dateKey);
                          setActiveTab('archive');
                        }}
                        className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                      >
                        In Archivio
                      </button>
                    </>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  <span>
                    <span className="font-sans">Match: </span>
                    <strong className="text-slate-900 dark:text-slate-100">
                      {isLoading ? '—' : `${statsSummary.scopeTotalCount}/${matches.length}`}
                    </strong>
                  </span>
                  <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                    ·
                  </span>
                  <span>
                    <span className="font-sans">Shift AH: </span>
                    <strong className="text-emerald-700 dark:text-emerald-400">
                      {isLoading ? '—' : statsSummary.ahShiftCount}
                    </strong>
                  </span>
                  <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                    ·
                  </span>
                  <span>
                    <span className="font-sans">|Δ PPG|≥1: </span>
                    <strong className="text-blue-700 dark:text-blue-400">
                      {isLoading ? '—' : statsSummary.strongDiffCount}
                    </strong>
                  </span>
                  <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                    ·
                  </span>
                  <span>
                    <span className="font-sans">Leghe: </span>
                    <strong className="text-slate-800 dark:text-slate-200">
                      {statsSummary.activeLeaguesToday}
                    </strong>
                  </span>
                </div>
              </div>

              {/* Compact Search + Collapsible "Filtri" Window + Live + Backtest + Contextual CSV */}
              <MatchToolbar
                searchQuery={searchQuery}
                onSearchChange={setSearchQuery}
                ppgMode={ppgMode}
                onPPGModeChange={handlePPGModeChange}
                onlyAhShift={onlyAhShift}
                onOnlyAhShiftChange={handleOnlyAhShiftChange}
                ahShiftCount={statsSummary.ahShiftCount}
                onlyValueMatches={onlyValueMatches}
                onOnlyValueMatchesChange={handleOnlyValueMatchesChange}
                valueCount={statsSummary.valueCount}
                minDiff={minDiff}
                onMinDiffChange={handleMinDiffChange}
                oddsFilter={oddsFilter}
                onOddsFilterChange={handleOddsFilterChange}
                statusFilter={statusFilter}
                onStatusFilterChange={setStatusFilter}
                liveCount={statsSummary.liveCount}
                groupByLeague={groupByLeague}
                onGroupByLeagueChange={handleGroupByLeagueChange}
                activeLeaguesCount={statsSummary.activeLeaguesToday}
                hasActiveFilters={hasActiveFilters}
                onResetFilters={handleResetFilters}
                onOpenMobileSidebar={() => setMobileSidebarOpen(true)}
                shownCount={filteredAndSortedMatches.length}
                totalInActiveLeagues={statsSummary.scopeTotalCount}
                activeTab={activeTab}
                onExportCsv={() => void handleExportCsv()}
                isExportingCsv={isExportingCsv}
                onArchiveCurrentDay={() => void handleArchiveCurrentDay()}
                isArchivingCurrentDay={isArchivingCurrentDay}
                isCurrentDayArchived={isCurrentDayArchived}
                hideResults={hideResults}
                onToggleHideResults={handleToggleHideResults}
                onFiltersOpenChange={setToolbarFiltersOpen}
              />
            </div>

            {dayOffset < -7 && isCurrentDayArchived && (
              <div className="flex items-center justify-between gap-3 px-3 py-2 bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 rounded-md text-xs text-blue-900 dark:text-blue-200">
                <span>
                  Questa giornata oltre i 7 giorni è salvata integralmente nel tuo Archivio Cloud con tutte le leghe e quote pre-match.
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedArchiveDateKey(dateKey);
                    setActiveTab('archive');
                  }}
                  className="px-2.5 py-1 font-semibold bg-white dark:bg-slate-900 border border-blue-300 dark:border-blue-700 rounded hover:bg-blue-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                >
                  Apri in Archivio
                </button>
              </div>
            )}

            {archiveBannerMessage && (
              <div className="flex items-center justify-between gap-3 px-3 py-2 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 rounded-md text-xs text-emerald-900 dark:text-emerald-200">
                <span>{archiveBannerMessage}</span>
                <button
                  type="button"
                  onClick={() => setActiveTab('archive')}
                  className="px-2.5 py-1 font-semibold bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-700 rounded hover:bg-emerald-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                >
                  Apri Archivio
                </button>
              </div>
            )}

            {/* Error Banner */}
            {errorMessage && (
              <div className="flex items-center justify-between gap-3 px-3 py-2 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 rounded-md text-xs text-rose-800 dark:text-rose-200">
                <span>{errorMessage}</span>
                <button
                  type="button"
                  onClick={() => void loadMatches(selectedDateKey, true)}
                  className="px-2.5 py-1 font-semibold bg-white dark:bg-slate-900 border border-rose-300 dark:border-rose-700 rounded hover:bg-rose-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                >
                  Riprova
                </button>
              </div>
            )}

            {/* Main Compact Analytical Grid */}
            <MatchesTable
              matches={filteredAndSortedMatches}
              isLoading={isLoading}
              ppgMode={ppgMode}
              groupByLeague={groupByLeague && sortField === 'league'}
              sortField={sortField}
              sortDirection={sortDirection}
              onSort={handleSort}
              favorites={favorites}
              onToggleFavorite={handleToggleFavorite}
              selectedMatchId={selectedMatchId}
              onSelectMatch={(m) => setSelectedMatchId(m.id)}
              onResetFilters={handleResetFilters}
              noLeaguesSelected={
                onlyCheckedLeagues &&
                selectedLeagueKeys.size === 0 &&
                activeTab !== 'favorites'
              }
              onRestoreTopLeagues={handleApplyPresetTop}
              hiddenSearchMatchesCount={hiddenSearchMatchesCount}
              hiddenByLeagueFilterOnly={
                onlyCheckedLeagues &&
                activeTab !== 'favorites' &&
                matchesInLeagueScope.length === 0 &&
                matches.length > 0
              }
              onShowAllLeaguesForSearch={() => handleOnlyCheckedLeaguesChange(false)}
              visibleLimit={visibleLimit}
              onLoadMore={() => setVisibleLimit((prev) => prev + 100)}
              hideResults={hideResults}
              isFavoritesEmpty={
                activeTab === 'favorites' &&
                statsSummary.favInDayCount === 0 &&
                !hasActiveFilters
              }
              onShowAllMatches={() => setActiveTab('matches')}
            />

            {/* Quiet Footer */}
            <footer className="pt-1 pb-4 text-[11px] text-slate-400 dark:text-slate-500 flex flex-wrap items-center justify-between gap-2">
              <span>
                QuotaPPG · Quote 1X2 e Asian Handicap da ScoreTrend · Risultati, PPG e classifiche da Flashscore.
              </span>
              <span>Clicca su una partita per aprire la scheda completa con classifica e quote.</span>
            </footer>
          </main>
          </>
        )}
        </div>

      {/* Match Detail Slide-Over Drawer */}
      <MatchDetailDrawer
        match={activeTab === 'history' || activeTab === 'archive' ? null : selectedMatch}
        initialPPGMode={ppgMode}
        isFavorite={selectedMatch ? favorites.has(selectedMatch.id) : false}
        onToggleFavorite={handleToggleFavorite}
        onClose={handleCloseDrawer}
        hideResults={hideResults}
      />

      <CloudAccountModal
        open={accountModalOpen}
        onClose={() => setAccountModalOpen(false)}
        user={user}
        prefsSyncStatus={prefsSyncStatus}
        archivesCount={archives.length}
        currentDayKey={dateKey}
        currentDayMatchesCount={matchesInLeagueScope.length || matches.length}
        isArchivingCurrentDay={isArchivingCurrentDay}
        onSignIn={handleSignIn}
        onSignOut={handleSignOut}
        onArchiveCurrentDay={handleArchiveCurrentDay}
        onOpenArchiveTab={() => setActiveTab('archive')}
      />

      <OfflineIndicator />
    </div>
  );
}
