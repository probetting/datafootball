import { Fragment } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronRight, Star } from 'lucide-react';
import type {
  AsianHandicapOdds,
  MatchItem,
  PPGMode,
  SortDirection,
  SortField,
} from '../types/match';
import {
  describeSpreadShift,
  formatAsianLine,
  formatOdd,
  formatPPG,
  getAllMatchPPGs,
  isValueMatch,
} from '../utils/analytics';

interface MatchesTableProps {
  matches: MatchItem[];
  isLoading: boolean;
  ppgMode: PPGMode;
  groupByLeague: boolean;
  sortField: SortField;
  sortDirection: SortDirection;
  onSort: (field: SortField) => void;
  favorites: Set<string>;
  onToggleFavorite: (matchId: string) => void;
  selectedMatchId: string | null;
  onSelectMatch: (match: MatchItem) => void;
  onResetFilters: () => void;
  noLeaguesSelected: boolean;
  onRestoreTopLeagues: () => void;
  hiddenSearchMatchesCount: number;
  hiddenByLeagueFilterOnly?: boolean;
  onShowAllLeaguesForSearch: () => void;
  visibleLimit: number;
  onLoadMore: () => void;
  hideResults?: boolean;
  isFavoritesEmpty?: boolean;
  onShowAllMatches?: () => void;
}

function PPGValue({
  val,
  hydrated,
}: {
  val: number | null;
  hydrated: boolean;
}) {
  if (!hydrated) {
    return <span className="text-slate-300 dark:text-slate-600">··</span>;
  }
  if (val === null) {
    return <span className="text-slate-300 dark:text-slate-600">—</span>;
  }
  const color =
    val >= 2.0
      ? 'text-emerald-700 dark:text-emerald-400 font-bold'
      : val >= 1.2
        ? 'text-slate-800 dark:text-slate-200 font-medium'
        : 'text-rose-700 dark:text-rose-400 font-medium';
  return <span className={color}>{formatPPG(val)}</span>;
}

function OddValue({
  value,
  opening,
  highlight,
}: {
  value: number | null | undefined;
  opening?: number | null;
  highlight?: boolean;
}) {
  if (value === null || value === undefined) {
    return <span className="text-slate-300 dark:text-slate-600">—</span>;
  }

  let trendSymbol = '';
  let trendClass = '';
  if (typeof opening === 'number' && Math.abs(value - opening) >= 0.05) {
    if (value < opening) {
      trendSymbol = '↓';
      trendClass = 'text-emerald-600 dark:text-emerald-400';
    } else {
      trendSymbol = '↑';
      trendClass = 'text-rose-500 dark:text-rose-400';
    }
  }

  return (
    <span
      className={`inline-flex items-center justify-end gap-0.5 ${
        highlight
          ? 'text-blue-700 dark:text-blue-400 font-bold'
          : 'text-slate-800 dark:text-slate-200 font-medium'
      }`}
    >
      <span>{formatOdd(value)}</span>
      {trendSymbol && (
        <span className={`text-[9px] leading-none ${trendClass}`} aria-hidden="true">
          {trendSymbol}
        </span>
      )}
    </span>
  );
}

function AsianOpenCell({
  ah,
  hydrated,
}: {
  ah: AsianHandicapOdds | null;
  hydrated: boolean;
}) {
  if (!ah && !hydrated) {
    return <span className="font-mono text-[11px] text-slate-300 dark:text-slate-600">··</span>;
  }
  if (!ah) {
    return <span className="font-mono text-[11px] text-slate-300 dark:text-slate-600">—</span>;
  }

  return (
    <div className="font-mono tabular-nums text-right leading-tight">
      <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
        {formatAsianLine(ah.openLine)}
      </div>
      <div className="text-[10px] text-slate-400 dark:text-slate-500 whitespace-nowrap">
        {formatOdd(ah.openHome)}·{formatOdd(ah.openAway)}
      </div>
    </div>
  );
}

