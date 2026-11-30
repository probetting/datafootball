import { useCallback, useMemo, useRef, useState, type DragEvent } from 'react';
import {
  Clock,
  Eye,
  EyeOff,
  FileSpreadsheet,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  MatchItem,
  PPGMode,
  SortDirection,
  SortField,
} from '../types/match';
import {
  getAllMatchPPGs,
  getMatchPPGs,
  matchesSearchQuery,
} from '../utils/analytics';
import { parseCsvText, type CsvParsedFile } from '../utils/csvImport';
import { MatchesTable } from './MatchesTable';
import { MatchDetailDrawer } from './MatchDetailDrawer';

interface CsvViewerPageProps {
  files: CsvParsedFile[];
  onAddFiles: (newFiles: CsvParsedFile[]) => void;
  onRemoveFile: (fileId: string) => void;
  onClearAll: () => void;
  favorites: Set<string>;
  onToggleFavorite: (matchId: string) => void;
  ppgMode: PPGMode;
  onPPGModeChange: (mode: PPGMode) => void;
  hideResults: boolean;
  onToggleHideResults: () => void;
}

export function CsvViewerPage({
  files,
  onAddFiles,
  onRemoveFile,
  onClearAll,
  favorites,
  onToggleFavorite,
  ppgMode,
  onPPGModeChange,
  hideResults,
  onToggleHideResults,
}: CsvViewerPageProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [selectedFileId, setSelectedFileId] = useState<string>('all');
  const [isDragging, setIsDragging] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [onlyAhShift, setOnlyAhShift] = useState(false);
  const [onlyStrongDiff, setOnlyStrongDiff] = useState(false);
  const [groupByLeague, setGroupByLeague] = useState(true);
  const [sortField, setSortField] = useState<SortField>('league');
  const [sortDirection, setSortDirection] = useState<SortDirection>('asc');
  const [visibleLimit, setVisibleLimit] = useState(250);
  const [selectedMatch, setSelectedMatch] = useState<MatchItem | null>(null);

  const handleFilesInput = useCallback(
    async (fileList: FileList | null) => {
      if (!fileList || fileList.length === 0) return;
      setParseError(null);

      const parsedList: CsvParsedFile[] = [];
      const errors: string[] = [];

      for (const file of Array.from(fileList)) {
        try {
          const text = await file.text();
          const parsed = parseCsvText(file.name, text);
          parsedList.push(parsed);
        } catch (err) {
          errors.push(
            err instanceof Error ? err.message : `Errore lettura file "${file.name}".`
          );
        }
      }

      if (parsedList.length > 0) {
        onAddFiles(parsedList);
        if (files.length === 0 && parsedList.length === 1) {
          setSelectedFileId(parsedList[0].id);
        } else {
          setSelectedFileId('all');
        }
        setVisibleLimit(250);
      }

      if (errors.length > 0) {
        setParseError(errors.join(' '));
      }
    },
    [files.length, onAddFiles]
  );

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    void handleFilesInput(e.dataTransfer.files);
  };

  const activeFiles = useMemo(() => {
    if (selectedFileId === 'all') return files;
    const found = files.find((f) => f.id === selectedFileId);
    return found ? [found] : files;
  }, [files, selectedFileId]);

  const isGenericMode =
    activeFiles.length === 1 && activeFiles[0].format === 'generic';

  const allLoadedMatches = useMemo(() => {
    const out: MatchItem[] = [];
    for (const f of activeFiles) {
      if (f.format === 'quotappg') {
        out.push(...f.matches);
      }
    }
    return out;
  }, [activeFiles]);

  const kpiStats = useMemo(() => {
    let ahShift = 0;
    let strongDiff = 0;
    const leagues = new Set<string>();
    for (const m of allLoadedMatches) {
      leagues.add(m.leagueKey);
      if (m.asianOdds?.lineShifted) ahShift++;
      const { ppgDiff } = getMatchPPGs(m, ppgMode);
      if (ppgDiff !== null && Math.abs(ppgDiff) >= 1.0) strongDiff++;
    }
    return {
      total: allLoadedMatches.length,
      ahShift,
      strongDiff,
      leagues: leagues.size,
    };
  }, [allLoadedMatches, ppgMode]);

  const filteredMatches = useMemo(() => {
    const filtered = allLoadedMatches.filter((m) => {
      if (!matchesSearchQuery(m, searchQuery)) return false;
      if (onlyAhShift && !m.asianOdds?.lineShifted) return false;
      if (onlyStrongDiff) {
        const { ppgDiff } = getMatchPPGs(m, ppgMode);
        if (ppgDiff === null || Math.abs(ppgDiff) < 1.0) return false;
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
    allLoadedMatches,
    searchQuery,
    onlyAhShift,
    onlyStrongDiff,
    ppgMode,
    sortField,
    sortDirection,
    groupByLeague,
  ]);

  const genericFilteredRows = useMemo(() => {
    if (!isGenericMode) return [];
    const file = activeFiles[0];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return file.genericRows;
    return file.genericRows.filter((row) =>
      row.some((cell) => cell.toLowerCase().includes(q))
    );
  }, [isGenericMode, activeFiles, searchQuery]);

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
    setOnlyStrongDiff(false);
  };

  const handleCloseDrawer = useCallback(() => {
    setSelectedMatch(null);
  }, []);

  const triggerFilePicker = () => {
    fileInputRef.current?.click();
  };

  return (
    <main className="flex-1 min-w-0 px-3 sm:px-4 pb-6 space-y-2.5">
      <input
        ref={fileInputRef}
        type="file"
        accept=".csv,text/csv"
        multiple
        className="hidden"
        onChange={(e) => {
          void handleFilesInput(e.target.files);
          e.target.value = '';
        }}
      />

      {files.length === 0 ? (
        /* Clean Empty State Ready to Load Downloaded CSVs */
        <div className="max-w-xl mx-auto pt-10 sm:pt-16 pb-12 px-2">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            onClick={triggerFilePicker}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                triggerFilePicker();
              }
            }}
            className={`rounded-xl border-2 border-dashed p-8 sm:p-12 text-center transition-colors cursor-pointer bg-white dark:bg-slate-900 ${
              isDragging
                ? 'border-blue-500 bg-blue-50/70 dark:bg-blue-950/30'
                : 'border-slate-300 dark:border-slate-700 hover:border-blue-500 dark:hover:border-blue-500'
            }`}
          >
            <div className="mx-auto mb-4 w-11 h-11 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300">
              <Clock className="w-5 h-5" aria-hidden="true" />
            </div>

            <h1 className="font-display text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100">
              Visualizzazione rapida CSV
            </h1>
            <p className="mt-1.5 text-xs sm:text-[13px] text-slate-500 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
              Carica qui uno o più file CSV scaricati da QuotaPPG per aprire subito
              la tabella completa con quote, PPG e spread Asian senza attese di rete.
            </p>

            <div className="mt-5 flex items-center justify-center">
              <span className="inline-flex items-center gap-2 px-4 h-9 text-xs font-semibold text-white bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-500 rounded-md transition-colors">
                <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Seleziona o trascina file CSV</span>
              </span>
            </div>
          </div>

          {parseError && (
            <div className="mt-3 px-3 py-2 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 rounded-md text-xs text-rose-800 dark:text-rose-200">
              {parseError}
            </div>
          )}
        </div>
      ) : (
        <>
          {/* Sticky Top Controls for Loaded CSVs */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            className={`sticky top-[var(--topbar-h,49px)] z-20 -mx-3 sm:-mx-4 px-3 sm:px-4 pt-2 sm:pt-2.5 pb-2 space-y-2 bg-slate-50 dark:bg-slate-950 border-b transition-colors ${
              isDragging
                ? 'border-blue-500'
                : 'border-slate-200 dark:border-slate-800'
            }`}
          >
            {/* Header & KPI Line */}
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <h1 className="font-display text-sm sm:text-base font-bold tracking-tight text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                  <Clock className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                  <span>Archivio CSV</span>
                </h1>
                <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                  ·
                </span>
                <span className="text-slate-600 dark:text-slate-400 font-mono tabular-nums text-[11px]">
                  {files.length === 1 ? files[0].fileName : `${files.length} file caricati`}
                </span>
              </div>

              {!isGenericMode && (
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  <span>
                    <span className="font-sans">Match: </span>
                    <strong className="text-slate-900 dark:text-slate-100">
                      {filteredMatches.length}/{kpiStats.total}
                    </strong>
                  </span>
                  <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                    ·
                  </span>
                  <span>
                    <span className="font-sans">Shift AH: </span>
                    <strong className="text-emerald-700 dark:text-emerald-400">
                      {kpiStats.ahShift}
                    </strong>
                  </span>
                  <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                    ·
                  </span>
                  <span>
                    <span className="font-sans">|Δ PPG|≥1: </span>
                    <strong className="text-blue-700 dark:text-blue-400">
                      {kpiStats.strongDiff}
                    </strong>
                  </span>
                  <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                    ·
                  </span>
                  <span>
                    <span className="font-sans">Leghe: </span>
                    <strong className="text-slate-800 dark:text-slate-200">
                      {kpiStats.leagues}
                    </strong>
                  </span>
                </div>
              )}
            </div>

            {/* Loaded File Selector Bar (when multiple files or managing active file) */}
            {files.length > 1 && (
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setSelectedFileId('all')}
                  className={`px-2.5 py-1 rounded border text-[11px] font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    selectedFileId === 'all'
                      ? 'bg-blue-600 border-blue-600 text-white'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  Tutti ({files.reduce((acc, f) => acc + f.matches.length, 0)})
                </button>
                {files.map((f) => {
                  const active = selectedFileId === f.id;
                  return (
                    <div
                      key={f.id}
                      className={`inline-flex items-center rounded border text-[11px] whitespace-nowrap shrink-0 ${
                        active
                          ? 'bg-blue-50 dark:bg-blue-950/60 border-blue-300 dark:border-blue-700 text-blue-800 dark:text-blue-200 font-semibold'
                          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedFileId(f.id)}
                        className="pl-2.5 pr-1.5 py-1 flex items-center gap-1 cursor-pointer"
                      >
                        <FileSpreadsheet className="w-3 h-3 shrink-0" />
                        <span className="max-w-[160px] truncate">{f.fileName}</span>
                        <span className="font-mono text-[10px] opacity-75">
                          ({f.format === 'quotappg' ? f.matches.length : f.genericRows.length})
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onRemoveFile(f.id);
                          if (selectedFileId === f.id) setSelectedFileId('all');
                        }}
                        aria-label={`Rimuovi ${f.fileName}`}
                        className="pr-2 pl-0.5 py-1 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Quick Filter & Action Toolbar */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md px-2.5 py-1.5 flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[130px] md:flex-initial md:w-52">
                <Search
                  className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cerca nel CSV..."
                  aria-label="Cerca squadra o campionato nel CSV"
                  className="w-full h-8 pl-7 pr-7 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded focus:bg-white dark:focus:bg-slate-900 focus:border-blue-600 dark:focus:border-blue-500 focus:outline-none transition-colors"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Cancella ricerca"
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {!isGenericMode && (
                <>
                  <button
                    type="button"
                    aria-pressed={onlyAhShift}
                    onClick={() => setOnlyAhShift((prev) => !prev)}
                    className={`px-2.5 h-8 text-xs font-semibold rounded border transition-colors whitespace-nowrap cursor-pointer ${
                      onlyAhShift
                        ? 'bg-emerald-700 dark:bg-emerald-600 border-emerald-700 text-white'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    Shift AH ({kpiStats.ahShift})
                  </button>

                  <button
                    type="button"
                    aria-pressed={onlyStrongDiff}
                    onClick={() => setOnlyStrongDiff((prev) => !prev)}
                    className={`px-2.5 h-8 text-xs font-semibold rounded border transition-colors whitespace-nowrap cursor-pointer ${
                      onlyStrongDiff
                        ? 'bg-blue-700 dark:bg-blue-600 border-blue-700 text-white'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    |Δ PPG|≥1 ({kpiStats.strongDiff})
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      onPPGModeChange(ppgMode === 'overall' ? 'split' : 'overall')
                    }
                    title="Cambia base di calcolo PPG per filtro Δ"
                    className="px-2.5 h-8 text-xs font-semibold rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap cursor-pointer"
                  >
                    {ppgMode === 'overall' ? 'PPG: Overall' : 'PPG: U5 C/A'}
                  </button>

                  <button
                    type="button"
                    aria-pressed={groupByLeague}
                    onClick={() => setGroupByLeague((prev) => !prev)}
                    className={`hidden sm:inline-flex items-center px-2.5 h-8 text-xs font-semibold rounded border transition-colors whitespace-nowrap cursor-pointer ${
                      groupByLeague
                        ? 'bg-blue-50 dark:bg-blue-950/60 border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    Leghe: {groupByLeague ? 'Sì' : 'No'}
                  </button>

                  <button
                    type="button"
                    aria-pressed={hideResults}
                    onClick={onToggleHideResults}
                    className={`inline-flex items-center gap-1.5 px-2.5 h-8 text-xs font-semibold rounded border transition-colors whitespace-nowrap cursor-pointer ${
                      hideResults
                        ? 'bg-amber-600 border-amber-600 text-white hover:bg-amber-700'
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
                </>
              )}

              <div className="flex items-center gap-1.5 ml-auto shrink-0">
                <button
                  type="button"
                  onClick={triggerFilePicker}
                  className="inline-flex items-center gap-1.5 px-2.5 h-8 text-xs font-semibold text-white bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-500 rounded transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Carica CSV</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onClearAll();
                    setSelectedFileId('all');
                    setSelectedMatch(null);
                    setParseError(null);
                    handleResetFilters();
                  }}
                  title="Svuota tutti i CSV caricati"
                  className="inline-flex items-center gap-1 px-2.5 h-8 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-rose-50 dark:hover:bg-rose-950/40 hover:text-rose-700 dark:hover:text-rose-300 hover:border-rose-200 dark:hover:border-rose-800 rounded transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Svuota</span>
                </button>
              </div>
            </div>
          </div>

          {parseError && (
            <div className="px-3 py-2 bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 rounded-md text-xs text-rose-800 dark:text-rose-200">
              {parseError}
            </div>
          )}

          {isGenericMode ? (
            /* Generic CSV Fallback Table */
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                      {activeFiles[0].genericHeaders.map((h, i) => (
                        <th key={i} className="py-2 px-2.5 whitespace-nowrap">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 font-mono tabular-nums">
                    {genericFilteredRows.slice(0, visibleLimit).map((row, rIdx) => (
                      <tr
                        key={rIdx}
                        className="hover:bg-slate-50 dark:hover:bg-slate-800/60"
                      >
                        {activeFiles[0].genericHeaders.map((_, cIdx) => (
                          <td
                            key={cIdx}
                            className="py-1.5 px-2.5 whitespace-nowrap text-slate-800 dark:text-slate-200"
                          >
                            {row[cIdx] ?? ''}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <MatchesTable
              matches={filteredMatches}
              isLoading={false}
              ppgMode={ppgMode}
              groupByLeague={groupByLeague && sortField === 'league'}
              sortField={sortField}
              sortDirection={sortDirection}
              onSort={handleSort}
              favorites={favorites}
              onToggleFavorite={onToggleFavorite}
              selectedMatchId={selectedMatch?.id ?? null}
              onSelectMatch={(m) => setSelectedMatch(m)}
              onResetFilters={handleResetFilters}
              noLeaguesSelected={false}
              onRestoreTopLeagues={handleResetFilters}
              hiddenSearchMatchesCount={0}
              onShowAllLeaguesForSearch={handleResetFilters}
              visibleLimit={visibleLimit}
              onLoadMore={() => setVisibleLimit((prev) => prev + 250)}
              hideResults={hideResults}
            />
          )}

          <MatchDetailDrawer
            match={selectedMatch}
            initialPPGMode={ppgMode}
            isFavorite={selectedMatch ? favorites.has(selectedMatch.id) : false}
            onToggleFavorite={onToggleFavorite}
            onClose={handleCloseDrawer}
            hideResults={hideResults}
          />
        </>
      )}
    </main>
  );
}
