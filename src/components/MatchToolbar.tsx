import { useEffect, useRef, useState } from 'react';
import {
  Archive,
  ChevronDown,
  Download,
  ListFilter,
  RotateCcw,
  Search,
  SlidersHorizontal,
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
    (statusFilter !== 'all' ? 1 : 0);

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
    { value: 'live', label: 'Live' },
    { value: 'finished', label: 'Concluse' },
  ];

  return (
    <div className="bg-white border border-slate-200 rounded-md px-2.5 py-1.5">
      <div className="flex flex-wrap items-center gap-2">
        {/* Mobile League Sidebar Trigger */}
        <button
          type="button"
          onClick={onOpenMobileSidebar}
          className="lg:hidden inline-flex items-center gap-1 px-2.5 h-8 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <ListFilter className="w-3.5 h-3.5" />
          <span>Leghe ({activeLeaguesCount})</span>
        </button>

        {/* Compact Instant Search Bar */}
        <div className="relative flex-1 min-w-[180px]">
          <Search
            className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            ref={inputRef}
            type="search"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Cerca squadra o campionato..."
            aria-label="Cerca squadra o campionato"
            className="w-full h-8 pl-8 pr-12 text-xs text-slate-900 placeholder:text-slate-400 bg-slate-50 border border-slate-200 rounded focus:bg-white focus:border-blue-600 focus:outline-none transition-colors"
          />
          {searchQuery ? (
            <button
              type="button"
              onClick={() => {
                onSearchChange('');
                inputRef.current?.focus();
              }}
              aria-label="Cancella ricerca"
              className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 text-slate-400 hover:text-slate-700 rounded cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          ) : (
            <kbd className="hidden sm:inline-block absolute right-2 top-1/2 -translate-y-1/2 px-1 py-0.2 font-mono text-[10px] text-slate-400 bg-white border border-slate-200 rounded pointer-events-none">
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
              className="absolute right-0 sm:left-0 sm:right-auto z-40 mt-1.5 w-[min(92vw,460px)] bg-white border border-slate-200 rounded-lg shadow-lg p-3.5 space-y-3"
            >
              <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                <span className="font-display text-xs font-bold text-slate-900">
                  Filtri
                </span>
                <div className="flex items-center gap-2">
                  {hasActiveFilters && (
                    <button
                      type="button"
                      onClick={onResetFilters}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 hover:text-blue-800 cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Azzera</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setFiltersOpen(false)}
                    aria-label="Chiudi finestra filtri"
                    className="p-1 text-slate-400 hover:text-slate-800 rounded cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Signals */}
              <div className="space-y-1">
                <div className="text-[11px] font-medium text-slate-500">
                  Segnali Quote & Spread
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => onOnlyAhShiftChange(!onlyAhShift)}
                    className={`px-2.5 py-1 text-xs font-semibold rounded border transition-colors cursor-pointer ${
                      onlyAhShift
                        ? 'bg-emerald-700 border-emerald-700 text-white'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    Cambio Spread AH ({ahShiftCount})
                  </button>
                  <button
                    type="button"
                    onClick={() => onOnlyValueMatchesChange(!onlyValueMatches)}
                    className={`px-2.5 py-1 text-xs font-semibold rounded border transition-colors cursor-pointer ${
                      onlyValueMatches
                        ? 'bg-blue-700 border-blue-700 text-white'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    Valore PPG/Quota ({valueCount})
                  </button>
                </div>
              </div>

              {/* Delta PPG Filter + Base */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <div className="text-[11px] font-medium text-slate-500">
                    Divario minimo |Δ PPG|
                  </div>
                  <div className="grid grid-cols-4 gap-0.5 p-0.5 bg-slate-100 rounded">
                    {diffOptions.map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => onMinDiffChange(opt.value)}
                        className={`py-1 text-[11px] rounded-xs transition-colors cursor-pointer ${
                          minDiff === opt.value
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
                    Base calcolo filtro Δ
                  </div>
                  <div className="grid grid-cols-2 gap-0.5 p-0.5 bg-slate-100 rounded">
                    <button
                      type="button"
                      onClick={() => onPPGModeChange('overall')}
                      className={`py-1 text-[11px] rounded-xs transition-colors cursor-pointer ${
                        ppgMode === 'overall'
                          ? 'bg-white text-slate-900 font-semibold shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Overall
                    </button>
                    <button
                      type="button"
                      onClick={() => onPPGModeChange('split')}
                      className={`py-1 text-[11px] rounded-xs transition-colors cursor-pointer ${
                        ppgMode === 'split'
                          ? 'bg-white text-slate-900 font-semibold shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      U5 Casa/Away
                    </button>
                  </div>
                </div>
              </div>

              {/* Odds Range */}
              <div className="space-y-1">
                <div className="text-[11px] font-medium text-slate-500">
                  Fascia Quota Favorita (1X2)
                </div>
                <div className="grid grid-cols-4 gap-0.5 p-0.5 bg-slate-100 rounded">
                  {oddsOptions.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => onOddsFilterChange(opt.value)}
                      className={`py-1 text-[11px] rounded-xs transition-colors cursor-pointer ${
                        oddsFilter === opt.value
                          ? 'bg-white text-slate-900 font-semibold shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Match Status & Grouping */}
              <div className="flex flex-wrap items-end justify-between gap-2 pt-1 border-t border-slate-100">
                <div className="space-y-1 flex-1 min-w-[200px]">
                  <div className="text-[11px] font-medium text-slate-500">
                    Stato partita
                  </div>
                  <div className="grid grid-cols-4 gap-0.5 p-0.5 bg-slate-100 rounded">
                    {statusOptions.map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => onStatusFilterChange(opt.value)}
                        className={`py-1 text-[11px] rounded-xs transition-colors cursor-pointer ${
                          statusFilter === opt.value
                            ? 'bg-white text-slate-900 font-semibold shadow-2xs'
                            : 'text-slate-600 hover:text-slate-900'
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
                  className={`px-2.5 h-7 text-[11px] font-semibold rounded border transition-colors cursor-pointer whitespace-nowrap ${
                    groupByLeague
                      ? 'border-blue-200 bg-blue-50 text-blue-700'
                      : 'border-slate-200 bg-white text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Raggruppa leghe: {groupByLeague ? 'Sì' : 'No'}
                </button>
              </div>
            </div>
          )}
        </div>

        {hasActiveFilters && (
          <button
            type="button"
            onClick={onResetFilters}
            title="Azzera filtri"
            className="inline-flex items-center gap-1 px-2 h-8 text-[11px] font-medium text-blue-600 hover:text-blue-800 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            <span className="hidden sm:inline">Azzera</span>
          </button>
        )}

        {/* Right Side: End-of-Day Save, CSV & Match Counter */}
        <div className="flex items-center gap-1.5 ml-auto shrink-0">
          <span className="hidden md:inline font-mono tabular-nums text-[11px] text-slate-500 mr-1 whitespace-nowrap">
            {shownCount}/{totalInActiveLeagues}
          </span>

          <button
            type="button"
            disabled={isArchivingDay || shownCount === 0}
            onClick={onArchiveDay}
            title="Conserva risultati, PPG e quote della giornata nell'Archivio Cloud"
            className="inline-flex items-center gap-1.5 px-2.5 h-8 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 rounded transition-colors whitespace-nowrap cursor-pointer"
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
            className="inline-flex items-center gap-1 px-2.5 h-8 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-50 rounded transition-colors whitespace-nowrap cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>CSV</span>
          </button>
        </div>
      </div>
    </div>
  );
}
