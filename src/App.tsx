import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { TopBar } from './components/TopBar';
import { LeagueSidebar } from './components/LeagueSidebar';
import {
  MatchToolbar,
  type OddsRangeFilter,
  type StatusFilter,
} from './components/MatchToolbar';
import { MatchesTable } from './components/MatchesTable';
import { MatchDetailDrawer } from './components/MatchDetailDrawer';
import { CsvViewerPage } from './components/CsvViewerPage';
import { OfflineIndicator } from './components/OfflineIndicator';
import type {
  AsianHandicapOdds,
  MatchItem,
  MatchOdds,
  MatchesResponse,
  PPGMode,
  SortDirection,
  SortField,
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
const DAILY_PREMATCH_SNAPSHOT_KEY = 'quotappg_daily_prematch_snapshot_v1';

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
  const [csvFiles, setCsvFiles] = useState<CsvParsedFile[]>([]);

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
        hydrationRetriesRef.current.clear();
        drawerH2hFetchedRef.current.clear();

        if (localStorage.getItem(SELECTED_LEAGUES_STORAGE_KEY) === null) {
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
    },
    []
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
        isLoading={isLoading}
        isRefreshing={isRefreshing}
        onRefresh={() => void loadMatches(selectedDateKey, true)}
        isDark={isDark}
        onToggleTheme={handleToggleTheme}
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
            onOnlyCheckedLeaguesChange={setOnlyCheckedLeagues}
            mobileOpen={mobileSidebarOpen}
            onCloseMobile={() => setMobileSidebarOpen(false)}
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
                totalInActiveLeagues={statsSummary.scopeTotalCount}
                activeTab={activeTab}
                onExportCsv={() => void handleExportCsv()}
                isExportingCsv={isExportingCsv}
                hideResults={hideResults}
                onToggleHideResults={handleToggleHideResults}
                onFiltersOpenChange={setToolbarFiltersOpen}
              />
            </div>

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
              onShowAllLeaguesForSearch={() => setOnlyCheckedLeagues(false)}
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
        match={activeTab === 'history' ? null : selectedMatch}
        initialPPGMode={ppgMode}
        isFavorite={selectedMatch ? favorites.has(selectedMatch.id) : false}
        onToggleFavorite={handleToggleFavorite}
        onClose={handleCloseDrawer}
        hideResults={hideResults}
      />

      <OfflineIndicator />
    </div>
  );
}
