import { useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Archive,
  Check,
  ChevronDown,
  Download,
  FileJson,
  Lock,
  LogIn,
  LogOut,
  RefreshCw,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import type {
  ArchivedMatchRecord,
  DailyArchiveRecord,
  FinalResultCode,
  MatchItem,
  PPGMode,
} from '../types/match';
import {
  formatAsianLine,
  formatOdd,
  formatPPG,
  formatSignedDiff,
} from '../utils/analytics';
import {
  exportArchivedRecordsToCSV,
  exportArchivedRecordsToJSON,
  matchItemToArchivedRecord,
  subscribeArchiveMatches,
} from '../services/archiveService';

interface ArchiveViewProps {
  user: User | null;
  authReady: boolean;
  archives: DailyArchiveRecord[];
  selectedDateKey: string | null;
  onSelectDateKey: (dateKey: string) => void;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  currentDayKey: string;
  currentDayLabel: string;
  currentDayMatchesCount: number;
  currentDayMatches: MatchItem[];
  isArchivingCurrentDay: boolean;
  archiveProgressText: string | null;
  onArchiveCurrentDay: () => Promise<void>;
  onSyncDayResults: (
    archive: DailyArchiveRecord,
    matches: ArchivedMatchRecord[]
  ) => Promise<void>;
  isSyncingResults: boolean;
  onSaveNotes: (dateKey: string, notes: string) => Promise<void>;
  onDeleteArchive: (dateKey: string) => Promise<void>;
}

type ArchiveStatusFilter = 'all' | 'finished' | 'pending' | 'ahShift';
type OutcomeFilter = 'all' | '1' | 'X' | '2';

export function ArchiveView({
  user,
  authReady,
  archives,
  selectedDateKey,
  onSelectDateKey,
  onSignIn,
  onSignOut,
  currentDayKey,
  currentDayLabel,
  currentDayMatchesCount,
  currentDayMatches,
  isArchivingCurrentDay,
  archiveProgressText,
  onArchiveCurrentDay,
  onSyncDayResults,
  isSyncingResults,
  onSaveNotes,
  onDeleteArchive,
}: ArchiveViewProps) {
  const [archivedMatches, setArchivedMatches] = useState<ArchivedMatchRecord[]>([]);
  const [isLoadingMatches, setIsLoadingMatches] = useState<boolean>(false);

  const [searchQuery, setSearchQuery] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<ArchiveStatusFilter>('all');
  const [outcomeFilter, setOutcomeFilter] = useState<OutcomeFilter>('all');
  const [ppgMode, setPPGMode] = useState<PPGMode>('overall');
  const [filtersOpen, setFiltersOpen] = useState<boolean>(false);
  const popoverRef = useRef<HTMLDivElement>(null);

  const [notesDraft, setNotesDraft] = useState<string>('');
  const [isSavingNotes, setIsSavingNotes] = useState<boolean>(false);
  const [notesSavedToast, setNotesSavedToast] = useState<boolean>(false);
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState<boolean>(false);

  useEffect(() => {
    if (!filtersOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setFiltersOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFiltersOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [filtersOpen]);

  const activeArchive = useMemo(() => {
    if (!archives.length) return null;
    if (selectedDateKey) {
      const found = archives.find((a) => a.dateKey === selectedDateKey);
      if (found) return found;
    }
    return archives[0];
  }, [archives, selectedDateKey]);

  useEffect(() => {
    setNotesDraft(activeArchive?.notes ?? '');
    setConfirmDeleteKey(null);
  }, [activeArchive?.dateKey, activeArchive?.notes]);

  useEffect(() => {
    if (!user || !activeArchive) {
      setArchivedMatches([]);
      return;
    }
    setIsLoadingMatches(true);
    const unsub = subscribeArchiveMatches(user.uid, activeArchive.dateKey, (items) => {
      setArchivedMatches(items);
      setIsLoadingMatches(false);
    });
    return () => unsub();
  }, [user, activeArchive?.dateKey]);

  const postMatchStats = useMemo(() => {
    let count1 = 0;
    let countX = 0;
    let count2 = 0;
    let over25Hits = 0;
    let finishedTotal = 0;
    let pendingTotal = 0;

    let ppgFavTotal = 0;
    let ppgFavWins = 0;
    let ppgFavUnbeaten = 0;

    let ahShiftFinished = 0;
    let ahShiftDirectionalWins = 0;
    let ahShiftDirectionalUnbeaten = 0;

    let winningOddsSum = 0;
    let winningOddsCount = 0;

    for (const m of archivedMatches) {
      if (m.status !== 'finished' || m.homeScore < 0 || m.awayScore < 0) {
        pendingTotal++;
        continue;
      }

      finishedTotal++;
      if (m.finalResult === '1') count1++;
      else if (m.finalResult === 'X') countX++;
      else if (m.finalResult === '2') count2++;

      if (m.homeScore + m.awayScore >= 3) {
        over25Hits++;
      }

      const winOdd =
        m.finalResult === '1'
          ? m.odd1
          : m.finalResult === 'X'
            ? m.oddX
            : m.finalResult === '2'
              ? m.odd2
              : -1;
      if (winOdd > 1) {
        winningOddsSum += winOdd;
        winningOddsCount++;
      }

      const hPPG = ppgMode === 'split' ? m.homeSplitPPG : m.homeOverallPPG;
      const aPPG = ppgMode === 'split' ? m.awaySplitPPG : m.awayOverallPPG;
      if (hPPG >= 0 && aPPG >= 0) {
        const diff = hPPG - aPPG;
        if (Math.abs(diff) >= 0.8) {
          ppgFavTotal++;
          const homeFav = diff > 0;
          if ((homeFav && m.finalResult === '1') || (!homeFav && m.finalResult === '2')) {
            ppgFavWins++;
            ppgFavUnbeaten++;
          } else if (m.finalResult === 'X') {
            ppgFavUnbeaten++;
          }
        }
      }

      if (m.hasAsian && m.ahLineShifted && Math.abs(m.ahLineDelta) >= 0.01) {
        ahShiftFinished++;
        const backedHome = m.ahLineDelta < 0;
        if (
          (backedHome && m.finalResult === '1') ||
          (!backedHome && m.finalResult === '2')
        ) {
          ahShiftDirectionalWins++;
          ahShiftDirectionalUnbeaten++;
        } else if (m.finalResult === 'X') {
          ahShiftDirectionalUnbeaten++;
        }
      }
    }

    return {
      finishedTotal,
      pendingTotal,
      count1,
      countX,
      count2,
      over25Pct: finishedTotal > 0 ? Math.round((over25Hits / finishedTotal) * 100) : null,
      ppgFavTotal,
      ppgFavWinPct:
        ppgFavTotal > 0 ? Math.round((ppgFavWins / ppgFavTotal) * 100) : null,
      ppgFavUnbeatenPct:
        ppgFavTotal > 0 ? Math.round((ppgFavUnbeaten / ppgFavTotal) * 100) : null,
      ahShiftFinished,
      ahShiftWinPct:
        ahShiftFinished > 0
          ? Math.round((ahShiftDirectionalWins / ahShiftFinished) * 100)
          : null,
      ahShiftUnbeatenPct:
        ahShiftFinished > 0
          ? Math.round((ahShiftDirectionalUnbeaten / ahShiftFinished) * 100)
          : null,
      avgWinningOdd:
        winningOddsCount > 0 ? (winningOddsSum / winningOddsCount).toFixed(2) : null,
    };
  }, [archivedMatches, ppgMode]);

  const filteredMatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return archivedMatches.filter((m) => {
      if (q) {
        const hay = `${m.homeTeam} ${m.awayTeam} ${m.leagueName} ${m.country}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (statusFilter === 'finished' && m.status !== 'finished') return false;
      if (statusFilter === 'pending' && m.status === 'finished') return false;
      if (statusFilter === 'ahShift' && !m.ahLineShifted) return false;
      if (outcomeFilter !== 'all' && m.finalResult !== outcomeFilter) return false;
      return true;
    });
  }, [archivedMatches, searchQuery, statusFilter, outcomeFilter]);

  const activeFiltersCount =
    (statusFilter !== 'all' ? 1 : 0) + (outcomeFilter !== 'all' ? 1 : 0);

  const handleResetFilters = () => {
    setSearchQuery('');
    setStatusFilter('all');
    setOutcomeFilter('all');
  };

  const handleSaveNotesClick = async () => {
    if (!activeArchive) return;
    setIsSavingNotes(true);
    try {
      await onSaveNotes(activeArchive.dateKey, notesDraft);
      setNotesSavedToast(true);
      setTimeout(() => setNotesSavedToast(false), 2500);
    } finally {
      setIsSavingNotes(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!activeArchive) return;
    setIsDeleting(true);
    try {
      await onDeleteArchive(activeArchive.dateKey);
      setConfirmDeleteKey(null);
    } finally {
      setIsDeleting(false);
    }
  };

  const handleExportCurrentSnapshotCsv = () => {
    const tempRecords = currentDayMatches.map((m) =>
      matchItemToArchivedRecord('local_export', currentDayKey || 'oggi', m)
    );
    exportArchivedRecordsToCSV(currentDayKey || 'oggi', tempRecords);
  };

  if (!authReady) {
    return (
      <main className="flex-1 max-w-[1640px] w-full mx-auto px-4 py-8">
        <div className="bg-white border border-slate-200 rounded-md p-6 text-center text-xs text-slate-500">
          Inizializzazione Archivio Cloud...
        </div>
      </main>
    );
  }

  if (!user) {
    return (
      <main className="flex-1 max-w-[960px] w-full mx-auto px-4 py-8">
        <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
          <div className="space-y-1">
            <h1 className="font-display text-xl font-bold tracking-tight text-slate-900">
              Archivio Storico Fine Giornata
            </h1>
            <p className="text-xs text-slate-600 max-w-2xl">
              Conserva a fine giornata tutte le partite dei campionati selezionati con risultati
              finali ufficiali, PPG Overall, U5 Casa / U5 Away, quote 1X2 e linee Asian Apertura /
              Chiusura.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => void onSignIn()}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md transition-colors cursor-pointer"
            >
              <LogIn className="w-3.5 h-3.5" />
              <span>Accedi con Google per attivare l&apos;Archivio Cloud</span>
            </button>

            {currentDayMatchesCount > 0 && (
              <button
                type="button"
                onClick={handleExportCurrentSnapshotCsv}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-md transition-colors cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Scarica CSV Giornata ({currentDayMatchesCount} match)</span>
              </button>
            )}
          </div>
        </div>
      </main>
    );
  }

  return (
    <div className="flex-1 flex flex-col lg:flex-row max-w-[1640px] w-full mx-auto">
      {/* Compact Left Sidebar: Saved Historical Dates */}
      <aside className="w-full lg:w-60 shrink-0 bg-white border-b lg:border-b-0 lg:border-r border-slate-200 flex flex-col">
        <div className="p-2.5 border-b border-slate-200 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-slate-900 truncate">
                Archivio Cloud
              </div>
              <div className="text-[10px] text-slate-500 truncate">{user.email}</div>
            </div>
            <button
              type="button"
              onClick={() => void onSignOut()}
              title="Disconnetti account"
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] text-slate-600 hover:text-slate-900 border border-slate-200 rounded hover:bg-slate-50 cursor-pointer shrink-0"
            >
              <LogOut className="w-3 h-3" />
              <span>Esci</span>
            </button>
          </div>

          {currentDayKey && currentDayMatchesCount > 0 && (
            <button
              type="button"
              disabled={isArchivingCurrentDay}
              onClick={() => void onArchiveCurrentDay()}
              className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-60 rounded transition-colors cursor-pointer"
            >
              <Archive className="w-3.5 h-3.5" />
              <span>
                {isArchivingCurrentDay
                  ? archiveProgressText || 'Salvo...'
                  : `Salva ${currentDayKey} (${currentDayMatchesCount})`}
              </span>
            </button>
          )}
        </div>

        <div className="px-3 py-1.5 border-b border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
          <span>Giornate ({archives.length})</span>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-100 max-h-[200px] lg:max-h-[calc(100vh-10rem)]">
          {archives.length === 0 ? (
            <div className="p-3.5 text-xs text-slate-500 leading-relaxed">
              Nessuna giornata archiviata. Premi &ldquo;Salva&rdquo; qui sopra o &ldquo;Conserva
              Giornata&rdquo; nella vista partite.
            </div>
          ) : (
            archives.map((item) => {
              const isSelected = activeArchive?.dateKey === item.dateKey;
              const allDone =
                item.totalMatches > 0 && item.finishedCount === item.totalMatches;
              return (
                <button
                  key={item.dateKey}
                  type="button"
                  onClick={() => onSelectDateKey(item.dateKey)}
                  className={`w-full text-left px-3 py-2 transition-colors cursor-pointer ${
                    isSelected ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono tabular-nums text-xs font-bold text-slate-900">
                      {item.dateKey}
                    </span>
                    <span
                      className={`font-mono tabular-nums text-[10px] font-semibold ${
                        allDone ? 'text-emerald-700' : 'text-amber-700'
                      }`}
                    >
                      {item.finishedCount}/{item.totalMatches} FT
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500 capitalize truncate">
                    {item.dateLabel}
                  </div>
                </button>
              );
            })
          )}
        </div>
      </aside>

      {/* Main Content: Selected Day Historical Analytics & Compact Table */}
      <main className="flex-1 min-w-0 px-3 sm:px-4 py-2.5 space-y-2">
        {!activeArchive ? (
          <div className="bg-white border border-slate-200 rounded-md p-8 text-center space-y-2.5">
            <h2 className="font-display text-base font-bold text-slate-900">
              Archivio Storico pronto
            </h2>
            <p className="text-xs text-slate-600 max-w-md mx-auto">
              Salva la giornata corrente ({currentDayLabel || currentDayKey}) per conservare
              risultati finali, PPG Overall + U5 Casa/Away e quote Asian.
            </p>
            {currentDayMatchesCount > 0 && (
              <button
                type="button"
                disabled={isArchivingCurrentDay}
                onClick={() => void onArchiveCurrentDay()}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded cursor-pointer"
              >
                <Archive className="w-3.5 h-3.5" />
                <span>
                  {isArchivingCurrentDay
                    ? archiveProgressText || 'Archiviazione...'
                    : `Conserva Giornata (${currentDayMatchesCount})`}
                </span>
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Compact Header + Actions + Inline KPI Strip */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-baseline gap-2 min-w-0">
                <h1 className="font-display text-base font-bold text-slate-900 capitalize">
                  {activeArchive.dateLabel}
                </h1>
                <span className="font-mono tabular-nums text-xs text-slate-500">
                  ({activeArchive.dateKey})
                </span>
                <span className="text-slate-300">·</span>
                <span className="text-xs text-slate-500">
                  {postMatchStats.pendingTotal === 0 && archivedMatches.length > 0
                    ? 'Tutti i finali bloccati'
                    : `${postMatchStats.pendingTotal} da consolidare`}
                </span>
                {archiveProgressText && (
                  <>
                    <span className="text-slate-300">·</span>
                    <span className="text-xs text-blue-700 font-medium">
                      {archiveProgressText}
                    </span>
                  </>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  disabled={isSyncingResults || postMatchStats.pendingTotal === 0}
                  onClick={() => void onSyncDayResults(activeArchive, archivedMatches)}
                  className="inline-flex items-center gap-1.5 px-2.5 h-7 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 rounded transition-colors cursor-pointer"
                >
                  <RefreshCw
                    className={`w-3 h-3 ${isSyncingResults ? 'animate-spin' : ''}`}
                  />
                  <span>
                    {isSyncingResults
                      ? 'Sync...'
                      : postMatchStats.pendingTotal > 0
                        ? `Sincronizza Finali (${postMatchStats.pendingTotal})`
                        : 'Consolidati'}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={archivedMatches.length === 0}
                  onClick={() =>
                    exportArchivedRecordsToCSV(activeArchive.dateKey, archivedMatches)
                  }
                  className="inline-flex items-center gap-1 px-2.5 h-7 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-50 rounded transition-colors cursor-pointer"
                >
                  <Download className="w-3 h-3" />
                  <span>CSV</span>
                </button>

                <button
                  type="button"
                  disabled={archivedMatches.length === 0}
                  onClick={() =>
                    exportArchivedRecordsToJSON(
                      activeArchive.dateKey,
                      activeArchive.dateLabel,
                      activeArchive.notes,
                      archivedMatches
                    )
                  }
                  className="inline-flex items-center gap-1 px-2.5 h-7 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-50 rounded transition-colors cursor-pointer"
                >
                  <FileJson className="w-3 h-3" />
                  <span>JSON</span>
                </button>

                {confirmDeleteKey === activeArchive.dateKey ? (
                  <div className="inline-flex items-center gap-1 bg-rose-50 border border-rose-200 rounded px-2 h-7">
                    <button
                      type="button"
                      disabled={isDeleting}
                      onClick={() => void handleConfirmDelete()}
                      className="px-1.5 py-0.5 text-[11px] font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded cursor-pointer"
                    >
                      {isDeleting ? '...' : 'Conferma'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteKey(null)}
                      className="px-1 text-[11px] text-slate-600 hover:text-slate-900 cursor-pointer"
                    >
                      No
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteKey(activeArchive.dateKey)}
                    className="inline-flex items-center gap-1 px-2 h-7 text-xs font-medium text-rose-700 bg-white border border-slate-200 hover:bg-rose-50 rounded transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>

            {/* Compact Single-Row Post-Match KPI Bar */}
            <div className="bg-white border border-slate-200 rounded-md px-3 py-1.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono tabular-nums">
                <span>
                  <span className="font-sans text-slate-500">FT: </span>
                  <strong className="text-slate-900">
                    {postMatchStats.finishedTotal}/{archivedMatches.length}
                  </strong>{' '}
                  <span className="text-slate-400">
                    (1:{postMatchStats.count1} · X:{postMatchStats.countX} · 2:{postMatchStats.count2}
                    {postMatchStats.over25Pct !== null ? ` · O2.5:${postMatchStats.over25Pct}%` : ''})
                  </span>
                </span>
                <span className="text-slate-300">·</span>
                <span>
                  <span className="font-sans text-slate-500">Fav PPG (|Δ|≥0.8): </span>
                  <strong className="text-blue-700">
                    {postMatchStats.ppgFavWinPct !== null
                      ? `${postMatchStats.ppgFavWinPct}% V (${postMatchStats.ppgFavUnbeatenPct}% 1X/X2)`
                      : '—'}
                  </strong>
                </span>
                <span className="text-slate-300">·</span>
                <span>
                  <span className="font-sans text-slate-500">Shift AH: </span>
                  <strong className="text-emerald-700">
                    {postMatchStats.ahShiftWinPct !== null
                      ? `${postMatchStats.ahShiftWinPct}% V`
                      : '—'}
                  </strong>
                </span>
                <span className="text-slate-300">·</span>
                <span>
                  <span className="font-sans text-slate-500">Quota Media V: </span>
                  <strong className="text-slate-900">
                    {postMatchStats.avgWinningOdd ?? '—'}
                  </strong>
                </span>
              </div>
            </div>

            {/* Compact Toolbar: Search + Collapsible "Filtri" Window + Day Note */}
            <div className="bg-white border border-slate-200 rounded-md px-2.5 py-1.5 flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[180px]">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cerca squadra o lega nell'archivio..."
                  className="w-full h-8 pl-8 pr-7 text-xs text-slate-900 bg-slate-50 border border-slate-200 rounded focus:bg-white focus:border-blue-600 focus:outline-none"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {/* Collapsible Popover Window Named "Filtri" */}
              <div ref={popoverRef} className="relative shrink-0">
                <button
                  type="button"
                  aria-expanded={filtersOpen}
                  onClick={() => setFiltersOpen((p) => !p)}
                  className={`inline-flex items-center gap-1.5 px-3 h-8 text-xs font-semibold rounded border transition-colors whitespace-nowrap cursor-pointer ${
                    filtersOpen || activeFiltersCount > 0
                      ? 'bg-blue-50 border-blue-300 text-blue-800'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span>
                    {activeFiltersCount > 0 ? `Filtri (${activeFiltersCount})` : 'Filtri'}
                  </span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 transition-transform duration-150 ${
                      filtersOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {filtersOpen && (
                  <div
                    role="dialog"
                    aria-label="Filtri"
                    className="absolute right-0 sm:left-0 sm:right-auto z-40 mt-1.5 w-[min(92vw,420px)] bg-white border border-slate-200 rounded-lg shadow-lg p-3.5 space-y-3"
                  >
                    <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                      <span className="font-display text-xs font-bold text-slate-900">
                        Filtri
                      </span>
                      <div className="flex items-center gap-2">
                        {activeFiltersCount > 0 && (
                          <button
                            type="button"
                            onClick={handleResetFilters}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 hover:text-blue-800 cursor-pointer"
                          >
                            <RotateCcw className="w-3 h-3" />
                            <span>Azzera</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setFiltersOpen(false)}
                          className="p-1 text-slate-400 hover:text-slate-800 rounded cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="space-y-1">
                      <div className="text-[11px] font-medium text-slate-500">
                        Stato e Spread AH
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-0.5 p-0.5 bg-slate-100 rounded">
                        {(
                          [
                            { id: 'all', label: 'Tutte' },
                            { id: 'finished', label: 'Concluse' },
                            { id: 'pending', label: 'Da cons.' },
                            { id: 'ahShift', label: 'Shift AH' },
                          ] as Array<{ id: ArchiveStatusFilter; label: string }>
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setStatusFilter(opt.id)}
                            className={`py-1 text-[11px] rounded-xs cursor-pointer ${
                              statusFilter === opt.id
                                ? 'bg-white text-slate-900 font-semibold shadow-2xs'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-1">
                      <div className="text-[11px] font-medium text-slate-500">
                        Esito Finale 1X2
                      </div>
                      <div className="grid grid-cols-4 gap-0.5 p-0.5 bg-slate-100 rounded">
                        {(
                          [
                            { id: 'all', label: 'Tutti' },
                            { id: '1', label: 'Esito 1' },
                            { id: 'X', label: 'Esito X' },
                            { id: '2', label: 'Esito 2' },
                          ] as Array<{ id: OutcomeFilter; label: string }>
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setOutcomeFilter(opt.id)}
                            className={`py-1 text-[11px] rounded-xs cursor-pointer ${
                              outcomeFilter === opt.id
                                ? 'bg-white text-slate-900 font-semibold shadow-2xs'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-1">
                      <div className="text-[11px] font-medium text-slate-500">
                        Base calcolo KPI Favorita PPG
                      </div>
                      <div className="grid grid-cols-2 gap-0.5 p-0.5 bg-slate-100 rounded">
                        <button
                          type="button"
                          onClick={() => setPPGMode('overall')}
                          className={`py-1 text-[11px] rounded-xs cursor-pointer ${
                            ppgMode === 'overall'
                              ? 'bg-white text-slate-900 font-semibold shadow-2xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          Overall
                        </button>
                        <button
                          type="button"
                          onClick={() => setPPGMode('split')}
                          className={`py-1 text-[11px] rounded-xs cursor-pointer ${
                            ppgMode === 'split'
                              ? 'bg-white text-slate-900 font-semibold shadow-2xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          U5 Casa / U5 Away
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Inline Compact Day Note */}
              <div className="flex items-center gap-1.5 flex-1 min-w-[200px]">
                <input
                  id="archive-day-notes"
                  type="text"
                  maxLength={1000}
                  value={notesDraft}
                  onChange={(e) => setNotesDraft(e.target.value)}
                  placeholder="Nota di fine giornata..."
                  aria-label="Nota di fine giornata"
                  className="flex-1 h-8 px-2.5 text-xs text-slate-900 bg-slate-50 border border-slate-200 rounded focus:bg-white focus:border-blue-600 focus:outline-none"
                />
                <button
                  type="button"
                  disabled={isSavingNotes || notesDraft === activeArchive.notes}
                  onClick={() => void handleSaveNotesClick()}
                  className="inline-flex items-center gap-1 px-2.5 h-8 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 disabled:opacity-45 rounded transition-colors cursor-pointer shrink-0"
                >
                  {notesSavedToast ? (
                    <Check className="w-3.5 h-3.5 text-emerald-700" />
                  ) : (
                    <span>{isSavingNotes ? '...' : 'Salva Nota'}</span>
                  )}
                </button>
              </div>

              <span className="font-mono tabular-nums text-[11px] text-slate-500 shrink-0">
                {filteredMatches.length}/{archivedMatches.length}
              </span>
            </div>

            {/* Historical Archived Matches Compact Table (All PPGs Visible, Zero V/N/P Form) */}
            <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
              {isLoadingMatches ? (
                <div className="p-6 text-center text-xs text-slate-500">
                  Caricamento partite archiviate...
                </div>
              ) : filteredMatches.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500">
                  Nessuna partita corrisponde ai filtri selezionati.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse min-w-[980px]">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                        <th className="py-1.5 pl-3 pr-1.5 w-28">Ora / Lega</th>
                        <th className="py-1.5 px-2">Partita</th>
                        <th className="py-1.5 px-1.5 text-center w-20">Finale</th>
                        <th className="py-1.5 px-1.5 text-right border-l border-slate-200/80">
                          PPG C
                        </th>
                        <th className="py-1.5 px-1.5 text-right">PPG O</th>
                        <th className="py-1.5 px-1.5 text-right">Δ Gen</th>
                        <th className="py-1.5 px-1.5 text-right border-l border-slate-200/80 bg-slate-100/50">
                          U5 Casa
                        </th>
                        <th className="py-1.5 px-1.5 text-right bg-slate-100/50">U5 Away</th>
                        <th className="py-1.5 px-1.5 text-right bg-slate-100/50">Δ C/A</th>
                        <th className="py-1.5 px-2 text-center border-l border-slate-200/80">
                          1 · X · 2
                        </th>
                        <th className="py-1.5 px-1.5 text-center">O/U 2.5</th>
                        <th className="py-1.5 pl-2 pr-3 text-right border-l border-slate-200/80">
                          AH Ap → Ch
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {filteredMatches.map((m) => {
                        const ovValid = m.homeOverallPPG >= 0 && m.awayOverallPPG >= 0;
                        const ovDiff = ovValid
                          ? Number((m.homeOverallPPG - m.awayOverallPPG).toFixed(2))
                          : null;

                        const spValid = m.homeSplitPPG >= 0 && m.awaySplitPPG >= 0;
                        const spDiff = spValid
                          ? Number((m.homeSplitPPG - m.awaySplitPPG).toFixed(2))
                          : null;

                        const isFinished =
                          m.status === 'finished' && m.homeScore >= 0 && m.awayScore >= 0;
                        const totalGoals = isFinished ? m.homeScore + m.awayScore : null;

                        const renderOutcomeLabel = (res: FinalResultCode) => {
                          if (res === '-') return null;
                          const color =
                            res === '1'
                              ? 'text-blue-700 font-bold'
                              : res === '2'
                                ? 'text-indigo-700 font-bold'
                                : 'text-amber-700 font-bold';
                          return (
                            <span className={`font-mono tabular-nums text-[10px] ${color}`}>
                              ({res})
                            </span>
                          );
                        };

                        return (
                          <tr
                            key={m.matchId}
                            className="hover:bg-slate-50/80 transition-colors"
                          >
                            {/* Kickoff & League */}
                            <td className="py-1.5 pl-3 pr-1.5 align-middle whitespace-nowrap">
                              <div className="font-mono tabular-nums text-[11px] font-semibold text-slate-900 leading-tight">
                                {m.kickoffTime}
                              </div>
                              <div
                                className="text-[10px] text-slate-400 max-w-[130px] truncate leading-tight"
                                title={`${m.country} · ${m.leagueName}`}
                              >
                                {m.country} · {m.leagueName}
                              </div>
                            </td>

                            {/* Teams (with pure numeric rank if stored, zero V/N/P form) */}
                            <td className="py-1.5 px-2 align-middle min-w-[165px]">
                              <div className="flex items-baseline gap-1 leading-snug">
                                <span
                                  className={`truncate ${
                                    m.finalResult === '1'
                                      ? 'font-bold text-slate-950'
                                      : 'font-medium text-slate-800'
                                  }`}
                                >
                                  {m.homeTeam}
                                </span>
                                {typeof m.homeRank === 'number' && m.homeRank > 0 && (
                                  <span className="font-mono tabular-nums text-[10px] text-slate-400 shrink-0">
                                    {m.homeRank}
                                  </span>
                                )}
                              </div>
                              <div className="flex items-baseline gap-1 leading-snug">
                                <span
                                  className={`truncate ${
                                    m.finalResult === '2'
                                      ? 'font-bold text-slate-950'
                                      : 'font-medium text-slate-700'
                                  }`}
                                >
                                  {m.awayTeam}
                                </span>
                                {typeof m.awayRank === 'number' && m.awayRank > 0 && (
                                  <span className="font-mono tabular-nums text-[10px] text-slate-400 shrink-0">
                                    {m.awayRank}
                                  </span>
                                )}
                              </div>
                            </td>

                            {/* Final Score & Locked Outcome */}
                            <td className="py-1.5 px-1.5 align-middle text-center whitespace-nowrap">
                              {isFinished ? (
                                <div className="inline-flex items-center gap-1 font-mono tabular-nums text-xs font-bold text-slate-900">
                                  <span>
                                    {m.homeScore}-{m.awayScore}
                                  </span>
                                  {renderOutcomeLabel(m.finalResult)}
                                  <Lock
                                    className="w-2.5 h-2.5 text-slate-400"
                                    aria-label="Risultato finale bloccato"
                                  />
                                </div>
                              ) : (
                                <span className="font-mono tabular-nums text-[11px] text-slate-400">
                                  {m.status === 'live'
                                    ? `${m.homeScore >= 0 ? m.homeScore : 0}-${m.awayScore >= 0 ? m.awayScore : 0}`
                                    : m.status === 'postponed'
                                      ? 'Rinv.'
                                      : '—'}
                                </span>
                              )}
                            </td>

                            {/* Overall PPG: C, O, Delta */}
                            <td className="py-1.5 px-1.5 align-middle text-right font-mono tabular-nums border-l border-slate-100">
                              {m.homeOverallPPG >= 0 ? formatPPG(m.homeOverallPPG) : '—'}
                            </td>
                            <td className="py-1.5 px-1.5 align-middle text-right font-mono tabular-nums">
                              {m.awayOverallPPG >= 0 ? formatPPG(m.awayOverallPPG) : '—'}
                            </td>
                            <td
                              className={`py-1.5 px-1.5 align-middle text-right font-mono tabular-nums ${
                                ovDiff !== null && ovDiff >= 0.8
                                  ? 'text-emerald-700 font-bold'
                                  : ovDiff !== null && ovDiff <= -0.8
                                    ? 'text-blue-700 font-bold'
                                    : 'text-slate-500'
                              }`}
                            >
                              {formatSignedDiff(ovDiff)}
                            </td>

                            {/* Split U5 Casa & U5 Away + Delta */}
                            <td className="py-1.5 px-1.5 align-middle text-right font-mono tabular-nums border-l border-slate-100 bg-slate-50/45">
                              {m.homeSplitPPG >= 0 ? formatPPG(m.homeSplitPPG) : '—'}
                            </td>
                            <td className="py-1.5 px-1.5 align-middle text-right font-mono tabular-nums bg-slate-50/45">
                              {m.awaySplitPPG >= 0 ? formatPPG(m.awaySplitPPG) : '—'}
                            </td>
                            <td
                              className={`py-1.5 px-1.5 align-middle text-right font-mono tabular-nums bg-slate-50/45 ${
                                spDiff !== null && spDiff >= 0.8
                                  ? 'text-emerald-700 font-bold'
                                  : spDiff !== null && spDiff <= -0.8
                                    ? 'text-blue-700 font-bold'
                                    : 'text-slate-500'
                              }`}
                            >
                              {formatSignedDiff(spDiff)}
                            </td>

                            {/* 1X2 Odds */}
                            <td className="py-1.5 px-2 align-middle text-center whitespace-nowrap font-mono tabular-nums border-l border-slate-100">
                              <div className="inline-grid grid-cols-3 gap-1 text-[11px]">
                                <span
                                  className={`px-1 py-0.5 rounded ${
                                    isFinished && m.finalResult === '1'
                                      ? 'bg-emerald-50 text-emerald-800 font-bold ring-1 ring-emerald-300'
                                      : 'text-slate-700'
                                  }`}
                                >
                                  {m.odd1 > 1 ? formatOdd(m.odd1) : '—'}
                                </span>
                                <span
                                  className={`px-1 py-0.5 rounded ${
                                    isFinished && m.finalResult === 'X'
                                      ? 'bg-emerald-50 text-emerald-800 font-bold ring-1 ring-emerald-300'
                                      : 'text-slate-700'
                                  }`}
                                >
                                  {m.oddX > 1 ? formatOdd(m.oddX) : '—'}
                                </span>
                                <span
                                  className={`px-1 py-0.5 rounded ${
                                    isFinished && m.finalResult === '2'
                                      ? 'bg-emerald-50 text-emerald-800 font-bold ring-1 ring-emerald-300'
                                      : 'text-slate-700'
                                  }`}
                                >
                                  {m.odd2 > 1 ? formatOdd(m.odd2) : '—'}
                                </span>
                              </div>
                            </td>

                            {/* Over / Under 2.5 */}
                            <td className="py-1.5 px-1.5 align-middle text-center whitespace-nowrap font-mono tabular-nums text-[11px]">
                              <span
                                className={
                                  totalGoals !== null && totalGoals >= 3
                                    ? 'text-emerald-700 font-bold'
                                    : 'text-slate-600'
                                }
                              >
                                {m.over25 > 1 ? formatOdd(m.over25) : '—'}
                              </span>
                              <span className="text-slate-300 mx-0.5">/</span>
                              <span
                                className={
                                  totalGoals !== null && totalGoals <= 2
                                    ? 'text-emerald-700 font-bold'
                                    : 'text-slate-600'
                                }
                              >
                                {m.under25 > 1 ? formatOdd(m.under25) : '—'}
                              </span>
                            </td>

                            {/* Asian Handicap Open -> Close */}
                            <td className="py-1.5 pl-2 pr-3 align-middle text-right whitespace-nowrap font-mono tabular-nums border-l border-slate-100">
                              {m.hasAsian ? (
                                <div className="leading-tight">
                                  <div
                                    className={`text-[11px] ${
                                      m.ahLineShifted
                                        ? m.ahLineDelta < 0
                                          ? 'text-emerald-700 font-bold'
                                          : 'text-blue-700 font-bold'
                                        : 'text-slate-800 font-semibold'
                                    }`}
                                  >
                                    {formatAsianLine(m.ahOpenLine)}→
                                    {formatAsianLine(m.ahCloseLine)}
                                  </div>
                                  <div className="text-[10px] text-slate-400">
                                    {formatOdd(m.ahCloseHome)}·{formatOdd(m.ahCloseAway)}
                                  </div>
                                </div>
                              ) : (
                                <span className="text-slate-300">—</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </>
        )}
      </main>
    </div>
  );
}
