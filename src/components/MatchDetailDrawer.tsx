import { useEffect, useState } from 'react';
import { X, Star } from 'lucide-react';
import type {
  MatchItem,
  PPGMode,
  PastMatchRecord,
  TeamFormSummary,
} from '../types/match';
import {
  describeSpreadShift,
  formatAsianLine,
  formatOdd,
  formatPPG,
  getAllMatchPPGs,
  getMatchPPGs,
} from '../utils/analytics';

interface MatchDetailDrawerProps {
  match: MatchItem | null;
  initialPPGMode: PPGMode;
  isFavorite: boolean;
  onToggleFavorite: (matchId: string) => void;
  onClose: () => void;
  hideResults?: boolean;
}

function PastMatchesList({
  title,
  subtitle,
  summary,
  hydrated,
}: {
  title: string;
  subtitle: string;
  summary: TeamFormSummary | null;
  hydrated: boolean;
}) {
  return (
    <section className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <div>
          <h4 className="font-display text-xs font-semibold text-slate-900 dark:text-slate-100">
            {title}
          </h4>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">{subtitle}</p>
        </div>
        {summary && summary.ppg !== null && (
          <div className="text-right font-mono tabular-nums">
            <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
              {formatPPG(summary.ppg)} PPG
            </span>
            <span className="text-[11px] text-slate-500 dark:text-slate-400 ml-1.5">
              ({summary.points} pt · {summary.goalsFor}GF/{summary.goalsAgainst}GS)
            </span>
          </div>
        )}
      </div>

      {!hydrated ? (
        <div className="py-5 text-center text-xs text-slate-400 dark:text-slate-500 border border-slate-200 dark:border-slate-800 rounded-lg">
          Recupero storico ultime 5 partite da Flashscore...
        </div>
      ) : !summary || summary.recentMatches.length === 0 ? (
        <div className="py-4 text-center text-xs text-slate-400 dark:text-slate-500 border border-slate-200 dark:border-slate-800 rounded-lg">
          Storico recente non disponibile per questa selezione.
        </div>
      ) : (
        <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden bg-white dark:bg-slate-900">
          <table className="w-full text-left border-collapse text-xs">
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {summary.recentMatches.map((rec: PastMatchRecord) => (
                <tr key={rec.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/60">
                  <td className="py-1.5 pl-3 pr-2 font-mono tabular-nums text-[11px] text-slate-400 dark:text-slate-500 w-16 whitespace-nowrap">
                    {rec.dateFormatted}
                  </td>
                  <td className="py-1.5 px-2 min-w-0">
                    <div className="text-slate-700 dark:text-slate-300 truncate">
                      <span
                        className={
                          rec.venue === 'home'
                            ? 'font-semibold text-slate-900 dark:text-slate-100'
                            : ''
                        }
                      >
                        {rec.homeTeam}
                      </span>
                      <span className="text-slate-400 dark:text-slate-500 mx-1">–</span>
                      <span
                        className={
                          rec.venue === 'away'
                            ? 'font-semibold text-slate-900 dark:text-slate-100'
                            : ''
                        }
                      >
                        {rec.awayTeam}
                      </span>
                    </div>
                    {rec.competition && (
                      <div className="text-[10px] text-slate-400 dark:text-slate-500 truncate">
                        {rec.competition} ·{' '}
                        {rec.venue === 'home'
                          ? 'Casa'
                          : rec.venue === 'away'
                            ? 'Trasferta'
                            : 'Neutro'}
                      </div>
                    )}
                  </td>
                  <td className="py-1.5 pl-2 pr-3 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 w-16 whitespace-nowrap">
                    {rec.score}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export function MatchDetailDrawer({
  match,
  initialPPGMode,
  isFavorite,
  onToggleFavorite,
  onClose,
  hideResults = false,
}: MatchDetailDrawerProps) {
  const [drawerMode, setDrawerMode] = useState<PPGMode>(initialPPGMode);

  useEffect(() => {
    setDrawerMode(initialPPGMode);
  }, [initialPPGMode, match?.id]);

  useEffect(() => {
    if (!match) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [match, onClose]);

  if (!match) return null;

  const { homeForm, awayForm } = getMatchPPGs(match, drawerMode);
  const allPPGs = getAllMatchPPGs(match);

  const combinedAvgGoals =
    homeForm?.avgTotalGoals !== null &&
    homeForm?.avgTotalGoals !== undefined &&
    awayForm?.avgTotalGoals !== null &&
    awayForm?.avgTotalGoals !== undefined
      ? Number(((homeForm.avgTotalGoals + awayForm.avgTotalGoals) / 2).toFixed(2))
      : null;

  const odds = match.odds;
  let prob1: number | null = null;
  let probX: number | null = null;
  let prob2: number | null = null;
  if (odds?.odd1 && odds?.oddX && odds?.odd2) {
    const invSum = 1 / odds.odd1 + 1 / odds.oddX + 1 / odds.odd2;
    prob1 = Math.round(((1 / odds.odd1) / invSum) * 100);
    probX = Math.round(((1 / odds.oddX) / invSum) * 100);
    prob2 = Math.max(0, 100 - prob1 - probX);
  }

  const ah = match.asianOdds;
  const ahShift = describeSpreadShift(ah);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-0 sm:items-stretch sm:justify-end"
      role="dialog"
      aria-modal="true"
      aria-labelledby="drawer-match-title"
    >
      <div
        className="fixed inset-0 bg-slate-900/55 dark:bg-black/70 sm:bg-slate-900/40 sm:dark:bg-black/65 transition-opacity"
        onClick={onClose}
        aria-hidden="true"
      />

      <div className="relative z-10 w-full max-w-[calc(100vw-1.5rem)] max-h-[88dvh] sm:max-w-xl sm:h-full sm:max-h-none bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 sm:border-y-0 sm:border-r-0 sm:border-l sm:dark:border-slate-800 rounded-xl sm:rounded-none shadow-2xl sm:shadow-xl flex flex-col overflow-hidden transition-colors">
        {/* Drawer Header */}
        <div className="flex items-start justify-between gap-3 px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 mb-0.5">
              <span>{match.country}</span>
              <span aria-hidden="true">·</span>
              <span>{match.leagueName}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{match.kickoffTime}</span>
            </div>
            <h3
              id="drawer-match-title"
              className="font-display text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100 leading-snug"
            >
              <span>{match.homeTeam}</span>
              {match.homeRank !== null && (
                <span
                  className="ml-1.5 font-mono tabular-nums text-sm font-bold text-blue-700 dark:text-blue-400"
                  title="Posizione in classifica"
                >
                  {match.homeRank}
                </span>
              )}
              <span className="text-slate-400 dark:text-slate-500 font-normal mx-2">vs</span>
              <span>{match.awayTeam}</span>
              {match.awayRank !== null && (
                <span
                  className="ml-1.5 font-mono tabular-nums text-sm font-bold text-blue-700 dark:text-blue-400"
                  title="Posizione in classifica"
                >
                  {match.awayRank}
                </span>
              )}
            </h3>
            {hideResults ? (
              <p className="mt-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-400">
                Modalità Backtest · Risultato nascosto
              </p>
            ) : (
              (match.homeScore !== null || match.awayScore !== null) && (
                <p className="mt-0.5 font-mono tabular-nums text-xs font-bold text-slate-800 dark:text-slate-200">
                  Punteggio: {match.homeScore ?? 0} – {match.awayScore ?? 0}{' '}
                  {match.statusDetail ? `(${match.statusDetail})` : ''}
                </p>
              )
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => onToggleFavorite(match.id)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                isFavorite
                  ? 'border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Star
                className="w-3.5 h-3.5"
                fill={isFavorite ? 'currentColor' : 'none'}
              />
              <span>{isFavorite ? 'Salvata' : 'Salva'}</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Chiudi pannello dettagli"
              className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Drawer Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-4 space-y-5">
          {/* Standings Rank (Pure Numbers) + All PPGs (Overall & U5 Casa / U5 Away) */}
          <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden divide-y divide-slate-200 dark:divide-slate-800 bg-white dark:bg-slate-900">
            <div className="grid grid-cols-3 divide-x divide-slate-200 dark:divide-slate-800 text-center">
              <div className="p-2.5">
                <div className="text-[11px] text-slate-500 dark:text-slate-400 mb-0.5">
                  Pos. Casa
                </div>
                <div className="font-mono tabular-nums text-base font-bold text-slate-900 dark:text-slate-100">
                  {match.homeRank !== null ? match.homeRank : '—'}
                </div>
              </div>
              <div className="p-2.5">
                <div className="text-[11px] text-slate-500 dark:text-slate-400 mb-0.5">
                  Pos. Ospite
                </div>
                <div className="font-mono tabular-nums text-base font-bold text-slate-900 dark:text-slate-100">
                  {match.awayRank !== null ? match.awayRank : '—'}
                </div>
              </div>
              <div className="p-2.5">
                <div className="text-[11px] text-slate-500 dark:text-slate-400 mb-0.5">
                  Gol/Gara (5G)
                </div>
                <div className="font-mono tabular-nums text-base font-bold text-slate-900 dark:text-slate-100">
                  {combinedAvgGoals !== null ? combinedAvgGoals.toFixed(2) : '—'}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-4 divide-x divide-slate-200 dark:divide-slate-800 text-center bg-slate-50/60 dark:bg-slate-950/60">
              <div className="p-2">
                <div className="text-[10px] text-slate-500 dark:text-slate-400">
                  PPG Casa Gen
                </div>
                <div className="font-mono tabular-nums text-xs font-bold text-slate-900 dark:text-slate-100 mt-0.5">
                  {formatPPG(allPPGs.homeOverallPPG)}
                </div>
              </div>
              <div className="p-2">
                <div className="text-[10px] text-slate-500 dark:text-slate-400">
                  PPG Ospite Gen
                </div>
                <div className="font-mono tabular-nums text-xs font-bold text-slate-900 dark:text-slate-100 mt-0.5">
                  {formatPPG(allPPGs.awayOverallPPG)}
                </div>
              </div>
              <div className="p-2">
                <div className="text-[10px] text-slate-500 dark:text-slate-400">
                  U5 Casa (Casa)
                </div>
                <div className="font-mono tabular-nums text-xs font-bold text-slate-900 dark:text-slate-100 mt-0.5">
                  {formatPPG(allPPGs.homeSplitPPG)}
                </div>
              </div>
              <div className="p-2">
                <div className="text-[10px] text-slate-500 dark:text-slate-400">
                  U5 Away (Osp.)
                </div>
                <div className="font-mono tabular-nums text-xs font-bold text-slate-900 dark:text-slate-100 mt-0.5">
                  {formatPPG(allPPGs.awaySplitPPG)}
                </div>
              </div>
            </div>
          </div>

          {/* Asian Handicap Apertura & Chiusura Section */}
          <section className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h4 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Asian Handicap — Apertura vs Chiusura
              </h4>
              {ah?.bookmaker && (
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  {ah.bookmaker}
                </span>
              )}
            </div>

            {ah ? (
              <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden divide-y divide-slate-200 dark:divide-slate-800">
                <div className="grid grid-cols-2 divide-x divide-slate-200 dark:divide-slate-800 text-center bg-white dark:bg-slate-900">
                  <div className="p-2.5">
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 mb-0.5">
                      Apertura (Linea Casa)
                    </div>
                    <div className="font-mono tabular-nums text-base font-bold text-slate-800 dark:text-slate-200">
                      {formatAsianLine(ah.openLine)}
                    </div>
                    <div className="font-mono tabular-nums text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Casa {formatOdd(ah.openHome)} · Ospite {formatOdd(ah.openAway)}
                    </div>
                  </div>

                  <div
                    className={`p-2.5 ${
                      ahShift.direction === 'inverted'
                        ? 'bg-amber-50/70 dark:bg-amber-950/50'
                        : ahShift.direction === 'home'
                          ? 'bg-emerald-50/70 dark:bg-emerald-950/50'
                          : ahShift.direction === 'away'
                            ? 'bg-blue-50/70 dark:bg-blue-950/50'
                            : ''
                    }`}
                  >
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 mb-0.5">
                      Chiusura / Attuale
                    </div>
                    <div className="font-mono tabular-nums text-base font-bold text-slate-900 dark:text-slate-100">
                      {formatAsianLine(ah.closeLine)}
                    </div>
                    <div className="font-mono tabular-nums text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                      Casa {formatOdd(ah.closeHome)} · Ospite {formatOdd(ah.closeAway)}
                    </div>
                  </div>
                </div>

                {/* Spread Shift Explanation Bar */}
                <div className="px-3 py-1.5 bg-slate-50 dark:bg-slate-950 text-xs flex items-center justify-between gap-2">
                  <span className="text-slate-600 dark:text-slate-300">
                    {ahShift.detailLabel}
                  </span>
                  {ahShift.shifted && (
                    <span
                      className={`font-mono tabular-nums font-bold shrink-0 ${
                        ahShift.direction === 'inverted'
                          ? 'text-amber-700 dark:text-amber-400'
                          : ahShift.direction === 'home'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-blue-700 dark:text-blue-400'
                      }`}
                    >
                      Δ{' '}
                      {ah.lineDelta > 0
                        ? `+${ah.lineDelta.toFixed(2)}`
                        : ah.lineDelta.toFixed(2)}
                    </span>
                  )}
                </div>

                {/* Multi-Bookmaker AsianTrend Comparison (Bet365 / Pinnacle / SBOBET) */}
                {ah.bookmakers &&
                  (ah.bookmakers.length > 1 ||
                    (ah.provider === 'scoretrend' && ah.bookmakers.length === 1)) && (
                  <div className="bg-white dark:bg-slate-900">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-slate-100 dark:border-slate-800 text-[11px] text-slate-400 dark:text-slate-500">
                          <th className="py-1.5 pl-3 pr-2 font-medium">ScoreTrend</th>
                          <th className="py-1.5 px-2 text-right font-medium">
                            Apertura (1 · 2)
                          </th>
                          <th className="py-1.5 px-2 text-right font-medium">
                            Chiusura (1 · 2)
                          </th>
                          <th className="py-1.5 pl-2 pr-3 text-right font-medium">Δ Linea</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 font-mono tabular-nums">
                        {ah.bookmakers.map((bk) => {
                          const isPrimary = ah.bookmaker?.startsWith(bk.bookmaker);
                          return (
                            <tr
                              key={bk.bookmaker}
                              className={
                                isPrimary
                                  ? 'bg-blue-50/55 dark:bg-blue-950/35'
                                  : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                              }
                            >
                              <td
                                className={`py-1.5 pl-3 pr-2 font-sans ${
                                  isPrimary
                                    ? 'font-bold text-blue-700 dark:text-blue-400'
                                    : 'font-medium text-slate-700 dark:text-slate-300'
                                }`}
                              >
                                {bk.bookmaker}
                              </td>
                              <td className="py-1.5 px-2 text-right text-slate-600 dark:text-slate-400">
                                <span className="font-semibold text-slate-800 dark:text-slate-200">
                                  {formatAsianLine(bk.openLine)}
                                </span>{' '}
                                <span className="text-[11px] text-slate-400 dark:text-slate-500">
                                  ({formatOdd(bk.openHome)}/{formatOdd(bk.openAway)})
                                </span>
                              </td>
                              <td className="py-1.5 px-2 text-right text-slate-700 dark:text-slate-300">
                                <span className="font-semibold text-slate-900 dark:text-slate-100">
                                  {formatAsianLine(bk.closeLine)}
                                </span>{' '}
                                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                                  ({formatOdd(bk.closeHome)}/{formatOdd(bk.closeAway)})
                                </span>
                              </td>
                              <td
                                className={`py-1.5 pl-2 pr-3 text-right font-semibold ${
                                  !bk.lineShifted
                                    ? 'text-slate-400 dark:text-slate-500'
                                    : bk.lineDelta < 0
                                      ? 'text-emerald-700 dark:text-emerald-400'
                                      : 'text-blue-700 dark:text-blue-400'
                                }`}
                              >
                                {!bk.lineShifted
                                  ? '0.00'
                                  : bk.lineDelta > 0
                                    ? `+${bk.lineDelta.toFixed(2)}`
                                    : bk.lineDelta.toFixed(2)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            ) : (
              <div className="py-4 text-center text-xs text-slate-400 dark:text-slate-500 border border-slate-200 dark:border-slate-800 rounded-lg">
                {match.hydrated
                  ? 'Quote Asian Handicap non disponibili su ScoreTrend per questo incontro.'
                  : 'Recupero quote Asian Handicap da ScoreTrend...'}
              </div>
            )}
          </section>

          {/* Traditional Bookmaker Odds Breakdown */}
          <section className="space-y-2">
            <div className="flex items-center justify-between">
              <h4 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Quote 1X2 e Mercati Gol
              </h4>
              {odds?.bookmaker && (
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Fonte: {odds.bookmaker}
                </span>
              )}
            </div>

            {odds ? (
              <div className="border border-slate-200 dark:border-slate-800 rounded-lg divide-y divide-slate-200 dark:divide-slate-800 bg-white dark:bg-slate-900">
                <div className="grid grid-cols-3 divide-x divide-slate-200 dark:divide-slate-800 text-center">
                  <div className="p-2.5">
                    <div className="text-xs text-slate-500 dark:text-slate-400 mb-0.5">
                      1 ({match.homeCode})
                    </div>
                    <div className="font-mono tabular-nums text-base font-bold text-slate-900 dark:text-slate-100">
                      {formatOdd(odds.odd1)}
                    </div>
                    <div className="font-mono tabular-nums text-[11px] text-slate-400 dark:text-slate-500">
                      {prob1 !== null ? `Prob. ${prob1}%` : ''}
                      {odds.open1 && odds.open1 !== odds.odd1
                        ? ` · Ap. ${formatOdd(odds.open1)}`
                        : ''}
                    </div>
                  </div>
                  <div className="p-2.5">
                    <div className="text-xs text-slate-500 dark:text-slate-400 mb-0.5">
                      X (Pareggio)
                    </div>
                    <div className="font-mono tabular-nums text-base font-bold text-slate-900 dark:text-slate-100">
                      {formatOdd(odds.oddX)}
                    </div>
                    <div className="font-mono tabular-nums text-[11px] text-slate-400 dark:text-slate-500">
                      {probX !== null ? `Prob. ${probX}%` : ''}
                      {odds.openX && odds.openX !== odds.oddX
                        ? ` · Ap. ${formatOdd(odds.openX)}`
                        : ''}
                    </div>
                  </div>
                  <div className="p-2.5">
                    <div className="text-xs text-slate-500 dark:text-slate-400 mb-0.5">
                      2 ({match.awayCode})
                    </div>
                    <div className="font-mono tabular-nums text-base font-bold text-slate-900 dark:text-slate-100">
                      {formatOdd(odds.odd2)}
                    </div>
                    <div className="font-mono tabular-nums text-[11px] text-slate-400 dark:text-slate-500">
                      {prob2 !== null ? `Prob. ${prob2}%` : ''}
                      {odds.open2 && odds.open2 !== odds.odd2
                        ? ` · Ap. ${formatOdd(odds.open2)}`
                        : ''}
                    </div>
                  </div>
                </div>

                {(odds.over25 !== null ||
                  odds.under25 !== null ||
                  odds.bttsYes !== null ||
                  odds.bttsNo !== null) && (
                  <div
                    className={`grid ${
                      odds.bttsYes !== null || odds.bttsNo !== null
                        ? 'grid-cols-4'
                        : 'grid-cols-2'
                    } divide-x divide-slate-200 dark:divide-slate-800 text-center bg-slate-50/60 dark:bg-slate-950/60`}
                  >
                    <div className="p-2">
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        Over 2.5
                      </div>
                      <div className="font-mono tabular-nums text-xs font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                        {formatOdd(odds.over25)}
                      </div>
                    </div>
                    <div className="p-2">
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        Under 2.5
                      </div>
                      <div className="font-mono tabular-nums text-xs font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                        {formatOdd(odds.under25)}
                      </div>
                    </div>
                    {(odds.bttsYes !== null || odds.bttsNo !== null) && (
                      <>
                        <div className="p-2">
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            Goal (GG)
                          </div>
                          <div className="font-mono tabular-nums text-xs font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                            {formatOdd(odds.bttsYes)}
                          </div>
                        </div>
                        <div className="p-2">
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            No Goal (NG)
                          </div>
                          <div className="font-mono tabular-nums text-xs font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                            {formatOdd(odds.bttsNo)}
                          </div>
                        </div>
                      </>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div className="py-4 text-center text-xs text-slate-400 dark:text-slate-500 border border-slate-200 dark:border-slate-800 rounded-lg">
                Quote 1X2 non disponibili su ScoreTrend per questo incontro.
              </div>
            )}
          </section>

          {/* Past Matches Mode Switch */}
          <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100 dark:border-slate-800">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Dettaglio gare recenti
            </span>
            <div className="flex items-center p-0.5 bg-slate-100 dark:bg-slate-800 rounded-md">
              <button
                type="button"
                onClick={() => setDrawerMode('overall')}
                className={`px-2.5 py-1 text-xs font-medium rounded-xs transition-colors cursor-pointer ${
                  drawerMode === 'overall'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-semibold shadow-2xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                Overall (5G)
              </button>
              <button
                type="button"
                onClick={() => setDrawerMode('split')}
                className={`px-2.5 py-1 text-xs font-medium rounded-xs transition-colors cursor-pointer ${
                  drawerMode === 'split'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-semibold shadow-2xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                U5 Casa / U5 Away
              </button>
            </div>
          </div>

          {/* Home Team Last 5 */}
          <PastMatchesList
            title={`Ultime 5 — ${match.homeTeam}`}
            subtitle={
              drawerMode === 'split'
                ? 'Ultime 5 gare disputate in casa'
                : 'Ultime 5 gare ufficiali complessive'
            }
            summary={homeForm}
            hydrated={match.hydrated}
          />

          {/* Away Team Last 5 */}
          <PastMatchesList
            title={`Ultime 5 — ${match.awayTeam}`}
            subtitle={
              drawerMode === 'split'
                ? 'Ultime 5 gare disputate in trasferta'
                : 'Ultime 5 gare ufficiali complessive'
            }
            summary={awayForm}
            hydrated={match.hydrated}
          />

          {/* Direct Head to Head */}
          {match.h2hMatches && match.h2hMatches.length > 0 && (
            <section className="space-y-1.5">
              <h4 className="font-display text-xs font-semibold text-slate-900 dark:text-slate-100">
                Precedenti Diretti (H2H)
              </h4>
              <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden bg-white dark:bg-slate-900">
                <table className="w-full text-left border-collapse text-xs">
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {match.h2hMatches.map((h) => (
                      <tr
                        key={h.id}
                        className="hover:bg-slate-50 dark:hover:bg-slate-800/60"
                      >
                        <td className="py-1.5 pl-3 pr-2 font-mono tabular-nums text-[11px] text-slate-400 dark:text-slate-500 w-16 whitespace-nowrap">
                          {h.dateFormatted}
                        </td>
                        <td className="py-1.5 px-2 text-slate-700 dark:text-slate-300 truncate">
                          {h.homeTeam} – {h.awayTeam}
                        </td>
                        <td className="py-1.5 pl-2 pr-3 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 w-16 whitespace-nowrap">
                          {h.score}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
