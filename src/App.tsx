import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import { TopBar } from './components/TopBar';
import { LeagueSidebar } from './components/LeagueSidebar';
import {
  MatchToolbar,
  type OddsRangeFilter,
  type StatusFilter,
} from './components/MatchToolbar';
import { MatchesTable } from './components/MatchesTable';
import { MatchDetailDrawer } from './components/MatchDetailDrawer';
import { ArchiveView } from './components/ArchiveView';
import {
  FIREBASE_PROJECT_ID,
  isFirebaseUserVerified,
  signInWithGoogle,
  signOutGoogle,
  subscribeToAuth,
} from './lib/firebase';
import {
  deleteArchivedDay,
  exportArchivedRecordsToCSV,
  hydrateMatchesBeforeArchive,
  matchItemToArchivedRecord,
  saveDailyArchiveToCloud,
  subscribeUserArchives,
  syncArchivedDayResults,
  updateArchiveNotes,
} from './services/archiveService';
import {
  computePreferencesHash,
  sanitizeUserPreferences,
  saveUserPreferences,
  subscribeUserPreferences,
  type PreferencesSyncStatus,
  type SyncedUserPreferences,
} from './services/preferencesService';
import type {
  ArchivedMatchRecord,
  DailyArchiveRecord,
  MatchItem,
  MatchesResponse,
  PPGMode,
  SortDirection,
  SortField,
  TeamFormSummary,
  ViewTab,
} from './types/match';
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
const DAILY_PREMATCH_SNAPSHOT_KEY = 'quotappg_daily_prematch_snapshot_v1';

interface DailyPreMatchSnapshotItem {
  homeRank: number | null;
  awayRank: number | null;
  homeOverall: TeamFormSummary | null;
  awayOverall: TeamFormSummary | null;
  homeSplit: TeamFormSummary | null;
  awaySplit: TeamFormSummary | null;
}

interface DailyPreMatchSnapshotStore {
  dateKey: string;
  items: Record<string, DailyPreMatchSnapshotItem>;
}

