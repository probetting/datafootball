import { useEffect, useRef, useState } from 'react';
import {
  Archive,
  ChevronDown,
  Download,
  Eye,
  EyeOff,
  ListFilter,
  Moon,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Star,
  Sun,
  X,
} from 'lucide-react';
import type { PPGMode } from '../types/match';

export type OddsRangeFilter = 'all' | 'fav' | 'balanced' | 'underdog';
export type StatusFilter = 'all' | 'scheduled' | 'live' | 'finished';

interface MatchToolbarProps {
  searchQuery: string;
  onSearchChange: (val: string) => void;
  ppgMode: PPGMode;
  onPPGModeChange: (mode: PPGMode) => void;
  onlyAhShift: boolean;
  onOnlyAhShiftChange: (val: boolean) => void;
  ahShiftCount: number;
  onlyValueMatches: boolean;
  onOnlyValueMatchesChange: (val: boolean) => void;
  valueCount: number;
  minDiff: number;
  onMinDiffChange: (val: number) => void;
  oddsFilter: OddsRangeFilter;
  onOddsFilterChange: (val: OddsRangeFilter) => void;
  statusFilter: StatusFilter;
  onStatusFilterChange: (val: StatusFilter) => void;
  liveCount: number;
  groupByLeague: boolean;
  onGroupByLeagueChange: (val: boolean) => void;
  activeLeaguesCount: number;
  hasActiveFilters: boolean;
  onResetFilters: () => void;
  onOpenMobileSidebar: () => void;
  shownCount: number;
  totalInActiveLeagues: number;
  onArchiveDay: () => void;
  isArchivingDay: boolean;
  archiveProgressText: string | null;
  onQuickExportCsv: () => void;
  favoritesInDayCount: number;
  onExportFavoritesCsv: () => void;
  hideResults: boolean;
  onToggleHideResults: () => void;
  isDark: boolean;
  onToggleTheme: () => void;
}

