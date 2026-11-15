import type { MatchItem } from '../types/match';
import { fetchApiJson } from './apiClient';

function fmtNum(val: number | null | undefined, decimals = 2): string {
  if (typeof val !== 'number' || !Number.isFinite(val)) return '';
  return val.toFixed(decimals);
}

function fmtSignedLine(val: number | null | undefined, hasAsian: boolean): string {
  if (!hasAsian || typeof val !== 'number' || !Number.isFinite(val)) return '';
  if (Math.abs(val) < 0.005) return '0';
  return val > 0 ? `+${val.toFixed(2)}` : val.toFixed(2);
}

function escapeCsvCell(raw: string): string {
  if (raw.includes(';') || raw.includes('"') || raw.includes('\n')) {
    return `"${raw.replace(/"/g, '""')}"`;
  }
  return raw;
}

export async function hydrateMatchesForExport(
  matches: MatchItem[],
  dayOffset: number,
  dateKey?: string
): Promise<MatchItem[]> {
  const cloneMap = new Map<string, MatchItem>(matches.map((m) => [m.id, { ...m }]));
  const unhydratedItems = matches.filter((m) => !m.hydrated);

  if (unhydratedItems.length === 0) {
    return Array.from(cloneMap.values());
  }

  const chunkSize = 20;
  for (let i = 0; i < unhydratedItems.length; i += chunkSize) {
    const slice = unhydratedItems.slice(i, i + chunkSize);
    const sliceIds = slice.map((m) => m.id);
    try {
      const data = await fetchApiJson<{ matches?: MatchItem[] }>(
        '/api/matches/hydrate',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            matchIds: sliceIds,
            items: slice,
            dateKey,
            dayOffset,
          }),
        },
        { maxRetries: 2 }
      );
      if (data.matches) {
        for (const updated of data.matches) {
          cloneMap.set(updated.id, updated);
        }
      }
    } catch {
      // Keep existing snapshot if a chunk fails
    }
  }

  return Array.from(cloneMap.values());
}

export function exportMatchesToCSV(
  dateKey: string,
  matches: MatchItem[],
  filenamePrefix = 'quotappg_partite'
): void {
  const headers = [
    'Data',
    'Ora',
    'Nazione',
    'Campionato',
    'Squadra Casa',
    'Pos Casa',
    'Squadra Ospite',
    'Pos Ospite',
    'Stato',
    'Gol Casa',
    'Gol Ospite',
    'Esito Finale',
    'PPG Casa Overall',
    'PPG Ospite Overall',
    'Delta PPG Overall',
    'PPG U5 Casa',
    'PPG U5 Away',
    'Delta PPG C/A',
    'Quota 1',
    'Quota X',
    'Quota 2',
    'Over 2.5',
    'Under 2.5',
    'Goal (BTTS Si)',
    'No Goal (BTTS No)',
    'Bookmaker Asian',
    'AH Linea Apertura',
    'AH Quota Casa Ap',
    'AH Quota Ospite Ap',
    'AH Linea Chiusura',
    'AH Quota Casa Ch',
    'AH Quota Ospite Ch',
    'Delta Spread AH',
    'Cambio Spread',
  ];

  const lines = [headers.join(';')];

  for (const m of matches) {
    const hasScores =
      typeof m.homeScore === 'number' &&
      Number.isFinite(m.homeScore) &&
      typeof m.awayScore === 'number' &&
      Number.isFinite(m.awayScore);

    const finalResult =
      m.status === 'finished' && hasScores
        ? m.homeScore! > m.awayScore!
          ? '1'
          : m.homeScore === m.awayScore
            ? 'X'
            : '2'
        : '-';

    const homeOverallPpg = m.homeOverall?.ppg ?? null;
    const awayOverallPpg = m.awayOverall?.ppg ?? null;
    const deltaPpg =
      homeOverallPpg !== null && awayOverallPpg !== null
        ? (homeOverallPpg - awayOverallPpg).toFixed(2)
        : '';

    const homeSplitPpg = m.homeSplit?.ppg ?? null;
    const awaySplitPpg = m.awaySplit?.ppg ?? null;
    const deltaSplit =
      homeSplitPpg !== null && awaySplitPpg !== null
        ? (homeSplitPpg - awaySplitPpg).toFixed(2)
        : '';

    const ah = m.asianOdds;
    const hasAsian = Boolean(ah);

    const row = [
      dateKey,
      m.kickoffTime,
      m.country,
      m.leagueName,
      m.homeTeam,
      m.homeRank !== null && m.homeRank > 0 ? String(m.homeRank) : '',
      m.awayTeam,
      m.awayRank !== null && m.awayRank > 0 ? String(m.awayRank) : '',
      m.status === 'finished'
        ? 'Conclusa'
        : m.status === 'live'
          ? 'In corso'
          : m.status === 'postponed'
            ? 'Rinviata'
            : 'Programmata',
      hasScores ? String(m.homeScore) : '',
      hasScores ? String(m.awayScore) : '',
      finalResult,
      fmtNum(homeOverallPpg),
      fmtNum(awayOverallPpg),
      deltaPpg,
      fmtNum(homeSplitPpg),
      fmtNum(awaySplitPpg),
      deltaSplit,
      fmtNum(m.odds?.odd1),
      fmtNum(m.odds?.oddX),
      fmtNum(m.odds?.odd2),
      fmtNum(m.odds?.over25),
      fmtNum(m.odds?.under25),
      fmtNum(m.odds?.bttsYes),
      fmtNum(m.odds?.bttsNo),
      ah?.bookmaker ?? '',
      fmtSignedLine(ah?.openLine, hasAsian),
      fmtNum(ah?.openHome),
      fmtNum(ah?.openAway),
      fmtSignedLine(ah?.closeLine, hasAsian),
      fmtNum(ah?.closeHome),
      fmtNum(ah?.closeAway),
      fmtSignedLine(ah?.lineDelta, hasAsian),
      ah?.lineShifted ? 'SI' : 'NO',
    ].map(escapeCsvCell);

    lines.push(row.join(';'));
  }

  const blob = new Blob([`\uFEFF${lines.join('\r\n')}`], {
    type: 'text/csv;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${filenamePrefix}_${dateKey}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