function hasSnapshotPpgOrRank(m: MatchItem): boolean {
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
          homeRank: item.homeRank,
          awayRank: item.awayRank,
          homeOverall: stripRecentMatchesForStorage(item.homeOverall),
          awayOverall: stripRecentMatchesForStorage(item.awayOverall),
          homeSplit: stripRecentMatchesForStorage(item.homeSplit),
          awaySplit: stripRecentMatchesForStorage(item.awaySplit),
        };
      }
      localStorage.setItem(
        DAILY_PREMATCH_SNAPSHOT_KEY,
        JSON.stringify({ dateKey: store.dateKey, items: compactItems })
      );
    } catch {
      // Ignore storage quota errors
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
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Firebase Auth & Historical Archives state
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState<boolean>(false);
  const [archives, setArchives] = useState<DailyArchiveRecord[]>([]);
  const [selectedArchiveDateKey, setSelectedArchiveDateKey] = useState<string | null>(null);
  const [isArchivingDay, setIsArchivingDay] = useState<boolean>(false);
  const [isSyncingResults, setIsSyncingResults] = useState<boolean>(false);
  const [archiveProgressText, setArchiveProgressText] = useState<string | null>(null);
  const [archiveBanner, setArchiveBanner] = useState<{
    type: 'success' | 'error';
    message: string;
    savedDateKey?: string;
    unauthorizedDomain?: string;
  } | null>(null);
  const [copiedBannerDomain, setCopiedBannerDomain] = useState<boolean>(false);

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

  // Search & Analytical Filter states
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [ppgMode, setPPGMode] = useState<PPGMode>(() => {
    try {
      const saved = localStorage.getItem(PPG_MODE_STORAGE_KEY);
      return saved === 'split' ? 'split' : 'overall';
    } catch {
      return 'overall';
    }
  });
  const [onlyAhShift, setOnlyAhShift] = useState<boolean>(false);
  const [onlyValueMatches, setOnlyValueMatches] = useState<boolean>(false);
  const [minDiff, setMinDiff] = useState<number>(0);
  const [oddsFilter, setOddsFilter] = useState<OddsRangeFilter>('all');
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
  const [sortField, setSortField] = useState<SortField>('league');
  const [sortDirection, setSortDirection] = useState<SortDirection>('asc');
  const [visibleLimit, setVisibleLimit] = useState<number>(100);

  // Sidebar & Drawer
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState<boolean>(false);
  const [selectedMatchId, setSelectedMatchId] = useState<string | null>(null);

  // Favorites persisted in localStorage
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

  const [prefsSyncStatus, setPrefsSyncStatus] = useState<PreferencesSyncStatus>('idle');
  const cloudPrefsLoadedRef = useRef<boolean>(false);
  const cloudPrefsExistsRef = useRef<boolean>(false);
  const lastSyncedPrefsHashRef = useRef<string>('');

  const inFlightHydrationRef = useRef<Set<string>>(new Set());
  const loadRequestSeqRef = useRef<number>(0);
  const matchesRef = useRef<MatchItem[]>(matches);
  matchesRef.current = matches;
  const matchesDateKeyRef = useRef<string>(dateKey);
  matchesDateKeyRef.current = dateKey;
  const preMatchSnapshotRef = useRef<DailyPreMatchSnapshotStore>(
    readDailyPreMatchSnapshot(getTodayDateKeyRome())
  );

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

      if (matchesDateKeyRef.current === freshToday) {
        for (const prevM of matchesRef.current) {
          if (
            prevM.hydrated &&
            prevM.status !== 'finished' &&
            hasSnapshotPpgOrRank(prevM)
          ) {
            items[prevM.id] = {
              homeRank: prevM.homeRank,
              awayRank: prevM.awayRank,
              homeOverall: prevM.homeOverall,
              awayOverall: prevM.awayOverall,
              homeSplit: prevM.homeSplit,
              awaySplit: prevM.awaySplit,
            };
            changed = true;
          }
        }
      }

      for (const m of incomingMatches) {
        if (m.hydrated && m.status !== 'finished' && hasSnapshotPpgOrRank(m)) {
          items[m.id] = {
            homeRank: m.homeRank,
            awayRank: m.awayRank,
            homeOverall: m.homeOverall,
            awayOverall: m.awayOverall,
            homeSplit: m.homeSplit,
            awaySplit: m.awaySplit,
          };
          changed = true;
        }
      }

      if (changed) {
        preMatchSnapshotRef.current = { dateKey: freshToday, items };
        writeDailyPreMatchSnapshot(preMatchSnapshotRef.current);
      }

      return incomingMatches.map((m) => {
        if (m.status !== 'finished') return m;
        const snap = items[m.id];
        if (!snap) return m;
        return {
          ...m,
          hydrated: true,
          homeRank: snap.homeRank,
          awayRank: snap.awayRank,
          homeOverall: snap.homeOverall,
          awayOverall: snap.awayOverall,
          homeSplit: snap.homeSplit,
          awaySplit: snap.awaySplit,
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

  const currentPrefsPayload = useMemo<SyncedUserPreferences>(
    () =>
      sanitizeUserPreferences({
        selectedLeagueKeys: Array.from(selectedLeagueKeys),
        onlyCheckedLeagues,
        ppgMode,
        theme: isDark ? 'dark' : 'light',
        hideResults,
        groupByLeague,
        favoriteMatchIds: Array.from(favorites),
      }),
    [
      selectedLeagueKeys,
      onlyCheckedLeagues,
      ppgMode,
      isDark,
      hideResults,
      groupByLeague,
      favorites,
    ]
  );

  const currentLocalPrefsRef = useRef<SyncedUserPreferences>(currentPrefsPayload);
  currentLocalPrefsRef.current = currentPrefsPayload;

  const applyRemotePreferencesToState = useCallback((remote: SyncedUserPreferences) => {
    setSelectedLeagueKeys(new Set(remote.selectedLeagueKeys));
    setOnlyCheckedLeagues(remote.onlyCheckedLeagues);
    setPPGMode(remote.ppgMode);
    setIsDark(remote.theme === 'dark');
    setHideResults(remote.hideResults);
    setGroupByLeague(remote.groupByLeague);
    setFavorites(new Set(remote.favoriteMatchIds));

    try {
      localStorage.setItem(
        SELECTED_LEAGUES_STORAGE_KEY,
        JSON.stringify(remote.selectedLeagueKeys)
      );
      localStorage.setItem(
        ONLY_CHECKED_LEAGUES_STORAGE_KEY,
        remote.onlyCheckedLeagues ? '1' : '0'
      );
      localStorage.setItem(PPG_MODE_STORAGE_KEY, remote.ppgMode);
      localStorage.setItem(THEME_STORAGE_KEY, remote.theme);
      localStorage.setItem(HIDE_RESULTS_STORAGE_KEY, remote.hideResults ? '1' : '0');
      localStorage.setItem(
        GROUP_BY_LEAGUE_STORAGE_KEY,
        remote.groupByLeague ? '1' : '0'
      );
      localStorage.setItem(
        FAVORITES_STORAGE_KEY,
        JSON.stringify(remote.favoriteMatchIds)
      );
    } catch {
      // Ignore storage errors
    }
  }, []);

  // Subscribe to Firebase Auth
  useEffect(() => {
    const unsub = subscribeToAuth((user) => {
      setAuthUser(user);
      setAuthReady(true);
    });
    return () => unsub();
  }, []);

  const authVerified = isFirebaseUserVerified(authUser);

  // Subscribe to user's saved daily archives once authenticated and verified
  useEffect(() => {
    if (!authReady || !authUser || !authVerified) {
      setArchives([]);
      return;
    }
    const unsub = subscribeUserArchives(authUser.uid, (list) => {
      setArchives(list);
      setSelectedArchiveDateKey((prev) => {
        if (prev && list.some((item) => item.dateKey === prev)) return prev;
        return list[0]?.dateKey ?? null;
      });
    });
    return () => unsub();
  }, [authReady, authUser, authVerified]);

  // Subscribe to cross-device user preferences once authenticated and verified
  useEffect(() => {
    if (!authReady || !authUser || !authVerified) {
      cloudPrefsLoadedRef.current = false;
      cloudPrefsExistsRef.current = false;
      lastSyncedPrefsHashRef.current = '';
      setPrefsSyncStatus('idle');
      return;
    }

    let cancelled = false;
    cloudPrefsLoadedRef.current = false;
    setPrefsSyncStatus('syncing');

    const unsub = subscribeUserPreferences(
      authUser.uid,
      (remotePrefs) => {
        if (cancelled) return;

        if (!remotePrefs) {
          cloudPrefsExistsRef.current = false;
          const initialPayload = currentLocalPrefsRef.current;
          const initialHash = computePreferencesHash(initialPayload);
          lastSyncedPrefsHashRef.current = initialHash;
          cloudPrefsLoadedRef.current = true;

          void saveUserPreferences(authUser.uid, initialPayload, false)
            .then(() => {
              if (cancelled) return;
              cloudPrefsExistsRef.current = true;
              setPrefsSyncStatus('synced');
            })
            .catch((err) => {
              if (cancelled) return;
              console.error('Preferences bootstrap error:', err);
              setPrefsSyncStatus('error');
            });
          return;
        }

        cloudPrefsExistsRef.current = true;
        const remoteHash = computePreferencesHash(remotePrefs);
        if (remoteHash !== lastSyncedPrefsHashRef.current) {
          lastSyncedPrefsHashRef.current = remoteHash;
          applyRemotePreferencesToState(remotePrefs);
        }
        cloudPrefsLoadedRef.current = true;
        setPrefsSyncStatus('synced');
      },
      () => {
        if (!cancelled) {
          setPrefsSyncStatus('error');
        }
      }
    );

    return () => {
      cancelled = true;
      unsub();
    };
  }, [authReady, authUser, authVerified, applyRemotePreferencesToState]);

  // Debounced auto-save of preference changes to Cloud Firestore
  useEffect(() => {
    if (!authReady || !authUser || !authVerified || !cloudPrefsLoadedRef.current) {
      return;
    }

    const nextHash = computePreferencesHash(currentPrefsPayload);
    if (nextHash === lastSyncedPrefsHashRef.current) return;

    setPrefsSyncStatus('syncing');
    const uid = authUser.uid;
    const timer = setTimeout(() => {
      void saveUserPreferences(uid, currentPrefsPayload, cloudPrefsExistsRef.current)
        .then(() => {
          cloudPrefsExistsRef.current = true;
          lastSyncedPrefsHashRef.current = nextHash;
          setPrefsSyncStatus('synced');
        })
        .catch((err) => {
          console.error('Preferences sync error:', err);
          setPrefsSyncStatus('error');
        });
    }, 450);

    return () => clearTimeout(timer);
  }, [authReady, authUser, authVerified, currentPrefsPayload]);

  const handleForceSyncPreferences = useCallback(async () => {
    if (!authUser || !authVerified) return;
    setPrefsSyncStatus('syncing');
    const payload = currentLocalPrefsRef.current;
    const hash = computePreferencesHash(payload);
    try {
      await saveUserPreferences(authUser.uid, payload, cloudPrefsExistsRef.current);
      cloudPrefsExistsRef.current = true;
      lastSyncedPrefsHashRef.current = hash;
      cloudPrefsLoadedRef.current = true;
      setPrefsSyncStatus('synced');
    } catch (err) {
      console.error('Manual preferences sync error:', err);
      setPrefsSyncStatus('error');
    }
  }, [authUser, authVerified]);

  const persistLeagueKeys = useCallback((next: Set<string>) => {
    try {
      localStorage.setItem(
        SELECTED_LEAGUES_STORAGE_KEY,
        JSON.stringify(Array.from(next))
      );
    } catch {
      // Ignore storage errors
    }
  }, []);

  const handleToggleLeagueKey = useCallback(
    (leagueKey: string) => {
      setSelectedLeagueKeys((prev) => {
        const next = new Set(prev);
        if (next.has(leagueKey)) next.delete(leagueKey);
        else next.add(leagueKey);
        persistLeagueKeys(next);
        return next;
      });
      setOnlyCheckedLeagues(true);
    },
    [persistLeagueKeys]
  );

  const handleToggleMultipleLeagueKeys = useCallback(
    (keys: string[], checked: boolean) => {
      setSelectedLeagueKeys((prev) => {
        const next = new Set(prev);
        for (const k of keys) {
          if (checked) next.add(k);
          else next.delete(k);
        }
        persistLeagueKeys(next);
        return next;
      });
      setOnlyCheckedLeagues(true);
    },
    [persistLeagueKeys]
  );

  const handleApplyPresetTop = useCallback(() => {
    const next = new Set(DEFAULT_SELECTED_LEAGUE_KEYS);
    for (const m of matches) {
      if (m.isPinnedLeague || m.leaguePriority === 1) {
        next.add(m.leagueKey);
      }
    }
    setSelectedLeagueKeys(next);
    persistLeagueKeys(next);
    setOnlyCheckedLeagues(true);
  }, [matches, persistLeagueKeys]);

  const handleSelectAllToday = useCallback(() => {
    setSelectedLeagueKeys((prev) => {
      const next = new Set(prev);
      for (const m of matches) {
        next.add(m.leagueKey);
      }
      persistLeagueKeys(next);
      return next;
    });
    setOnlyCheckedLeagues(true);
  }, [matches, persistLeagueKeys]);

  const handleClearAllLeagues = useCallback(() => {
    const empty = new Set<string>();
    setSelectedLeagueKeys(empty);
    persistLeagueKeys(empty);
    setOnlyCheckedLeagues(true);
  }, [persistLeagueKeys]);

  const handlePPGModeChange = (mode: PPGMode) => {
    setPPGMode(mode);
    try {
      localStorage.setItem(PPG_MODE_STORAGE_KEY, mode);
    } catch {
      // Ignore storage errors
    }
  };

  const handleToggleFavorite = useCallback((matchId: string) => {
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

        if (
          !cloudPrefsExistsRef.current &&
          localStorage.getItem(SELECTED_LEAGUES_STORAGE_KEY) === null
        ) {
          setSelectedLeagueKeys((prev) => {
            const next = new Set(prev);
            for (const m of data.matches) {
              if (m.isPinnedLeague || m.leaguePriority === 1) {
                next.add(m.leagueKey);
              }
            }
            return next;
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
    []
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

      if (activeTab === 'archive' && archives.some((a) => a.dateKey === clamped)) {
        setSelectedArchiveDateKey(clamped);
      }
    },
    [activeTab, archives]
  );

  const handleSelectTab = (tab: ViewTab) => {
    setActiveTab(tab);
  };

  const handleSort = (field: SortField) => {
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
    setSearchQuery('');
    setOnlyAhShift(false);
    setOnlyValueMatches(false);
    setMinDiff(0);
    setOddsFilter('all');
    setStatusFilter('all');
    if (activeTab === 'favorites') {
      setActiveTab('matches');
    }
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
    if (!searchQuery.trim() || !onlyCheckedLeagues) return 0;
    let count = 0;
    for (const m of matches) {
      if (!selectedLeagueKeys.has(m.leagueKey) && matchesSearchQuery(m, searchQuery)) {
        count++;
      }
    }
    return count;
  }, [matches, searchQuery, onlyCheckedLeagues, selectedLeagueKeys]);

  // Summary KPIs scoped to the user's selected leagues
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

    for (const m of matchesInLeagueScope) {
      activeLeagueSet.add(m.leagueKey);
      if (activeTab !== 'favorites' || favorites.has(m.id)) {
        if (m.status === 'live') liveCount++;
      }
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
    if (activeTab === 'archive') return;

    const visibleSlice = filteredAndSortedMatches.slice(0, visibleLimit);
    const neededItems: MatchItem[] = [];
    const seenIds = new Set<string>();

    if (selectedMatchId) {
      const sel = matches.find((m) => m.id === selectedMatchId);
      if (sel && !sel.hydrated && !inFlightHydrationRef.current.has(sel.id)) {
        neededItems.push(sel);
        seenIds.add(sel.id);
      }
    }

    for (const m of visibleSlice) {
      if (neededItems.length >= 20) break;
      if (
        !m.hydrated &&
        !seenIds.has(m.id) &&
        !inFlightHydrationRef.current.has(m.id)
      ) {
        neededItems.push(m);
        seenIds.add(m.id);
      }
    }

    if (neededItems.length === 0) return;

    const neededIds = neededItems.map((m) => m.id);

    const timer = setTimeout(async () => {
      for (const id of neededIds) {
        inFlightHydrationRef.current.add(id);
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
              dateKey: selectedDateKey,
              dayOffset,
            }),
          },
          { maxRetries: 2 }
        );
        if (!data.matches || data.matches.length === 0) return;

        const freshToday = getTodayDateKeyRome();
        const stabilized = captureAndApplyPreMatchFreeze(
          selectedDateKey,
          freshToday,
          data.matches
        );
        const updatedMap = new Map(stabilized.map((m) => [m.id, m]));
        setMatches((prev) => prev.map((item) => updatedMap.get(item.id) ?? item));
      } catch {
        for (const id of neededIds) {
          inFlightHydrationRef.current.delete(id);
        }
      }
    }, 150);

    return () => clearTimeout(timer);
  }, [
    activeTab,
    filteredAndSortedMatches,
    visibleLimit,
    selectedMatchId,
    matches,
    selectedDateKey,
    dayOffset,
  ]);

  // End-of-Day Cloud Archive Handler
  const handleArchiveCurrentDay = useCallback(async () => {
    const targetMatches =
      activeTab === 'archive' ? matchesInLeagueScope : filteredAndSortedMatches;
    if (!dateKey || targetMatches.length === 0) return;

    setArchiveBanner(null);
    setIsArchivingDay(true);

    try {
      let currentUser = authUser;
      if (!currentUser) {
        setArchiveProgressText('Accesso Google in corso...');
        currentUser = await signInWithGoogle();
      }

      if (!isFirebaseUserVerified(currentUser)) {
        setArchiveBanner({
          type: 'error',
          message:
            'Verifica prima la tua email dal link ricevuto nella casella di posta (apri il menu "Verifica" in alto) per attivare il salvataggio Cloud.',
        });
        return;
      }

      const result = await saveDailyArchiveToCloud({
        userUid: currentUser.uid,
        dateKey,
        dateLabel: dateLabel || dateKey,
        dayOffset,
        matchesToSave: targetMatches,
        onProgress: setArchiveProgressText,
      });

      setSelectedArchiveDateKey(dateKey);
      setArchiveBanner({
        type: 'success',
        message: `Giornata ${dateKey} archiviata (${result.savedCount} partite salvate${
          result.lockedFinishedSkipped > 0
            ? `, ${result.lockedFinishedSkipped} finali già bloccati`
            : ''
        }).`,
        savedDateKey: dateKey,
      });
    } catch (error) {
      console.error('Archive error:', error);
      const rawErr = error instanceof Error ? error.message : String(error);
      const isUnauthorizedDomain = rawErr.includes('unauthorized-domain');
      const currentHost = typeof window !== 'undefined' ? window.location.hostname : '';
      const msg = rawErr.includes('Quota exceeded')
        ? 'Quota giornaliera Firestore raggiunta. Riprova domani oppure usa il pulsante CSV.'
        : isUnauthorizedDomain
          ? `Dominio "${currentHost}" non autorizzato in Firebase Authentication (Impostazioni → Domini autorizzati).`
          : rawErr.includes('popup-blocked')
            ? 'Il browser ha bloccato il popup di accesso Google. Consenti i popup per questo sito e riprova.'
            : rawErr.includes('popup-closed-by-user')
              ? 'Accesso Google annullato. Puoi comunque scaricare subito il file CSV.'
              : rawErr.includes('Missing or insufficient permissions') ||
                  rawErr.includes('permission-denied')
                ? (() => {
                    let opDetail = '';
                    try {
                      const parsed = JSON.parse(rawErr) as { operationType?: string };
                      if (parsed?.operationType) {
                        opDetail = ` (${parsed.operationType})`;
                      }
                    } catch {
                      // Ignore non-JSON error text
                    }
                    return `Permessi Firestore insufficienti${opDetail}. Ricarica la pagina o esci e rientra con Google, poi riprova.`;
                  })()
                : rawErr.includes('client is offline') || rawErr.includes('unavailable')
                  ? 'Connessione a Cloud Firestore momentaneamente non disponibile. Riprova tra qualche secondo.'
                  : 'Impossibile completare il salvataggio Cloud in questo momento.';
      setCopiedBannerDomain(false);
      setArchiveBanner({
        type: 'error',
        message: msg,
        unauthorizedDomain: isUnauthorizedDomain ? currentHost : undefined,
      });
    } finally {
      setIsArchivingDay(false);
      setArchiveProgressText(null);
    }
  }, [
    activeTab,
    matchesInLeagueScope,
    filteredAndSortedMatches,
    dateKey,
    dateLabel,
    dayOffset,
    authUser,
  ]);

  const handleQuickExportCsv = useCallback(async () => {
    if (filteredAndSortedMatches.length === 0) return;
    const hydrated = await hydrateMatchesBeforeArchive(
      filteredAndSortedMatches.slice(0, 300),
      dayOffset,
      undefined,
      dateKey
    );
    const records = hydrated.map((m) =>
      matchItemToArchivedRecord('local_export', dateKey || 'oggi', m)
    );
    exportArchivedRecordsToCSV(dateKey || 'oggi', records);
  }, [filteredAndSortedMatches, dayOffset, dateKey]);

  const handleExportFavoritesCsv = useCallback(async () => {
    const favMatches = matches.filter((m) => favorites.has(m.id));
    if (favMatches.length === 0) return;
    const hydrated = await hydrateMatchesBeforeArchive(
      favMatches.slice(0, 300),
      dayOffset,
      undefined,
      dateKey
    );
    const records = hydrated.map((m) =>
      matchItemToArchivedRecord('local_export', dateKey || 'oggi', m)
    );
    exportArchivedRecordsToCSV(
      dateKey || 'oggi',
      records,
      'quotappg_preferiti'
    );
  }, [matches, favorites, dayOffset, dateKey]);

  const handleSyncDayResults = useCallback(
    async (archive: DailyArchiveRecord, existingMatches: ArchivedMatchRecord[]) => {
      if (!authUser) return;
      setIsSyncingResults(true);
      setArchiveProgressText('Sincronizzazione risultati finali...');
      try {
        const res = await syncArchivedDayResults({
          userUid: authUser.uid,
          archive,
          existingMatches,
          onProgress: setArchiveProgressText,
        });
        setArchiveBanner({
          type: 'success',
          message: `Sincronizzazione completata: ${res.newlyFinishedCount} nuovi risultati finali consolidati su ${res.updatedCount} partite verificate.`,
        });
      } catch (error) {
        console.error('Sync results error:', error);
        setArchiveBanner({
          type: 'error',
          message: 'Errore durante la sincronizzazione dei risultati finali.',
        });
      } finally {
        setIsSyncingResults(false);
        setArchiveProgressText(null);
      }
    },
    [authUser]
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
    statusFilter !== 'all' ||
    activeTab === 'favorites';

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
        authUser={authUser}
        authReady={authReady}
        prefsSyncStatus={prefsSyncStatus}
        onSignIn={async () => {
          await signInWithGoogle();
        }}
        onSignOut={async () => {
          await signOutGoogle();
        }}
        onForceSyncNow={handleForceSyncPreferences}
      />

      {activeTab === 'archive' ? (
        <ArchiveView
          user={authUser}
          authReady={authReady}
          archives={archives}
          selectedDateKey={selectedArchiveDateKey}
          onSelectDateKey={setSelectedArchiveDateKey}
          onSignIn={async () => {
            await signInWithGoogle();
          }}
          onSignOut={async () => {
            await signOutGoogle();
          }}
          currentDayKey={dateKey}
          currentDayLabel={dateLabel}
          currentDayMatchesCount={matchesInLeagueScope.length}
          currentDayMatches={matchesInLeagueScope}
          isArchivingCurrentDay={isArchivingDay}
          archiveProgressText={archiveProgressText}
          onArchiveCurrentDay={handleArchiveCurrentDay}
          onSyncDayResults={handleSyncDayResults}
          isSyncingResults={isSyncingResults}
          onSaveNotes={async (dKey, notes) => {
            if (!authUser) return;
            await updateArchiveNotes(authUser.uid, dKey, notes);
          }}
          onDeleteArchive={async (dKey) => {
            if (!authUser) return;
            await deleteArchivedDay(authUser.uid, dKey);
          }}
          isDark={isDark}
          onToggleTheme={handleToggleTheme}
          hideResults={hideResults}
          onToggleHideResults={handleToggleHideResults}
        />
      ) : (
        <div className="flex-1 flex max-w-[1640px] w-full mx-auto">
          <LeagueSidebar
            allDayMatches={matches}
            selectedLeagueKeys={selectedLeagueKeys}
            onToggleLeagueKey={handleToggleLeagueKey}
            onToggleMultipleLeagueKeys={handleToggleMultipleLeagueKeys}
            onApplyPresetTop={handleApplyPresetTop}
            onSelectAllToday={handleSelectAllToday}
            onClearAllLeagues={handleClearAllLeagues}
            onlyCheckedLeagues={onlyCheckedLeagues}
            onOnlyCheckedLeaguesChange={setOnlyCheckedLeagues}
            mobileOpen={mobileSidebarOpen}
            onCloseMobile={() => setMobileSidebarOpen(false)}
          />

          <main className="flex-1 min-w-0 px-3 sm:px-4 py-2.5 space-y-2">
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
              </div>

              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                <span>
                  <span className="font-sans">Match: </span>
                  <strong className="text-slate-900 dark:text-slate-100">
                    {isLoading ? '—' : `${matchesInLeagueScope.length}/${matches.length}`}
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

            {/* Archive Feedback Banner */}
            {archiveBanner && (
              <div
                className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 border rounded-md text-xs ${
                  archiveBanner.type === 'success'
                    ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
                    : 'bg-rose-50 dark:bg-rose-950/60 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
                }`}
              >
                <div className="space-y-0.5 min-w-0">
                  <div>{archiveBanner.message}</div>
                  {archiveBanner.unauthorizedDomain && (
                    <div className="text-[11px] text-rose-700 dark:text-rose-300">
                      Aggiungi <code className="font-mono font-semibold px-1 py-0.2 bg-white/80 dark:bg-slate-900/80 rounded">{archiveBanner.unauthorizedDomain}</code> su Firebase Console → Authentication → Impostazioni → Domini autorizzati.
                    </div>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {archiveBanner.unauthorizedDomain && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          if (!archiveBanner.unauthorizedDomain) return;
                          void navigator.clipboard
                            ?.writeText(archiveBanner.unauthorizedDomain)
                            .then(() => {
                              setCopiedBannerDomain(true);
                              setTimeout(() => setCopiedBannerDomain(false), 2000);
                            });
                        }}
                        className="px-2.5 py-0.5 font-semibold bg-white dark:bg-slate-900 border border-rose-300 dark:border-rose-700 rounded hover:bg-rose-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        {copiedBannerDomain ? 'Copiato ✓' : 'Copia dominio'}
                      </button>
                      <a
                        href={`https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/authentication/settings`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-2.5 py-0.5 font-semibold bg-rose-700 text-white rounded hover:bg-rose-800 dark:bg-rose-600 dark:hover:bg-rose-500"
                      >
                        Apri Firebase Auth →
                      </a>
                    </>
                  )}
                  {archiveBanner.savedDateKey && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedArchiveDateKey(archiveBanner.savedDateKey ?? null);
                        setActiveTab('archive');
                        setArchiveBanner(null);
                      }}
                      className="px-2.5 py-0.5 font-semibold bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-700 rounded hover:bg-emerald-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      Apri Archivio →
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setArchiveBanner(null)}
                    className="px-1.5 py-0.5 text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                  >
                    Chiudi
                  </button>
                </div>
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

            {/* Compact Search + Collapsible "Filtri" Window + End-of-Day Archive + Dark Mode Switch */}
            <MatchToolbar
              searchQuery={searchQuery}
              onSearchChange={setSearchQuery}
              ppgMode={ppgMode}
              onPPGModeChange={handlePPGModeChange}
              onlyAhShift={onlyAhShift}
              onOnlyAhShiftChange={setOnlyAhShift}
              ahShiftCount={statsSummary.ahShiftCount}
              onlyValueMatches={onlyValueMatches}
              onOnlyValueMatchesChange={setOnlyValueMatches}
              valueCount={statsSummary.valueCount}
              minDiff={minDiff}
              onMinDiffChange={setMinDiff}
              oddsFilter={oddsFilter}
              onOddsFilterChange={setOddsFilter}
              statusFilter={statusFilter}
              onStatusFilterChange={setStatusFilter}
              liveCount={statsSummary.liveCount}
              groupByLeague={groupByLeague}
              onGroupByLeagueChange={setGroupByLeague}
              activeLeaguesCount={statsSummary.activeLeaguesToday}
              hasActiveFilters={hasActiveFilters}
              onResetFilters={handleResetFilters}
              onOpenMobileSidebar={() => setMobileSidebarOpen(true)}
              shownCount={filteredAndSortedMatches.length}
              totalInActiveLeagues={matchesInLeagueScope.length}
              onArchiveDay={() => void handleArchiveCurrentDay()}
              isArchivingDay={isArchivingDay}
              archiveProgressText={archiveProgressText}
              onQuickExportCsv={() => void handleQuickExportCsv()}
              favoritesInDayCount={statsSummary.favInDayCount}
              onExportFavoritesCsv={() => void handleExportFavoritesCsv()}
              hideResults={hideResults}
              onToggleHideResults={handleToggleHideResults}
              isDark={isDark}
              onToggleTheme={handleToggleTheme}
            />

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
              onShowAllLeaguesForSearch={() => setOnlyCheckedLeagues(false)}
              visibleLimit={visibleLimit}
              onLoadMore={() => setVisibleLimit((prev) => prev + 100)}
              hideResults={hideResults}
            />

            {/* Quiet Footer */}
            <footer className="pt-1 pb-4 text-[11px] text-slate-400 dark:text-slate-500 flex flex-wrap items-center justify-between gap-2">
              <span>
                QuotaPPG · PPG Overall e U5 Casa/Away da Flashscore · Asian Handicap Pinnacle da AsianTrend · Archivio Cloud.
              </span>
              <span>Clicca su una partita per aprire la scheda completa con classifica e quote.</span>
            </footer>
          </main>
        </div>
      )}

      {/* Match Detail Slide-Over Drawer */}
      <MatchDetailDrawer
        match={selectedMatch}
        initialPPGMode={ppgMode}
        isFavorite={selectedMatch ? favorites.has(selectedMatch.id) : false}
        onToggleFavorite={handleToggleFavorite}
        onClose={() => setSelectedMatchId(null)}
        hideResults={hideResults}
      />
    </div>
  );
}