function AsianCloseCell({
  ah,
  hydrated,
}: {
  ah: AsianHandicapOdds | null;
  hydrated: boolean;
}) {
  if (!ah && !hydrated) {
    return <span className="font-mono text-[11px] text-slate-300 dark:text-slate-600">··</span>;
  }
  if (!ah) {
    return <span className="font-mono text-[11px] text-slate-300 dark:text-slate-600">—</span>;
  }

  const shift = describeSpreadShift(ah);

  const boxStyle = !shift.shifted
    ? ''
    : shift.direction === 'inverted'
      ? 'bg-amber-50/90 dark:bg-amber-950/60 px-1.5 py-0.5 rounded border border-amber-200 dark:border-amber-800/80'
      : shift.direction === 'home'
        ? 'bg-emerald-50/80 dark:bg-emerald-950/60 px-1.5 py-0.5 rounded border border-emerald-200 dark:border-emerald-800/80'
        : 'bg-blue-50/80 dark:bg-blue-950/60 px-1.5 py-0.5 rounded border border-blue-200 dark:border-blue-800/80';

  const lineTextColor = !shift.shifted
    ? 'text-slate-900 dark:text-slate-100 font-semibold'
    : shift.direction === 'inverted'
      ? 'text-amber-800 dark:text-amber-300 font-bold'
      : shift.direction === 'home'
        ? 'text-emerald-800 dark:text-emerald-300 font-bold'
        : 'text-blue-800 dark:text-blue-300 font-bold';

  return (
    <div
      className={`inline-block font-mono tabular-nums text-right leading-tight ${boxStyle}`}
      title={shift.detailLabel}
    >
      <div className={`text-[11px] ${lineTextColor} whitespace-nowrap`}>
        {shift.shifted
          ? `${formatAsianLine(ah.openLine)}→${formatAsianLine(ah.closeLine)}`
          : formatAsianLine(ah.closeLine)}
      </div>
      <div className="text-[10px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
        {formatOdd(ah.closeHome)}·{formatOdd(ah.closeAway)}
      </div>
    </div>
  );
}

