import { useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Archive,
  Check,
  ChevronDown,
  Eye,
  EyeOff,
  FileJson,
  Lock,
  LogOut,
  MessageSquarePlus,
  RefreshCw,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import { isFirebaseUserVerified } from '../lib/firebase';
import { PinAccountSettings, PinLoginForm } from './PinAuthSection';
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
} from '../utils/analytics';
import {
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
  onSaveMatchNote: (
    dateKey: string,
    matchId: string,
    userNote: string
  ) => Promise<void>;
  onDeleteArchive: (dateKey: string) => Promise<void>;
  hideResults?: boolean;
  onToggleHideResults?: () => void;
  selectedLeagueKeys?: Set<string>;
  archivesError?: string | null;
  onOpenDateInFeed?: (dateKey: string) => void;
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
  onSaveMatchNote,
  onDeleteArchive,
  hideResults = false,
  onToggleHideResults,
  selectedLeagueKeys,
  archivesError = null,
  onOpenDateInFeed,
}: ArchiveViewProps) {
  const [archivedMatches, setArchivedMatches] = useState<ArchivedMatchRecord[]>([]);
  const [isLoadingMatches, setIsLoadingMatches] = useState<boolean>(false);
  const [matchesError, setMatchesError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState<number>(0);

  const [searchQuery, setSearchQuery] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<ArchiveStatusFilter>('all');
  const [outcomeFilter, setOutcomeFilter] = useState<OutcomeFilter>('all');
  const [onlySavedLeagues, setOnlySavedLeagues] = useState<boolean>(false);
  const [ppgMode, setPPGMode] = useState<PPGMode>('overall');
  const [filtersOpen, setFiltersOpen] = useState<boolean>(false);
  const popoverRef = useRef<HTMLDivElement>(null);

  const [notesDraft, setNotesDraft] = useState<string>('');
  const [isSavingNotes, setIsSavingNotes] = useState<boolean>(false);
  const [notesSavedToast, setNotesSavedToast] = useState<boolean>(false);
  const [editingNoteMatchId, setEditingNoteMatchId] = useState<string | null>(null);
  const [matchNoteDraft, setMatchNoteDraft] = useState<string>('');
  const [isSavingMatchNote, setIsSavingMatchNote] = useState<boolean>(false);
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
    setEditingNoteMatchId(null);
    setMatchNoteDraft('');
  }, [activeArchive?.dateKey, activeArchive?.notes]);

  useEffect(() => {
    setMatchesError(null);
    if (!user || !isFirebaseUserVerified(user) || !activeArchive) {
      setArchivedMatches([]);
      setIsLoadingMatches(false);
      return;
    }
    setIsLoadingMatches(true);
    const unsub = subscribeArchiveMatches(
      user.uid,
      activeArchive.dateKey,
      (items) => {
        setArchivedMatches(items);
        setMatchesError(null);
        setIsLoadingMatches(false);
      },
      (err) => {
        const msg = err.message || '';
        if (msg.includes('permission-denied') || msg.includes('Missing or insufficient permissions')) {
          setMatchesError(
            'Permessi Cloud non sufficienti per leggere questa giornata. Verifica che l’account sia autenticato e riprova.'
          );
        } else {
          setMatchesError(
            'Impossibile caricare le partite archiviate dal Cloud in questo momento.'
          );
        }
        setIsLoadingMatches(false);
      }
    );
    return () => unsub();
  }, [user, activeArchive?.dateKey, reloadNonce]);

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
      if (
        onlySavedLeagues &&
        selectedLeagueKeys &&
        selectedLeagueKeys.size > 0 &&
        !selectedLeagueKeys.has(m.leagueKey)
      ) {
        return false;
      }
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
  }, [
    archivedMatches,
    onlySavedLeagues,
    selectedLeagueKeys,
    searchQuery,
    statusFilter,
    outcomeFilter,
  ]);

  const activeFiltersCount =
    (statusFilter !== 'all' ? 1 : 0) +
    (outcomeFilter !== 'all' ? 1 : 0) +
    (onlySavedLeagues ? 1 : 0);

  const handleResetFilters = () => {
    setSearchQuery('');
    setStatusFilter('all');
    setOutcomeFilter('all');
    setOnlySavedLeagues(false);
  };

  const previewRecords = useMemo(() => {
    if (activeArchive || currentDayMatches.length === 0) return [];
    const previewOwner = user?.uid ?? 'preview';
    const previewDate = currentDayKey || 'oggi';
    return currentDayMatches.slice(0, 150).map((m) =>
      matchItemToArchivedRecord(previewOwner, previewDate, m)
    );
  }, [activeArchive, currentDayMatches, user?.uid, currentDayKey]);

  const userVerified = isFirebaseUserVerified(user);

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

  const handleSaveMatchNoteClick = async (matchId: string) => {
    if (!activeArchive) return;
    setIsSavingMatchNote(true);
    try {
      await onSaveMatchNote(activeArchive.dateKey, matchId, matchNoteDraft);
      setEditingNoteMatchId(null);
      setMatchNoteDraft('');
    } finally {
      setIsSavingMatchNote(false);
    }
  };

  if (!authReady) {
    return (
      <main className="flex-1 max-w-[1640px] w-full mx-auto px-4 py-8">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md p-6 text-center text-xs text-slate-500 dark:text-slate-400">
          Inizializzazione Archivio Cloud...
        </div>
      </main>
    );
  }

  if (!user) {
    return (
      <main className="flex-1 max-w-[960px] w-full mx-auto px-4 py-8">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 space-y-4 transition-colors">
          <div className="space-y-1">
            <h1 className="font-display text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              Archivio Storico & Sincronizzazione Cloud
            </h1>
            <p className="text-xs text-slate-600 dark:text-slate-400 max-w-2xl">
              Accedi una sola volta per salvare automaticamente leghe selezionate, preferiti,
              filtri e tema su tutti i dispositivi, e conservare le giornate complete con
              risultati finali, PPG Overall/Split, note e quote 1X2/Asian pre-match.
            </p>
          </div>

          <div className="max-w-sm pt-1">
            <PinLoginForm onSignInGoogle={onSignIn} />
          </div>
        </div>
      </main>
    );
  }

  return (
    <div className="flex-1 flex flex-col lg:flex-row max-w-[1640px] w-full mx-auto">
      {/* Compact Left Sidebar: Saved Historical Dates */}
      <aside className="w-full lg:w-60 shrink-0 bg-white dark:bg-slate-900 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800 flex flex-col transition-colors">
        <div className="p-2.5 border-b border-slate-200 dark:border-slate-800 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                Archivio Cloud
              </div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                {user.email}
              </div>
            </div>
            <button
              type="button"
              onClick={() => void onSignOut()}
              title="Disconnetti account"
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer shrink-0"
            >
              <LogOut className="w-3 h-3" />
              <span>Esci</span>
            </button>
          </div>

          <PinAccountSettings user={user} compact />

          {currentDayKey && currentDayMatchesCount > 0 && (
            <button
              type="button"
              disabled={isArchivingCurrentDay || !isFirebaseUserVerified(user)}
              onClick={() => void onArchiveCurrentDay()}
              className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 dark:bg-blue-600 dark:hover:bg-blue-500 disabled:opacity-60 rounded transition-colors cursor-pointer"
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

        <div className="px-3 py-1.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
          <span>Giornate ({archives.length})</span>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80 max-h-[200px] lg:max-h-[calc(100vh-10rem)]">
          {archives.length === 0 ? (
            <div className="p-3.5 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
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
                    isSelected
                      ? 'bg-blue-50/70 dark:bg-blue-950/45'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono tabular-nums text-xs font-bold text-slate-900 dark:text-slate-100">
                      {item.dateKey}
                    </span>
                    <span
                      className={`font-mono tabular-nums text-[10px] font-semibold ${
                        allDone
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      {item.finishedCount}/{item.totalMatches} FT
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 capitalize truncate">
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
        {archivesError && (
          <div className="bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 rounded-md px-3 py-2 text-xs text-rose-800 dark:text-rose-200 flex items-center justify-between gap-3">
            <span>{archivesError}</span>
          </div>
        )}

        {!userVerified && (
          <div className="bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 rounded-md px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-200 space-y-1">
            <div className="font-semibold">
              Verifica email richiesta per accedere all&apos;Archivio Cloud
            </div>
            <p className="text-[11px] text-amber-800/90 dark:text-amber-300/90">
              Conferma il link ricevuto via email (oppure accedi con Google) e clicca &ldquo;Ho già verificato&rdquo; nel pannello a sinistra per salvare e visualizzare le giornate archiviate.
            </p>
          </div>
        )}

        {!activeArchive ? (
          <div className="space-y-2.5">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md p-6 text-center space-y-3 transition-colors">
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                Archivio Storico pronto
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-400 max-w-md mx-auto">
                Salva la giornata corrente ({currentDayLabel || currentDayKey}) per conservare
                risultati finali, PPG Overall + U5 Casa/Away e quote Asian.
              </p>
              {currentDayMatchesCount > 0 && (
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    disabled={isArchivingCurrentDay || !userVerified}
                    onClick={() => void onArchiveCurrentDay()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-500 disabled:opacity-50 rounded cursor-pointer"
                  >
                    <Archive className="w-3.5 h-3.5" />
                    <span>
                      {isArchivingCurrentDay
                        ? archiveProgressText || 'Archiviazione...'
                        : `Conserva Giornata (${currentDayMatchesCount})`}
                    </span>
                  </button>
                </div>
              )}
            </div>

            {previewRecords.length > 0 && (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md overflow-hidden transition-colors">
                <div className="px-3 py-2 bg-amber-50/75 dark:bg-amber-950/35 border-b border-amber-200/80 dark:border-amber-800/70 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-amber-900 dark:text-amber-200 font-medium">
                    Anteprima giornata {currentDayKey} ({currentDayMatches.length} partite
                    {currentDayMatches.length > 150 ? ', prime 150 mostrate' : ''}) — non ancora salvata in Archivio Cloud
                  </span>
                  {onOpenDateInFeed && currentDayKey && (
                    <button
                      type="button"
                      onClick={() => onOpenDateInFeed(currentDayKey)}
                      className="text-[11px] font-semibold text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
                    >
                      Torna a Partite
                    </button>
                  )}
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse min-w-[760px]">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                        <th className="py-1.5 pl-3 pr-1.5 w-28">Ora / Lega</th>
                        <th className="py-1.5 px-2">Partita</th>
                        <th className="py-1.5 px-1.5 text-center w-20">Esito</th>
                        <th className="py-1.5 px-1.5 text-right border-l border-slate-200/80 dark:border-slate-800">
                          PPG C
                        </th>
                        <th className="py-1.5 px-1.5 text-right">PPG O</th>
                        <th className="py-1.5 px-2 text-center border-l border-slate-200/80 dark:border-slate-800">
                          1 · X · 2
                        </th>
                        <th className="py-1.5 pl-2 pr-3 text-right border-l border-slate-200/80 dark:border-slate-800">
                          AH Ap → Ch
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                      {previewRecords.map((m) => (
                        <tr
                          key={m.matchId}
                          className="hover:bg-slate-50/80 dark:hover:bg-slate-800/60 transition-colors"
                        >
                          <td className="py-1.5 pl-3 pr-1.5 align-middle whitespace-nowrap">
                            <div className="font-mono tabular-nums text-[11px] font-semibold text-slate-900 dark:text-slate-100 leading-tight">
                              {m.kickoffTime}
                            </div>
                            <div
                              className="text-[10px] text-slate-400 dark:text-slate-500 max-w-[130px] truncate leading-tight"
                              title={`${m.country} · ${m.leagueName}`}
                            >
                              {m.country} · {m.leagueName}
                            </div>
                          </td>
                          <td className="py-1.5 px-2 align-middle min-w-[180px]">
                            <div className="font-medium text-slate-800 dark:text-slate-200 truncate leading-snug">
                              {m.homeTeam}
                            </div>
                            <div className="font-medium text-slate-700 dark:text-slate-300 truncate leading-snug">
                              {m.awayTeam}
                            </div>
                          </td>
                          <td className="py-1.5 px-1.5 align-middle text-center font-mono tabular-nums text-xs">
                            {hideResults ? (
                              <span className="text-slate-400 dark:text-slate-500">••</span>
                            ) : m.status === 'finished' && m.homeScore >= 0 ? (
                              <span className="font-bold text-slate-900 dark:text-slate-100">
                                {m.homeScore}-{m.awayScore}
                              </span>
                            ) : (
                              <span className="text-slate-400 dark:text-slate-500">—</span>
                            )}
                          </td>
                          <td className="py-1.5 px-1.5 align-middle text-right font-mono tabular-nums text-slate-800 dark:text-slate-200 border-l border-slate-100 dark:border-slate-800/80">
                            {m.homeOverallPPG >= 0 ? formatPPG(m.homeOverallPPG) : '—'}
                          </td>
                          <td className="py-1.5 px-1.5 align-middle text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                            {m.awayOverallPPG >= 0 ? formatPPG(m.awayOverallPPG) : '—'}
                          </td>
                          <td className="py-1.5 px-2 align-middle text-center whitespace-nowrap font-mono tabular-nums border-l border-slate-100 dark:border-slate-800/80 text-[11px] text-slate-700 dark:text-slate-300">
                            {m.odd1 > 1 ? formatOdd(m.odd1) : '—'} ·{' '}
                            {m.oddX > 1 ? formatOdd(m.oddX) : '—'} ·{' '}
                            {m.odd2 > 1 ? formatOdd(m.odd2) : '—'}
                          </td>
                          <td className="py-1.5 pl-2 pr-3 align-middle text-right whitespace-nowrap font-mono tabular-nums border-l border-slate-100 dark:border-slate-800/80 text-[11px]">
                            {m.hasAsian
                              ? `${formatAsianLine(m.ahOpenLine)}→${formatAsianLine(m.ahCloseLine)}`
                              : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        ) : (
          <>
            {/* Compact Header + Actions */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-baseline gap-2 min-w-0">
                <h1 className="font-display text-base font-bold text-slate-900 dark:text-slate-100 capitalize">
                  {activeArchive.dateLabel}
                </h1>
                <span className="font-mono tabular-nums text-xs text-slate-500 dark:text-slate-400">
                  ({activeArchive.dateKey})
                </span>
                <span className="text-slate-300 dark:text-slate-700">·</span>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  {postMatchStats.pendingTotal === 0 && archivedMatches.length > 0
                    ? 'Tutti i finali bloccati'
                    : `${postMatchStats.pendingTotal} da consolidare`}
                </span>
                {archiveProgressText && (
                  <>
                    <span className="text-slate-300 dark:text-slate-700">·</span>
                    <span className="text-xs text-blue-700 dark:text-blue-400 font-medium">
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
                  className="inline-flex items-center gap-1.5 px-2.5 h-7 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 dark:bg-blue-600 dark:hover:bg-blue-500 disabled:opacity-50 rounded transition-colors cursor-pointer"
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
                    exportArchivedRecordsToJSON(
                      activeArchive.dateKey,
                      activeArchive.dateLabel,
                      activeArchive.notes,
                      archivedMatches
                    )
                  }
                  className="inline-flex items-center gap-1 px-2.5 h-7 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 rounded transition-colors cursor-pointer"
                >
                  <FileJson className="w-3 h-3" />
                  <span>JSON</span>
                </button>

                {confirmDeleteKey === activeArchive.dateKey ? (
                  <div className="inline-flex items-center gap-1 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 rounded px-2 h-7">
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
                      className="px-1 text-[11px] text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                    >
                      No
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteKey(activeArchive.dateKey)}
                    className="inline-flex items-center gap-1 px-2 h-7 text-xs font-medium text-rose-700 dark:text-rose-400 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-rose-50 dark:hover:bg-rose-950/50 rounded transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                )}

                {onToggleHideResults && (
                  <button
                    type="button"
                    aria-pressed={hideResults}
                    onClick={onToggleHideResults}
                    title={
                      hideResults
                        ? 'Mostra di nuovo risultati ed esiti finali'
                        : 'Modalità Backtest: nascondi risultati ed esiti finali'
                    }
                    className={`inline-flex items-center gap-1.5 px-2.5 h-7 text-xs font-semibold rounded border transition-colors whitespace-nowrap cursor-pointer ${
                      hideResults
                        ? 'bg-amber-600 dark:bg-amber-600 border-amber-600 dark:border-amber-500 text-white hover:bg-amber-700 dark:hover:bg-amber-500'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    {hideResults ? (
                      <EyeOff className="w-3 h-3" />
                    ) : (
                      <Eye className="w-3 h-3" />
                    )}
                    <span>{hideResults ? 'Esiti nascosti' : 'Nascondi esiti'}</span>
                  </button>
                )}
              </div>
            </div>

            {/* Compact Single-Row Post-Match KPI Bar */}
            {hideResults ? (
              <div className="bg-amber-50/70 dark:bg-amber-950/35 border border-amber-200 dark:border-amber-800/70 rounded-md px-3 py-1.5 text-xs text-amber-900 dark:text-amber-200 transition-colors">
                Modalità Backtest attiva: risultati finali, esiti 1X2 e indicatori post-match nascosti.
              </div>
            ) : (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md px-3 py-1.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs transition-colors">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono tabular-nums">
                  <span>
                    <span className="font-sans text-slate-500 dark:text-slate-400">FT: </span>
                    <strong className="text-slate-900 dark:text-slate-100">
                      {postMatchStats.finishedTotal}/{archivedMatches.length}
                    </strong>{' '}
                    <span className="text-slate-400 dark:text-slate-500">
                      (1:{postMatchStats.count1} · X:{postMatchStats.countX} · 2:
                      {postMatchStats.count2}
                      {postMatchStats.over25Pct !== null
                        ? ` · O2.5:${postMatchStats.over25Pct}%`
                        : ''}
                      )
                    </span>
                  </span>
                  <span className="text-slate-300 dark:text-slate-700">·</span>
                  <span>
                    <span className="font-sans text-slate-500 dark:text-slate-400">
                      Fav PPG (|Δ|≥0.8):{' '}
                    </span>
                    <strong className="text-blue-700 dark:text-blue-400">
                      {postMatchStats.ppgFavWinPct !== null
                        ? `${postMatchStats.ppgFavWinPct}% V (${postMatchStats.ppgFavUnbeatenPct}% 1X/X2)`
                        : '—'}
                    </strong>
                  </span>
                  <span className="text-slate-300 dark:text-slate-700">·</span>
                  <span>
                    <span className="font-sans text-slate-500 dark:text-slate-400">
                      Shift AH:{' '}
                    </span>
                    <strong className="text-emerald-700 dark:text-emerald-400">
                      {postMatchStats.ahShiftWinPct !== null
                        ? `${postMatchStats.ahShiftWinPct}% V`
                        : '—'}
                    </strong>
                  </span>
                  <span className="text-slate-300 dark:text-slate-700">·</span>
                  <span>
                    <span className="font-sans text-slate-500 dark:text-slate-400">
                      Quota Media V:{' '}
                    </span>
                    <strong className="text-slate-900 dark:text-slate-100">
                      {postMatchStats.avgWinningOdd ?? '—'}
                    </strong>
                  </span>
                </div>
              </div>
            )}

            {/* Compact Toolbar: Search + Collapsible "Filtri" Window + Day Note */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md px-2.5 py-1.5 flex flex-wrap items-center gap-2 transition-colors">
              <div className="relative flex-1 min-w-[180px]">
                <Search className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cerca squadra o lega nell'archivio..."
                  className="w-full h-8 pl-8 pr-7 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded focus:bg-white dark:focus:bg-slate-900 focus:border-blue-600 dark:focus:border-blue-500 focus:outline-none transition-colors"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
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
                      ? 'bg-blue-50 dark:bg-blue-950/60 border-blue-300 dark:border-blue-700 text-blue-800 dark:text-blue-300'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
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
                  <>
                    {/* Mobile Backdrop */}
                    <div
                      className="fixed inset-0 z-40 bg-slate-900/55 dark:bg-black/70 md:hidden"
                      onClick={() => setFiltersOpen(false)}
                      aria-hidden="true"
                    />

                    <div
                      role="dialog"
                      aria-modal="true"
                      aria-label="Filtri"
                      className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-50 w-[calc(100vw-2rem)] max-w-[420px] max-h-[85dvh] overflow-y-auto md:absolute md:top-full md:left-1/2 md:-translate-x-1/2 md:translate-y-0 md:mt-1.5 md:w-[420px] md:max-h-none bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl md:rounded-lg shadow-2xl md:shadow-xl p-4 md:p-3.5 space-y-3"
                    >
                      <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800">
                        <span className="font-display text-xs font-bold text-slate-900 dark:text-slate-100">
                          Filtri
                        </span>
                        <div className="flex items-center gap-2">
                          {activeFiltersCount > 0 && (
                            <button
                              type="button"
                              onClick={handleResetFilters}
                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:text-blue-800 dark:hover:text-blue-300 cursor-pointer"
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>Azzera</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setFiltersOpen(false)}
                            aria-label="Chiudi finestra filtri"
                            className="p-1 text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 rounded cursor-pointer"
                          >
                            <X className="w-4 h-4 md:w-3.5 md:h-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="space-y-1">
                        <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                          Stato e Spread AH
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-0.5 p-0.5 bg-slate-100 dark:bg-slate-800 rounded">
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
                              className={`py-1.5 md:py-1 text-[11px] rounded-xs cursor-pointer ${
                                statusFilter === opt.id
                                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-semibold shadow-2xs'
                                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="space-y-1">
                        <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                          Esito Finale 1X2
                        </div>
                        <div className="grid grid-cols-4 gap-0.5 p-0.5 bg-slate-100 dark:bg-slate-800 rounded">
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
                              className={`py-1.5 md:py-1 text-[11px] rounded-xs cursor-pointer ${
                                outcomeFilter === opt.id
                                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-semibold shadow-2xs'
                                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="space-y-1">
                        <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                          Base calcolo KPI Favorita PPG
                        </div>
                        <div className="grid grid-cols-2 gap-0.5 p-0.5 bg-slate-100 dark:bg-slate-800 rounded">
                          <button
                            type="button"
                            onClick={() => setPPGMode('overall')}
                            className={`py-1.5 md:py-1 text-[11px] rounded-xs cursor-pointer ${
                              ppgMode === 'overall'
                                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-semibold shadow-2xs'
                                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                            }`}
                          >
                            Overall
                          </button>
                          <button
                            type="button"
                            onClick={() => setPPGMode('split')}
                            className={`py-1.5 md:py-1 text-[11px] rounded-xs cursor-pointer ${
                              ppgMode === 'split'
                                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-semibold shadow-2xs'
                                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                            }`}
                          >
                            U5 Casa / U5 Away
                          </button>
                        </div>
                      </div>

                      {selectedLeagueKeys && selectedLeagueKeys.size > 0 && (
                        <div className="space-y-1">
                          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                            Campionati
                          </div>
                          <div className="grid grid-cols-2 gap-0.5 p-0.5 bg-slate-100 dark:bg-slate-800 rounded">
                            <button
                              type="button"
                              onClick={() => setOnlySavedLeagues(false)}
                              className={`py-1.5 md:py-1 text-[11px] rounded-xs cursor-pointer ${
                                !onlySavedLeagues
                                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-semibold shadow-2xs'
                                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                              }`}
                            >
                              Tutti dell&apos;archivio
                            </button>
                            <button
                              type="button"
                              onClick={() => setOnlySavedLeagues(true)}
                              className={`py-1.5 md:py-1 text-[11px] rounded-xs cursor-pointer ${
                                onlySavedLeagues
                                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-semibold shadow-2xs'
                                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                              }`}
                            >
                              Solo miei ({selectedLeagueKeys.size})
                            </button>
                          </div>
                        </div>
                      )}

                      {/* Mobile Confirm Action */}
                      <div className="pt-2 border-t border-slate-100 dark:border-slate-800 md:hidden">
                        <button
                          type="button"
                          onClick={() => setFiltersOpen(false)}
                          className="w-full h-9 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 dark:bg-blue-600 dark:hover:bg-blue-500 rounded-lg transition-colors cursor-pointer"
                        >
                          Applica ({filteredMatches.length} partite)
                        </button>
                      </div>
                    </div>
                  </>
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
                  className="flex-1 h-8 px-2.5 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded focus:bg-white dark:focus:bg-slate-900 focus:border-blue-600 dark:focus:border-blue-500 focus:outline-none transition-colors"
                />
                <button
                  type="button"
                  disabled={isSavingNotes || notesDraft === activeArchive.notes}
                  onClick={() => void handleSaveNotesClick()}
                  className="inline-flex items-center gap-1 px-2.5 h-8 text-xs font-semibold text-slate-800 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-45 rounded transition-colors cursor-pointer shrink-0"
                >
                  {notesSavedToast ? (
                    <Check className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                  ) : (
                    <span>{isSavingNotes ? '...' : 'Salva Nota'}</span>
                  )}
                </button>
              </div>

              <span className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
                {filteredMatches.length}/{archivedMatches.length}
              </span>
            </div>

            {/* Historical Archived Matches Compact Table (All PPGs Visible, No PPG Deltas, Zero V/N/P Form) */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md overflow-hidden transition-colors">
              {matchesError ? (
                <div className="p-6 text-center space-y-2.5">
                  <div className="text-xs font-medium text-rose-700 dark:text-rose-300">
                    {matchesError}
                  </div>
                  <button
                    type="button"
                    onClick={() => setReloadNonce((n) => n + 1)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Riprova caricamento</span>
                  </button>
                </div>
              ) : isLoadingMatches ? (
                <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                  Caricamento partite archiviate...
                </div>
              ) : archivedMatches.length === 0 ? (
                <div className="p-6 text-center space-y-2.5">
                  <div className="text-xs text-slate-600 dark:text-slate-300 font-medium">
                    {isArchivingCurrentDay
                      ? archiveProgressText || 'Salvataggio partite in corso...'
                      : `Nessuna partita ancora salvata dentro l'archivio ${activeArchive.dateKey}.`}
                  </div>
                  {!isArchivingCurrentDay && (
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      {activeArchive.dateKey === currentDayKey &&
                        currentDayMatches.length > 0 && (
                          <button
                            type="button"
                            onClick={() => void onArchiveCurrentDay()}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded cursor-pointer"
                          >
                            <Archive className="w-3.5 h-3.5" />
                            <span>
                              Salva partite di {currentDayKey} ({currentDayMatches.length})
                            </span>
                          </button>
                        )}
                      {onOpenDateInFeed && (
                        <button
                          type="button"
                          onClick={() => onOpenDateInFeed(activeArchive.dateKey)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 rounded cursor-pointer"
                        >
                          <span>Apri {activeArchive.dateKey} in Partite</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ) : filteredMatches.length === 0 ? (
                <div className="p-6 text-center space-y-2">
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    Nessuna partita corrisponde ai filtri selezionati ({archivedMatches.length} in archivio).
                  </div>
                  <button
                    type="button"
                    onClick={handleResetFilters}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Azzera filtri</span>
                  </button>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse min-w-[840px]">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                        <th className="py-1.5 pl-3 pr-1.5 w-28">Ora / Lega</th>
                        <th className="py-1.5 px-2">Partita</th>
                        <th className="py-1.5 px-1.5 text-center w-20">Finale</th>
                        <th className="py-1.5 px-1.5 text-right border-l border-slate-200/80 dark:border-slate-800">
                          PPG C
                        </th>
                        <th className="py-1.5 px-1.5 text-right">PPG O</th>
                        <th className="py-1.5 px-1.5 text-right border-l border-slate-200/80 dark:border-slate-800 bg-slate-100/50 dark:bg-slate-900/80">
                          U5 Casa
                        </th>
                        <th className="py-1.5 px-1.5 text-right bg-slate-100/50 dark:bg-slate-900/80">
                          U5 Away
                        </th>
                        <th className="py-1.5 px-2 text-center border-l border-slate-200/80 dark:border-slate-800">
                          1 · X · 2
                        </th>
                        <th className="py-1.5 px-1.5 text-center">O/U 2.5</th>
                        <th className="py-1.5 pl-2 pr-3 text-right border-l border-slate-200/80 dark:border-slate-800">
                          AH Ap → Ch
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                      {filteredMatches.map((m) => {
                        const isFinished =
                          m.status === 'finished' && m.homeScore >= 0 && m.awayScore >= 0;
                        const totalGoals = isFinished ? m.homeScore + m.awayScore : null;

                        const renderOutcomeLabel = (res: FinalResultCode) => {
                          if (res === '-') return null;
                          const color =
                            res === '1'
                              ? 'text-blue-700 dark:text-blue-400 font-bold'
                              : res === '2'
                                ? 'text-indigo-700 dark:text-indigo-400 font-bold'
                                : 'text-amber-700 dark:text-amber-400 font-bold';
                          return (
                            <span className={`font-mono tabular-nums text-[10px] ${color}`}>
                              ({res})
                            </span>
                          );
                        };

                        return (
                          <tr
                            key={m.matchId}
                            className="hover:bg-slate-50/80 dark:hover:bg-slate-800/60 transition-colors"
                          >
                            {/* Kickoff & League */}
                            <td className="py-1.5 pl-3 pr-1.5 align-middle whitespace-nowrap">
                              <div className="font-mono tabular-nums text-[11px] font-semibold text-slate-900 dark:text-slate-100 leading-tight">
                                {m.kickoffTime}
                              </div>
                              <div
                                className="text-[10px] text-slate-400 dark:text-slate-500 max-w-[130px] truncate leading-tight"
                                title={`${m.country} · ${m.leagueName}`}
                              >
                                {m.country} · {m.leagueName}
                              </div>
                            </td>

                            {/* Teams (with pure numeric rank if stored, plus compact inline match note editor) */}
                            <td className="py-1.5 px-2 align-middle min-w-[180px]">
                              <div className="flex items-start justify-between gap-1.5">
                                <div className="min-w-0">
                                  <div className="flex items-baseline gap-1 leading-snug">
                                    <span
                                      className={`truncate ${
                                        !hideResults && m.finalResult === '1'
                                          ? 'font-bold text-slate-950 dark:text-white'
                                          : 'font-medium text-slate-800 dark:text-slate-200'
                                      }`}
                                    >
                                      {m.homeTeam}
                                    </span>
                                    {typeof m.homeRank === 'number' && m.homeRank > 0 && (
                                      <span className="font-mono tabular-nums text-[10px] text-slate-400 dark:text-slate-500 shrink-0">
                                        {m.homeRank}
                                      </span>
                                    )}
                                  </div>
                                  <div className="flex items-baseline gap-1 leading-snug">
                                    <span
                                      className={`truncate ${
                                        !hideResults && m.finalResult === '2'
                                          ? 'font-bold text-slate-950 dark:text-white'
                                          : 'font-medium text-slate-700 dark:text-slate-300'
                                      }`}
                                    >
                                      {m.awayTeam}
                                    </span>
                                    {typeof m.awayRank === 'number' && m.awayRank > 0 && (
                                      <span className="font-mono tabular-nums text-[10px] text-slate-400 dark:text-slate-500 shrink-0">
                                        {m.awayRank}
                                      </span>
                                    )}
                                  </div>
                                </div>

                                <button
                                  type="button"
                                  onClick={() => {
                                    if (editingNoteMatchId === m.matchId) {
                                      setEditingNoteMatchId(null);
                                      setMatchNoteDraft('');
                                    } else {
                                      setEditingNoteMatchId(m.matchId);
                                      setMatchNoteDraft(m.userNote || '');
                                    }
                                  }}
                                  title={
                                    m.userNote
                                      ? `Nota: ${m.userNote}`
                                      : 'Aggiungi nota personale su questa partita'
                                  }
                                  className={`p-1 rounded transition-colors shrink-0 cursor-pointer ${
                                    m.userNote || editingNoteMatchId === m.matchId
                                      ? 'text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/60'
                                      : 'text-slate-300 dark:text-slate-600 hover:text-slate-600 dark:hover:text-slate-300'
                                  }`}
                                >
                                  <MessageSquarePlus className="w-3.5 h-3.5" />
                                </button>
                              </div>

                              {editingNoteMatchId === m.matchId ? (
                                <div className="mt-1 flex items-center gap-1">
                                  <input
                                    type="text"
                                    maxLength={500}
                                    value={matchNoteDraft}
                                    onChange={(e) => setMatchNoteDraft(e.target.value)}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') {
                                        void handleSaveMatchNoteClick(m.matchId);
                                      } else if (e.key === 'Escape') {
                                        setEditingNoteMatchId(null);
                                      }
                                    }}
                                    placeholder="Nota partita..."
                                    autoFocus
                                    className="flex-1 min-w-0 h-6 px-1.5 text-[11px] text-slate-900 dark:text-slate-100 bg-slate-50 dark:bg-slate-950 border border-blue-400 dark:border-blue-600 rounded focus:outline-none"
                                  />
                                  <button
                                    type="button"
                                    disabled={isSavingMatchNote}
                                    onClick={() => void handleSaveMatchNoteClick(m.matchId)}
                                    className="px-1.5 h-6 text-[10px] font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded cursor-pointer disabled:opacity-50"
                                  >
                                    {isSavingMatchNote ? '...' : 'OK'}
                                  </button>
                                </div>
                              ) : (
                                m.userNote && (
                                  <div className="mt-0.5 text-[10px] text-blue-700 dark:text-blue-300 truncate max-w-[230px]">
                                    {m.userNote}
                                  </div>
                                )
                              )}
                            </td>

                            {/* Final Score & Locked Outcome */}
                            <td className="py-1.5 px-1.5 align-middle text-center whitespace-nowrap">
                              {hideResults ? (
                                <span
                                  className="font-mono tabular-nums text-[11px] text-slate-400 dark:text-slate-500"
                                  title="Esito nascosto (modalità Backtest)"
                                >
                                  ••
                                </span>
                              ) : isFinished ? (
                                <div className="inline-flex items-center gap-1 font-mono tabular-nums text-xs font-bold text-slate-900 dark:text-slate-100">
                                  <span>
                                    {m.homeScore}-{m.awayScore}
                                  </span>
                                  {renderOutcomeLabel(m.finalResult)}
                                  <Lock
                                    className="w-2.5 h-2.5 text-slate-400 dark:text-slate-500"
                                    aria-label="Risultato finale bloccato"
                                  />
                                </div>
                              ) : (
                                <span className="font-mono tabular-nums text-[11px] text-slate-400 dark:text-slate-500">
                                  {m.status === 'live'
                                    ? `${m.homeScore >= 0 ? m.homeScore : 0}-${m.awayScore >= 0 ? m.awayScore : 0}`
                                    : m.status === 'postponed'
                                      ? 'Rinv.'
                                      : '—'}
                                </span>
                              )}
                            </td>

                            {/* Overall PPG: C & O (Clean: No Delta Column) */}
                            <td className="py-1.5 px-1.5 align-middle text-right font-mono tabular-nums text-slate-800 dark:text-slate-200 border-l border-slate-100 dark:border-slate-800/80">
                              {m.homeOverallPPG >= 0 ? formatPPG(m.homeOverallPPG) : '—'}
                            </td>
                            <td className="py-1.5 px-1.5 align-middle text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                              {m.awayOverallPPG >= 0 ? formatPPG(m.awayOverallPPG) : '—'}
                            </td>

                            {/* Split U5 Casa & U5 Away (Clean: No Delta Column) */}
                            <td className="py-1.5 px-1.5 align-middle text-right font-mono tabular-nums text-slate-800 dark:text-slate-200 border-l border-slate-100 dark:border-slate-800/80 bg-slate-50/45 dark:bg-slate-950/45">
                              {m.homeSplitPPG >= 0 ? formatPPG(m.homeSplitPPG) : '—'}
                            </td>
                            <td className="py-1.5 px-1.5 align-middle text-right font-mono tabular-nums text-slate-800 dark:text-slate-200 bg-slate-50/45 dark:bg-slate-950/45">
                              {m.awaySplitPPG >= 0 ? formatPPG(m.awaySplitPPG) : '—'}
                            </td>

                            {/* 1X2 Odds */}
                            <td className="py-1.5 px-2 align-middle text-center whitespace-nowrap font-mono tabular-nums border-l border-slate-100 dark:border-slate-800/80">
                              <div className="inline-grid grid-cols-3 gap-1 text-[11px]">
                                <span
                                  className={`px-1 py-0.5 rounded ${
                                    !hideResults && isFinished && m.finalResult === '1'
                                      ? 'bg-emerald-50 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 font-bold ring-1 ring-emerald-300 dark:ring-emerald-700'
                                      : 'text-slate-700 dark:text-slate-300'
                                  }`}
                                >
                                  {m.odd1 > 1 ? formatOdd(m.odd1) : '—'}
                                </span>
                                <span
                                  className={`px-1 py-0.5 rounded ${
                                    !hideResults && isFinished && m.finalResult === 'X'
                                      ? 'bg-emerald-50 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 font-bold ring-1 ring-emerald-300 dark:ring-emerald-700'
                                      : 'text-slate-700 dark:text-slate-300'
                                  }`}
                                >
                                  {m.oddX > 1 ? formatOdd(m.oddX) : '—'}
                                </span>
                                <span
                                  className={`px-1 py-0.5 rounded ${
                                    !hideResults && isFinished && m.finalResult === '2'
                                      ? 'bg-emerald-50 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 font-bold ring-1 ring-emerald-300 dark:ring-emerald-700'
                                      : 'text-slate-700 dark:text-slate-300'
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
                                  !hideResults && totalGoals !== null && totalGoals >= 3
                                    ? 'text-emerald-700 dark:text-emerald-400 font-bold'
                                    : 'text-slate-600 dark:text-slate-400'
                                }
                              >
                                {m.over25 > 1 ? formatOdd(m.over25) : '—'}
                              </span>
                              <span className="text-slate-300 dark:text-slate-600 mx-0.5">
                                /
                              </span>
                              <span
                                className={
                                  !hideResults && totalGoals !== null && totalGoals <= 2
                                    ? 'text-emerald-700 dark:text-emerald-400 font-bold'
                                    : 'text-slate-600 dark:text-slate-400'
                                }
                              >
                                {m.under25 > 1 ? formatOdd(m.under25) : '—'}
                              </span>
                            </td>

                            {/* Asian Handicap Open -> Close */}
                            <td className="py-1.5 pl-2 pr-3 align-middle text-right whitespace-nowrap font-mono tabular-nums border-l border-slate-100 dark:border-slate-800/80">
                              {m.hasAsian ? (
                                <div className="leading-tight">
                                  <div
                                    className={`text-[11px] ${
                                      m.ahLineShifted
                                        ? m.ahLineDelta < 0
                                          ? 'text-emerald-700 dark:text-emerald-400 font-bold'
                                          : 'text-blue-700 dark:text-blue-400 font-bold'
                                        : 'text-slate-800 dark:text-slate-200 font-semibold'
                                    }`}
                                  >
                                    {formatAsianLine(m.ahOpenLine)}→
                                    {formatAsianLine(m.ahCloseLine)}
                                  </div>
                                  <div className="text-[10px] text-slate-400 dark:text-slate-500">
                                    {formatOdd(m.ahCloseHome)}·{formatOdd(m.ahCloseAway)}
                                  </div>
                                </div>
                              ) : (
                                <span className="text-slate-300 dark:text-slate-600">—</span>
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