export function MatchToolbar({
  searchQuery,
  onSearchChange,
  ppgMode,
  onPPGModeChange,
  onlyAhShift,
  onOnlyAhShiftChange,
  ahShiftCount,
  onlyValueMatches,
  onOnlyValueMatchesChange,
  valueCount,
  minDiff,
  onMinDiffChange,
  oddsFilter,
  onOddsFilterChange,
  statusFilter,
  onStatusFilterChange,
  liveCount,
  groupByLeague,
  onGroupByLeagueChange,
  activeLeaguesCount,
  hasActiveFilters,
  onResetFilters,
  onOpenMobileSidebar,
  shownCount,
  totalInActiveLeagues,
  onArchiveDay,
  isArchivingDay,
  archiveProgressText,
  onQuickExportCsv,
  favoritesInDayCount,
  onExportFavoritesCsv,
  hideResults,
  onToggleHideResults,
  isDark,
  onToggleTheme,
}: MatchToolbarProps) {
  const [filtersOpen, setFiltersOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === '/' &&
        document.activeElement?.tagName !== 'INPUT' &&
        document.activeElement?.tagName !== 'TEXTAREA'
      ) {
        e.preventDefault();
        inputRef.current?.focus();
      } else if (e.key === 'Escape' && filtersOpen) {
        setFiltersOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [filtersOpen]);

  useEffect(() => {
    if (!filtersOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setFiltersOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [filtersOpen]);

  const activeFiltersCount =
    (onlyAhShift ? 1 : 0) +
    (onlyValueMatches ? 1 : 0) +
    (minDiff > 0 ? 1 : 0) +
    (oddsFilter !== 'all' ? 1 : 0) +
    (statusFilter !== 'all' && statusFilter !== 'live' ? 1 : 0);

  const isLiveFilterActive = statusFilter === 'live';

  const diffOptions: Array<{ value: number; label: string }> = [
    { value: 0, label: 'Tutti' },
    { value: 0.6, label: '≥ 0.60' },
    { value: 1.0, label: '≥ 1.00' },
    { value: 1.4, label: '≥ 1.40' },
  ];

  const oddsOptions: Array<{ value: OddsRangeFilter; label: string }> = [
    { value: 'all', label: 'Tutte' },
    { value: 'fav', label: '1.35–1.85' },
    { value: 'balanced', label: '1.85–2.50' },
    { value: 'underdog', label: '> 2.50' },
  ];

  const statusOptions: Array<{ value: StatusFilter; label: string }> = [
    { value: 'all', label: 'Tutte' },
    { value: 'scheduled', label: 'Da giocare' },
    { value: 'finished', label: 'Concluse' },
  ];

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md px-2.5 py-1.5 transition-colors">
      <div className="flex flex-wrap items-center gap-2">
        {/* Mobile League Sidebar Trigger */}
        <button
          type="button"
          onClick={onOpenMobileSidebar}
          className="lg:hidden inline-flex items-center gap-1 px-2.5 h-8 text-xs font-semibold text-slate-800 dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <ListFilter className="w-3.5 h-3.5" />
          <span>Leghe ({activeLeaguesCount})</span>
        </button>

        {/* Compact Instant Search Bar */}
        <div className="relative flex-1 min-w-[180px]">
          <Search
            className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            ref={inputRef}
            type="search"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Cerca squadra o campionato..."
            aria-label="Cerca squadra o campionato"
            className="w-full h-8 pl-8 pr-12 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded focus:bg-white dark:focus:bg-slate-900 focus:border-blue-600 dark:focus:border-blue-500 focus:outline-none transition-colors"
          />
          {searchQuery ? (
            <button
              type="button"
              onClick={() => {
                onSearchChange('');
                inputRef.current?.focus();
              }}
              aria-label="Cancella ricerca"
              className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          ) : (
            <kbd className="hidden sm:inline-block absolute right-2 top-1/2 -translate-y-1/2 px-1 py-0.2 font-mono text-[10px] text-slate-400 dark:text-slate-500 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded pointer-events-none">
              /
            </kbd>
          )}
        </div>

        {/* Collapsible Popover Window Named "Filtri" */}
        <div ref={popoverRef} className="relative shrink-0">
          <button
            type="button"
            aria-expanded={filtersOpen}
            onClick={() => setFiltersOpen((prev) => !prev)}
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
                className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-50 w-[calc(100vw-2rem)] max-w-[440px] max-h-[85dvh] overflow-y-auto md:absolute md:top-full md:right-0 md:left-auto md:translate-x-0 md:translate-y-0 md:mt-1.5 md:w-[460px] md:max-w-[calc(100vw-2rem)] md:max-h-none bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl md:rounded-lg shadow-2xl md:shadow-xl p-4 md:p-3.5 space-y-3"
              >
                <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800">
                  <span className="font-display text-xs font-bold text-slate-900 dark:text-slate-100">
                    Filtri
                  </span>
                  <div className="flex items-center gap-2">
                    {hasActiveFilters && (
                      <button
                        type="button"
                        onClick={onResetFilters}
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

                {/* Signals */}
                <div className="space-y-1">
                  <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    Segnali Quote & Spread
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => onOnlyAhShiftChange(!onlyAhShift)}
                      className={`px-2.5 py-1.5 md:py-1 text-xs font-semibold rounded border transition-colors cursor-pointer ${
                        onlyAhShift
                          ? 'bg-emerald-700 dark:bg-emerald-600 border-emerald-700 dark:border-emerald-600 text-white'
                          : 'bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      Cambio Spread AH ({ahShiftCount})
                    </button>
                    <button
                      type="button"
                      onClick={() => onOnlyValueMatchesChange(!onlyValueMatches)}
                      className={`px-2.5 py-1.5 md:py-1 text-xs font-semibold rounded border transition-colors cursor-pointer ${
                        onlyValueMatches
                          ? 'bg-blue-700 dark:bg-blue-600 border-blue-700 dark:border-blue-600 text-white'
                          : 'bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      Valore PPG/Quota ({valueCount})
                    </button>
                  </div>
                </div>

                {/* Delta PPG Filter + Base */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="space-y-1">
                    <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      Divario minimo |Δ PPG|
                    </div>
                    <div className="grid grid-cols-4 gap-0.5 p-0.5 bg-slate-100 dark:bg-slate-800 rounded">
                      {diffOptions.map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => onMinDiffChange(opt.value)}
                          className={`py-1.5 md:py-1 text-[11px] rounded-xs transition-colors cursor-pointer ${
                            minDiff === opt.value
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
                      Base calcolo filtro Δ
                    </div>
                    <div className="grid grid-cols-2 gap-0.5 p-0.5 bg-slate-100 dark:bg-slate-800 rounded">
                      <button
                        type="button"
                        onClick={() => onPPGModeChange('overall')}
                        className={`py-1.5 md:py-1 text-[11px] rounded-xs transition-colors cursor-pointer ${
                          ppgMode === 'overall'
                            ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-semibold shadow-2xs'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                        }`}
                      >
                        Overall
                      </button>
                      <button
                        type="button"
                        onClick={() => onPPGModeChange('split')}
                        className={`py-1.5 md:py-1 text-[11px] rounded-xs transition-colors cursor-pointer ${
                          ppgMode === 'split'
                            ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-semibold shadow-2xs'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                        }`}
                      >
                        U5 Casa/Away
                      </button>
                    </div>
                  </div>
                </div>

                {/* Odds Range */}
                <div className="space-y-1">
                  <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    Fascia Quota Favorita (1X2)
                  </div>
                  <div className="grid grid-cols-4 gap-0.5 p-0.5 bg-slate-100 dark:bg-slate-800 rounded">
                    {oddsOptions.map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => onOddsFilterChange(opt.value)}
                        className={`py-1.5 md:py-1 text-[11px] rounded-xs transition-colors cursor-pointer ${
                          oddsFilter === opt.value
                            ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-semibold shadow-2xs'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Match Status & Grouping */}
                <div className="flex flex-wrap items-end justify-between gap-2 pt-1 border-t border-slate-100 dark:border-slate-800">
                  <div className="space-y-1 flex-1 min-w-[200px]">
                    <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      Stato partita
                    </div>
                    <div className="grid grid-cols-3 gap-0.5 p-0.5 bg-slate-100 dark:bg-slate-800 rounded">
                      {statusOptions.map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => onStatusFilterChange(opt.value)}
                          className={`py-1.5 md:py-1 text-[11px] rounded-xs transition-colors cursor-pointer ${
                            statusFilter === opt.value
                              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-semibold shadow-2xs'
                              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => onGroupByLeagueChange(!groupByLeague)}
                    className={`px-2.5 h-8 md:h-7 text-[11px] font-semibold rounded border transition-colors cursor-pointer whitespace-nowrap ${
                      groupByLeague
                        ? 'border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    Raggruppa leghe: {groupByLeague ? 'Sì' : 'No'}
                  </button>
                </div>

                {/* Mobile Confirm Action */}
                <div className="pt-2 border-t border-slate-100 dark:border-slate-800 md:hidden">
                  <button
                    type="button"
                    onClick={() => setFiltersOpen(false)}
                    className="w-full h-9 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 dark:bg-blue-600 dark:hover:bg-blue-500 rounded-lg transition-colors cursor-pointer"
                  >
                    Applica ({shownCount} partite)
                  </button>
                </div>
              </div>
            </>
          )}
        </div>

        {/* Quick Live Toggle Button Beside "Filtri" */}
        <button
          type="button"
          aria-pressed={isLiveFilterActive}
          onClick={() => onStatusFilterChange(isLiveFilterActive ? 'all' : 'live')}
          title={
            isLiveFilterActive
              ? 'Mostra tutte le partite'
              : 'Mostra solo le partite in corso (Live)'
          }
          className={`inline-flex items-center gap-1.5 px-2.5 h-8 text-xs font-semibold rounded border transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/40 ${
            isLiveFilterActive
              ? 'bg-rose-600 dark:bg-rose-600 border-rose-600 dark:border-rose-500 text-white hover:bg-rose-700 dark:hover:bg-rose-500'
              : liveCount > 0
                ? 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-rose-300 dark:hover:border-rose-700 hover:bg-rose-50/60 dark:hover:bg-rose-950/30'
                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
          }`}
        >
          <span className="relative flex h-2 w-2 shrink-0" aria-hidden="true">
            {liveCount > 0 && !isLiveFilterActive && (
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-75" />
            )}
            <span
              className={`relative inline-flex rounded-full h-2 w-2 ${
                isLiveFilterActive
                  ? 'bg-white'
                  : liveCount > 0
                    ? 'bg-rose-500'
                    : 'bg-slate-300 dark:bg-slate-600'
              }`}
            />
          </span>
          <span>Live</span>
          {(liveCount > 0 || isLiveFilterActive) && (
            <span
              className={`font-mono tabular-nums text-[11px] ${
                isLiveFilterActive
                  ? 'text-rose-100'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              ({liveCount})
            </span>
          )}
        </button>

        {/* Backtest Mode: Hide Match Results Toggle */}
        <button
          type="button"
          aria-pressed={hideResults}
          onClick={onToggleHideResults}
          title={
            hideResults
              ? 'Mostra di nuovo risultati e punteggi del giorno'
              : 'Modalità Backtest: nascondi risultati e punteggi del giorno'
          }
          className={`inline-flex items-center gap-1.5 px-2.5 h-8 text-xs font-semibold rounded border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            hideResults
              ? 'bg-amber-600 dark:bg-amber-600 border-amber-600 dark:border-amber-500 text-white hover:bg-amber-700 dark:hover:bg-amber-500'
              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
          }`}
        >
          {hideResults ? (
            <EyeOff className="w-3.5 h-3.5" />
          ) : (
            <Eye className="w-3.5 h-3.5" />
          )}
          <span>{hideResults ? 'Esiti nascosti' : 'Nascondi esiti'}</span>
        </button>

        {hasActiveFilters && (
          <button
            type="button"
            onClick={onResetFilters}
            title="Azzera filtri"
            className="inline-flex items-center gap-1 px-2 h-8 text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:text-blue-800 dark:hover:text-blue-300 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            <span className="hidden sm:inline">Azzera</span>
          </button>
        )}

        {/* Right Side: Match Counter, Archive, CSV (All & Favorites) & Dark Mode Switch */}
        <div className="flex items-center gap-1.5 ml-auto shrink-0">
          <span className="hidden md:inline font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400 mr-1 whitespace-nowrap">
            {shownCount}/{totalInActiveLeagues}
          </span>

          <button
            type="button"
            disabled={isArchivingDay || shownCount === 0}
            onClick={onArchiveDay}
            title="Conserva risultati, PPG e quote della giornata nell'Archivio Cloud"
            className="inline-flex items-center gap-1.5 px-2.5 h-8 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 dark:bg-blue-600 dark:hover:bg-blue-500 disabled:opacity-50 rounded transition-colors whitespace-nowrap cursor-pointer"
          >
            <Archive className="w-3.5 h-3.5" />
            <span>
              {isArchivingDay
                ? archiveProgressText || 'Salvo...'
                : 'Conserva Giornata'}
            </span>
          </button>

          <button
            type="button"
            disabled={shownCount === 0}
            onClick={onQuickExportCsv}
            title="Esporta partite visualizzate in CSV"
            className="inline-flex items-center gap-1 px-2.5 h-8 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 rounded transition-colors whitespace-nowrap cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>CSV</span>
          </button>

          <button
            type="button"
            disabled={favoritesInDayCount === 0}
            onClick={onExportFavoritesCsv}
            title={
              favoritesInDayCount > 0
                ? `Scarica CSV solo dei match preferiti (${favoritesInDayCount})`
                : 'Segna almeno un match con la stella (★) per scaricare il CSV dei preferiti'
            }
            className={`inline-flex items-center gap-1 px-2.5 h-8 text-xs font-semibold rounded border transition-colors whitespace-nowrap cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
              favoritesInDayCount > 0
                ? 'bg-amber-50 dark:bg-amber-950/50 border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/60'
                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400'
            }`}
          >
            <Star
              className="w-3.5 h-3.5 text-amber-500 dark:text-amber-400"
              fill={favoritesInDayCount > 0 ? 'currentColor' : 'none'}
            />
            <span>CSV ({favoritesInDayCount})</span>
          </button>

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={isDark ? 'Passa alla modalità chiara' : 'Passa alla modalità scura'}
            title={isDark ? 'Passa a tema chiaro' : 'Passa a tema scuro'}
            className="inline-flex items-center gap-1.5 px-2.5 h-8 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded transition-colors whitespace-nowrap cursor-pointer"
          >
            {isDark ? (
              <>
                <Sun className="w-3.5 h-3.5 text-amber-400" />
                <span className="hidden sm:inline">Chiaro</span>
              </>
            ) : (
              <>
                <Moon className="w-3.5 h-3.5 text-slate-600" />
                <span className="hidden sm:inline">Scuro</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