export function MatchesTable({
  matches,
  isLoading,
  ppgMode,
  groupByLeague,
  sortField,
  sortDirection,
  onSort,
  favorites,
  onToggleFavorite,
  selectedMatchId,
  onSelectMatch,
  onResetFilters,
  noLeaguesSelected,
  onRestoreTopLeagues,
  hiddenSearchMatchesCount,
  hiddenByLeagueFilterOnly = false,
  onShowAllLeaguesForSearch,
  visibleLimit,
  onLoadMore,
  hideResults = false,
  isFavoritesEmpty = false,
  onShowAllMatches,
}: MatchesTableProps) {
  const renderSortIcon = (field: SortField) => {
    if (sortField !== field) {
      return (
        <ArrowUpDown className="w-2.5 h-2.5 text-slate-300 dark:text-slate-600 group-hover:text-slate-500 dark:group-hover:text-slate-400 shrink-0" />
      );
    }
    return sortDirection === 'asc' ? (
      <ArrowUp className="w-2.5 h-2.5 text-blue-600 dark:text-blue-400 shrink-0" />
    ) : (
      <ArrowDown className="w-2.5 h-2.5 text-blue-600 dark:text-blue-400 shrink-0" />
    );
  };

  if (isLoading) {
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md overflow-hidden transition-colors">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[820px]">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                <th className="py-2 pl-2.5 pr-1 w-7" />
                <th className="py-2 px-1.5 w-13">Ora</th>
                <th className="py-2 px-2">Partita</th>
                <th className="py-2 px-1.5 text-right w-14">PPG C</th>
                <th className="py-2 px-1.5 text-right w-14">PPG O</th>
                <th className="py-2 px-1.5 text-right w-15">U5 Casa</th>
                <th className="py-2 px-1.5 text-right w-15">U5 Away</th>
                <th className="py-2 px-1.5 text-right w-12">1</th>
                <th className="py-2 px-1.5 text-right w-12">X</th>
                <th className="py-2 px-1.5 text-right w-12">2</th>
                <th className="py-2 px-2 text-right w-21">AH Ap.</th>
                <th className="py-2 pl-2 pr-3 text-right w-27">AH Ch.</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {Array.from({ length: 12 }).map((_, i) => (
                <tr key={i} className="h-9 animate-pulse">
                  <td colSpan={12} className="py-1.5 px-3">
                    <div className="h-3 bg-slate-100 dark:bg-slate-800 rounded w-full" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  if (noLeaguesSelected) {
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md py-12 px-4 text-center transition-colors">
        <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 mb-1">
          Nessun campionato spuntato
        </h3>
        <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto mb-4">
          Seleziona i campionati dalla colonna di sinistra oppure carica il preset principale.
        </p>
        <button
          type="button"
          onClick={onRestoreTopLeagues}
          className="px-3.5 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-500 rounded transition-colors cursor-pointer"
        >
          Attiva Preset Top Campionati
        </button>
      </div>
    );
  }

  if (matches.length === 0) {
    return (
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md py-12 px-4 text-center space-y-3 transition-colors">
        <div>
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 mb-1">
            {isFavoritesEmpty
              ? 'Nessuna partita nei preferiti per questa data'
              : hiddenByLeagueFilterOnly
                ? 'Nessuna partita nei campionati spuntati oggi'
                : 'Nessuna partita corrisponde ai filtri'}
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            {isFavoritesEmpty
              ? 'Tocca la stella (★) su una partita nel tab Partite per aggiungerla ai preferiti.'
              : hiddenSearchMatchesCount > 0
                ? `Trovate ${hiddenSearchMatchesCount} partite in campionati attualmente non spuntati.`
                : hiddenByLeagueFilterOnly
                  ? 'I campionati attualmente spuntati non hanno gare in programma in questa data.'
                  : 'Aggiungi altri campionati a sinistra oppure azzera i filtri.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-2">
          {isFavoritesEmpty && onShowAllMatches ? (
            <button
              type="button"
              onClick={onShowAllMatches}
              className="px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 dark:bg-blue-600 dark:hover:bg-blue-500 rounded transition-colors cursor-pointer"
            >
              Torna a tutte le partite
            </button>
          ) : (
            <>
              {(hiddenSearchMatchesCount > 0 || hiddenByLeagueFilterOnly) && (
                <button
                  type="button"
                  onClick={onShowAllLeaguesForSearch}
                  className="px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 dark:bg-blue-600 dark:hover:bg-blue-500 rounded transition-colors cursor-pointer"
                >
                  {hiddenSearchMatchesCount > 0
                    ? `Mostra ${hiddenSearchMatchesCount} match fuori filtro leghe`
                    : 'Mostra tutti i campionati di oggi'}
                </button>
              )}
              <button
                type="button"
                onClick={onResetFilters}
                className="px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded transition-colors cursor-pointer"
              >
                Azzera filtri
              </button>
            </>
          )}
        </div>
      </div>
    );
  }

  const displayedMatches = matches.slice(0, visibleLimit);
  const hasMore = matches.length > visibleLimit;

  let lastLeagueKey = '';

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-md overflow-hidden transition-colors">
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse min-w-[820px]">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-[11px] font-semibold text-slate-600 dark:text-slate-400 select-none">
              <th className="py-1.5 pl-2 pr-0.5 w-7" aria-label="Preferiti" />
              <th className="py-1.5 px-1.5 w-13">
                <button
                  type="button"
                  onClick={() => onSort('kickoff')}
                  className="group inline-flex items-center gap-0.5 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer whitespace-nowrap"
                >
                  <span>Ora</span>
                  {renderSortIcon('kickoff')}
                </button>
              </th>
              <th className="py-1.5 px-2">
                <button
                  type="button"
                  onClick={() => onSort('league')}
                  className="group inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer whitespace-nowrap"
                >
                  <span>Partita</span>
                  {renderSortIcon('league')}
                </button>
              </th>

              {/* Overall U5 PPG Columns (Clean: No Delta Column) */}
              <th
                className="py-1.5 px-1.5 text-right w-14 border-l border-slate-200/80 dark:border-slate-800"
                title="PPG Generale ultime 5 partite Squadra Casa"
              >
                <button
                  type="button"
                  onClick={() => onSort('homeOverallPPG')}
                  className="group inline-flex items-center justify-end gap-0.5 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer whitespace-nowrap ml-auto"
                >
                  <span>PPG C</span>
                  {renderSortIcon('homeOverallPPG')}
                </button>
              </th>
              <th
                className="py-1.5 px-1.5 text-right w-14"
                title="PPG Generale ultime 5 partite Squadra Ospite"
              >
                <button
                  type="button"
                  onClick={() => onSort('awayOverallPPG')}
                  className="group inline-flex items-center justify-end gap-0.5 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer whitespace-nowrap ml-auto"
                >
                  <span>PPG O</span>
                  {renderSortIcon('awayOverallPPG')}
                </button>
              </th>

              {/* Venue Split U5 Casa-Casa & U5 Away-Away PPG Columns (Clean: No Delta Column) */}
              <th
                className="py-1.5 px-1.5 text-right w-16 border-l border-slate-200/80 dark:border-slate-800 bg-slate-100/50 dark:bg-slate-900/80"
                title="PPG Ultime 5 in CASA della squadra di casa"
              >
                <button
                  type="button"
                  onClick={() => onSort('homeSplitPPG')}
                  className="group inline-flex items-center justify-end gap-0.5 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer whitespace-nowrap ml-auto"
                >
                  <span>U5 Casa</span>
                  {renderSortIcon('homeSplitPPG')}
                </button>
              </th>
              <th
                className="py-1.5 px-1.5 text-right w-16 bg-slate-100/50 dark:bg-slate-900/80"
                title="PPG Ultime 5 in TRASFERTA della squadra ospite"
              >
                <button
                  type="button"
                  onClick={() => onSort('awaySplitPPG')}
                  className="group inline-flex items-center justify-end gap-0.5 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer whitespace-nowrap ml-auto"
                >
                  <span>U5 Away</span>
                  {renderSortIcon('awaySplitPPG')}
                </button>
              </th>

              {/* 1X2 Odds */}
              <th className="py-1.5 px-1.5 text-right w-12 border-l border-slate-200/80 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => onSort('odd1')}
                  className="group inline-flex items-center justify-end gap-0.5 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer ml-auto"
                >
                  <span>1</span>
                  {renderSortIcon('odd1')}
                </button>
              </th>
              <th className="py-1.5 px-1.5 text-right w-12">
                <button
                  type="button"
                  onClick={() => onSort('oddX')}
                  className="group inline-flex items-center justify-end gap-0.5 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer ml-auto"
                >
                  <span>X</span>
                  {renderSortIcon('oddX')}
                </button>
              </th>
              <th className="py-1.5 px-1.5 text-right w-12">
                <button
                  type="button"
                  onClick={() => onSort('odd2')}
                  className="group inline-flex items-center justify-end gap-0.5 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer ml-auto"
                >
                  <span>2</span>
                  {renderSortIcon('odd2')}
                </button>
              </th>

              {/* Asian Handicap Open & Close — ScoreTrend */}
              <th className="py-1.5 px-2 text-right w-21 border-l border-slate-200/80 dark:border-slate-800">
                <span
                  className="whitespace-nowrap"
                  title="Asian Handicap Apertura (ScoreTrend)"
                >
                  AH Ap.
                </span>
              </th>
              <th className="py-1.5 px-2 text-right w-27">
                <button
                  type="button"
                  onClick={() => onSort('ahShift')}
                  title="Ordina per variazione spread Asian Handicap (ScoreTrend)"
                  className="group inline-flex items-center justify-end gap-0.5 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer whitespace-nowrap ml-auto"
                >
                  <span>AH Ch./Δ</span>
                  {renderSortIcon('ahShift')}
                </button>
              </th>
              <th className="py-1.5 pl-0.5 pr-2 w-5" aria-label="Scheda match" />
            </tr>
          </thead>

          <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
            {displayedMatches.map((match) => {
              const groupKey = match.leagueKey;
              const showGroupHeader = groupByLeague && groupKey !== lastLeagueKey;
              lastLeagueKey = groupKey;

              const ppgs = getAllMatchPPGs(match);
              const valCheck = isValueMatch(match, ppgMode);
              const isFav = favorites.has(match.id);
              const isSelected = selectedMatchId === match.id;

              return (
                <Fragment key={match.id}>
                  {showGroupHeader && (
                    <tr className="bg-slate-50/95 dark:bg-slate-950/90 border-y border-slate-200/90 dark:border-slate-800">
                      <td colSpan={13} className="py-1 px-3">
                        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                          <span>{match.country}</span>
                          <span
                            className="text-slate-400 dark:text-slate-600"
                            aria-hidden="true"
                          >
                            ·
                          </span>
                          <span>{match.leagueName}</span>
                        </div>
                      </td>
                    </tr>
                  )}

                  <tr
                    onClick={() => onSelectMatch(match)}
                    className={`group transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-blue-50/60 dark:bg-blue-950/40'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    {/* Favorite Star */}
                    <td
                      className="py-1.5 pl-2 pr-0.5 align-middle"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleFavorite(match.id);
                      }}
                    >
                      <button
                        type="button"
                        aria-label={
                          isFav ? 'Rimuovi dai preferiti' : 'Aggiungi ai preferiti'
                        }
                        className={`p-0.5 rounded transition-colors cursor-pointer ${
                          isFav
                            ? 'text-amber-500 dark:text-amber-400 hover:text-amber-600'
                            : 'text-slate-300 dark:text-slate-600 hover:text-slate-500 dark:hover:text-slate-400'
                        }`}
                      >
                        <Star
                          className="w-3.5 h-3.5"
                          fill={isFav ? 'currentColor' : 'none'}
                        />
                      </button>
                    </td>

                    {/* Kickoff & Status */}
                    <td className="py-1.5 px-1.5 align-middle font-mono tabular-nums text-[11px] leading-tight">
                      <div className="font-medium text-slate-900 dark:text-slate-100">
                        {match.kickoffTime}
                      </div>
                      {!hideResults && match.status === 'live' && (
                        <div className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-400">
                          {match.statusDetail || 'Live'}
                        </div>
                      )}
                      {!hideResults && match.status === 'finished' && (
                        <div className="text-[10px] text-slate-400 dark:text-slate-500">
                          FT
                        </div>
                      )}
                      {!hideResults && match.status === 'postponed' && (
                        <div className="text-[10px] text-amber-700 dark:text-amber-400">
                          Rinv.
                        </div>
                      )}
                    </td>

                    {/* Compact Matchup */}
                    <td className="py-1.5 px-2 align-middle min-w-[180px] max-w-[260px]">
                      {!groupByLeague && (
                        <div className="flex items-center gap-1 text-[10px] text-slate-400 dark:text-slate-500 truncate leading-none mb-0.5">
                          <span className="truncate">{match.country}</span>
                          <span>·</span>
                          <span className="truncate">{match.leagueName}</span>
                        </div>
                      )}
                      <div className="flex items-center justify-between gap-2 leading-snug">
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {match.homeTeam}
                          </div>
                          <div className="text-xs font-medium text-slate-700 dark:text-slate-300 truncate">
                            {match.awayTeam}
                          </div>
                        </div>

                        {!hideResults &&
                          (match.homeScore !== null || match.awayScore !== null) && (
                            <div className="font-mono tabular-nums text-xs font-bold text-right shrink-0 leading-snug">
                              <div
                                className={
                                  match.status === 'live'
                                    ? 'text-emerald-700 dark:text-emerald-400'
                                    : 'text-slate-900 dark:text-slate-100'
                                }
                              >
                                {match.homeScore ?? 0}
                              </div>
                              <div
                                className={
                                  match.status === 'live'
                                    ? 'text-emerald-700 dark:text-emerald-400'
                                    : 'text-slate-700 dark:text-slate-300'
                                }
                              >
                                {match.awayScore ?? 0}
                              </div>
                            </div>
                          )}
                      </div>
                    </td>

                    {/* Overall U5 PPG: Home & Away */}
                    <td className="py-1.5 px-1.5 align-middle text-right font-mono tabular-nums border-l border-slate-100 dark:border-slate-800/80">
                      <PPGValue
                        val={ppgs.homeOverallPPG}
                        hydrated={match.hydrated}
                      />
                    </td>
                    <td className="py-1.5 px-1.5 align-middle text-right font-mono tabular-nums">
                      <PPGValue
                        val={ppgs.awayOverallPPG}
                        hydrated={match.hydrated}
                      />
                    </td>

                    {/* Split U5 Casa (Home-Home) & U5 Away (Away-Away) */}
                    <td className="py-1.5 px-1.5 align-middle text-right font-mono tabular-nums border-l border-slate-100 dark:border-slate-800/80 bg-slate-50/45 dark:bg-slate-950/45">
                      <PPGValue
                        val={ppgs.homeSplitPPG}
                        hydrated={match.hydrated}
                      />
                    </td>
                    <td className="py-1.5 px-1.5 align-middle text-right font-mono tabular-nums bg-slate-50/45 dark:bg-slate-950/45">
                      <PPGValue
                        val={ppgs.awaySplitPPG}
                        hydrated={match.hydrated}
                      />
                    </td>

                    {/* Odds 1 · X · 2 */}
                    <td className="py-1.5 px-1.5 align-middle text-right font-mono tabular-nums border-l border-slate-100 dark:border-slate-800/80">
                      {match.hydrated || match.odds ? (
                        <OddValue
                          value={match.odds?.odd1}
                          opening={match.odds?.open1}
                          highlight={valCheck.lean === '1'}
                        />
                      ) : (
                        <span className="text-slate-300 dark:text-slate-600">··</span>
                      )}
                    </td>
                    <td className="py-1.5 px-1.5 align-middle text-right font-mono tabular-nums">
                      {match.hydrated || match.odds ? (
                        <OddValue
                          value={match.odds?.oddX}
                          opening={match.odds?.openX}
                        />
                      ) : (
                        <span className="text-slate-300 dark:text-slate-600">··</span>
                      )}
                    </td>
                    <td className="py-1.5 px-1.5 align-middle text-right font-mono tabular-nums">
                      {match.hydrated || match.odds ? (
                        <OddValue
                          value={match.odds?.odd2}
                          opening={match.odds?.open2}
                          highlight={valCheck.lean === '2'}
                        />
                      ) : (
                        <span className="text-slate-300 dark:text-slate-600">··</span>
                      )}
                    </td>

                    {/* Asian Handicap Opening */}
                    <td className="py-1.5 px-2 align-middle text-right border-l border-slate-100 dark:border-slate-800/80">
                      <AsianOpenCell
                        ah={match.asianOdds}
                        hydrated={match.hydrated}
                      />
                    </td>

                    {/* Asian Handicap Closing & Spread Shift */}
                    <td className="py-1.5 px-2 align-middle text-right">
                      <AsianCloseCell
                        ah={match.asianOdds}
                        hydrated={match.hydrated}
                      />
                    </td>

                    {/* Inspect Chevron */}
                    <td className="py-1.5 pl-0.5 pr-2 align-middle text-right">
                      <ChevronRight className="w-3.5 h-3.5 text-slate-300 dark:text-slate-600 group-hover:text-slate-600 dark:group-hover:text-slate-300 transition-colors inline-block" />
                    </td>
                  </tr>
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>

      {hasMore && (
        <div className="px-3 py-2 bg-slate-50 dark:bg-slate-950 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            Visualizzate {displayedMatches.length} di {matches.length} partite
          </span>
          <button
            type="button"
            onClick={onLoadMore}
            className="px-3 py-1 text-xs font-semibold text-slate-900 dark:text-slate-100 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded transition-colors cursor-pointer"
          >
            Mostra altre ({Math.min(80, matches.length - visibleLimit)})
          </button>
        </div>
      )}
    </div>
  );
}
