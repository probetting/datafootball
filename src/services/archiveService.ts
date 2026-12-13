import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
} from 'firebase/firestore';
import { OperationType, db, handleFirestoreError } from '../lib/firebase';
import type {
  ArchivedMatchRecord,
  DailyArchiveRecord,
  FinalResultCode,
  MatchItem,
  MatchStatusType,
  SyncedMatchPayload,
} from '../types/match';
import { fetchApiJson } from '../utils/apiClient';

function sanitizeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  return cleaned || 'match_id';
}

function clampString(val: string | undefined | null, maxLen: number, fallback = ''): string {
  const s = (val ?? '').trim();
  const base = s.length > 0 ? s : fallback;
  return base.slice(0, maxLen);
}

function clampInt(val: number | null | undefined, min: number, max: number, sentinel: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return sentinel;
  const truncated = Math.trunc(val);
  return Math.max(min, Math.min(max, truncated));
}

function clampNum(
  val: number | null | undefined,
  min: number,
  max: number,
  sentinel: number
): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return sentinel;
  const rounded = Number(val.toFixed(2));
  return Math.max(min, Math.min(max, rounded));
}

function normalizeStatusAndOutcome(
  rawStatus: MatchStatusType,
  rawHomeScore: number | null | undefined,
  rawAwayScore: number | null | undefined
): {
  status: MatchStatusType;
  homeScore: number;
  awayScore: number;
  finalResult: FinalResultCode;
} {
  const hasValidScores =
    typeof rawHomeScore === 'number' &&
    Number.isFinite(rawHomeScore) &&
    rawHomeScore >= 0 &&
    typeof rawAwayScore === 'number' &&
    Number.isFinite(rawAwayScore) &&
    rawAwayScore >= 0;

  if (rawStatus === 'finished' && hasValidScores) {
    const h = clampInt(rawHomeScore, 0, 99, 0);
    const a = clampInt(rawAwayScore, 0, 99, 0);
    const finalResult: FinalResultCode = h > a ? '1' : h === a ? 'X' : '2';
    return { status: 'finished', homeScore: h, awayScore: a, finalResult };
  }

  const normalizedStatus: MatchStatusType =
    rawStatus === 'live' || rawStatus === 'postponed' ? rawStatus : 'scheduled';
  const h = hasValidScores ? clampInt(rawHomeScore, 0, 99, -1) : -1;
  const a = hasValidScores ? clampInt(rawAwayScore, 0, 99, -1) : -1;
  return { status: normalizedStatus, homeScore: h, awayScore: a, finalResult: '-' };
}

export function matchItemToArchivedRecord(
  ownerId: string,
  dateKey: string,
  m: MatchItem,
  existingUserNote = ''
): Omit<ArchivedMatchRecord, 'createdAtMs' | 'updatedAtMs'> {
  const matchId = sanitizeId(m.id);
  const outcome = normalizeStatusAndOutcome(m.status, m.homeScore, m.awayScore);

  const hasAsian = Boolean(m.asianOdds);
  const ah = m.asianOdds;

  return {
    ownerId: sanitizeId(ownerId),
    dateKey: clampString(dateKey, 10, '2026-01-01'),
    matchId,
    kickoffTimestamp: clampInt(m.kickoffTimestamp, 0, 4102444800, 0),
    kickoffTime: clampString(m.kickoffTime, 16, '00:00'),
    country: clampString(m.country, 80, 'Mondo'),
    leagueKey: clampString(m.leagueKey, 160, 'world::league'),
    leagueName: clampString(m.leagueName, 140, 'Competizione'),
    homeTeam: clampString(m.homeTeam, 120, 'Casa'),
    awayTeam: clampString(m.awayTeam, 120, 'Ospite'),
    homeRank: clampInt(m.homeRank, 1, 200, -1),
    awayRank: clampInt(m.awayRank, 1, 200, -1),
    status: outcome.status,
    homeScore: outcome.homeScore,
    awayScore: outcome.awayScore,
    finalResult: outcome.finalResult,
    homeOverallPPG: clampNum(m.homeOverall?.ppg, 0, 3, -1),
    awayOverallPPG: clampNum(m.awayOverall?.ppg, 0, 3, -1),
    homeSplitPPG: clampNum(m.homeSplit?.ppg, 0, 3, -1),
    awaySplitPPG: clampNum(m.awaySplit?.ppg, 0, 3, -1),
    homeForm: clampString(m.homeOverall?.form?.join('-'), 16, ''),
    awayForm: clampString(m.awayOverall?.form?.join('-'), 16, ''),
    odd1: clampNum(m.odds?.odd1, 1.01, 1000, -1),
    oddX: clampNum(m.odds?.oddX, 1.01, 1000, -1),
    odd2: clampNum(m.odds?.odd2, 1.01, 1000, -1),
    over25: clampNum(m.odds?.over25, 1.01, 1000, -1),
    under25: clampNum(m.odds?.under25, 1.01, 1000, -1),
    bttsYes: clampNum(m.odds?.bttsYes, 1.01, 1000, -1),
    bttsNo: clampNum(m.odds?.bttsNo, 1.01, 1000, -1),
    hasAsian,
    ahBookmaker: hasAsian ? clampString(ah?.bookmaker, 60, '') : '',
    ahOpenLine: hasAsian ? clampNum(ah?.openLine, -20, 20, 0) : 0,
    ahOpenHome: hasAsian ? clampNum(ah?.openHome, 1.01, 100, -1) : -1,
    ahOpenAway: hasAsian ? clampNum(ah?.openAway, 1.01, 100, -1) : -1,
    ahCloseLine: hasAsian ? clampNum(ah?.closeLine, -20, 20, 0) : 0,
    ahCloseHome: hasAsian ? clampNum(ah?.closeHome, 1.01, 100, -1) : -1,
    ahCloseAway: hasAsian ? clampNum(ah?.closeAway, 1.01, 100, -1) : -1,
    ahLineDelta: hasAsian ? clampNum(ah?.lineDelta, -20, 20, 0) : 0,
    ahLineShifted: Boolean(hasAsian && ah?.lineShifted),
    userNote: clampString(existingUserNote, 500, ''),
  };
}

function parseTimestampMs(val: unknown): number {
  if (val instanceof Timestamp) {
    return val.toMillis();
  }
  return Date.now();
}

function parseDailyArchiveDoc(data: DocumentData): DailyArchiveRecord {
  return {
    ownerId: String(data.ownerId ?? ''),
    dateKey: String(data.dateKey ?? ''),
    dateLabel: String(data.dateLabel ?? ''),
    notes: String(data.notes ?? ''),
    totalMatches: Number(data.totalMatches ?? 0),
    finishedCount: Number(data.finishedCount ?? 0),
    ahShiftedCount: Number(data.ahShiftedCount ?? 0),
    strongPpgCount: Number(data.strongPpgCount ?? 0),
    createdAtMs: parseTimestampMs(data.createdAt),
    updatedAtMs: parseTimestampMs(data.updatedAt),
  };
}

function parseArchivedMatchDoc(data: DocumentData): ArchivedMatchRecord {
  return {
    ownerId: String(data.ownerId ?? ''),
    dateKey: String(data.dateKey ?? ''),
    matchId: String(data.matchId ?? ''),
    kickoffTimestamp: Number(data.kickoffTimestamp ?? 0),
    kickoffTime: String(data.kickoffTime ?? ''),
    country: String(data.country ?? ''),
    leagueKey: String(data.leagueKey ?? ''),
    leagueName: String(data.leagueName ?? ''),
    homeTeam: String(data.homeTeam ?? ''),
    awayTeam: String(data.awayTeam ?? ''),
    homeRank: typeof data.homeRank === 'number' ? data.homeRank : -1,
    awayRank: typeof data.awayRank === 'number' ? data.awayRank : -1,
    status: (data.status as MatchStatusType) ?? 'scheduled',
    homeScore: Number(data.homeScore ?? -1),
    awayScore: Number(data.awayScore ?? -1),
    finalResult: (data.finalResult as FinalResultCode) ?? '-',
    homeOverallPPG: Number(data.homeOverallPPG ?? -1),
    awayOverallPPG: Number(data.awayOverallPPG ?? -1),
    homeSplitPPG: Number(data.homeSplitPPG ?? -1),
    awaySplitPPG: Number(data.awaySplitPPG ?? -1),
    homeForm: String(data.homeForm ?? ''),
    awayForm: String(data.awayForm ?? ''),
    odd1: Number(data.odd1 ?? -1),
    oddX: Number(data.oddX ?? -1),
    odd2: Number(data.odd2 ?? -1),
    over25: Number(data.over25 ?? -1),
    under25: Number(data.under25 ?? -1),
    bttsYes: Number(data.bttsYes ?? -1),
    bttsNo: Number(data.bttsNo ?? -1),
    hasAsian: Boolean(data.hasAsian),
    ahBookmaker: String(data.ahBookmaker ?? ''),
    ahOpenLine: Number(data.ahOpenLine ?? 0),
    ahOpenHome: Number(data.ahOpenHome ?? -1),
    ahOpenAway: Number(data.ahOpenAway ?? -1),
    ahCloseLine: Number(data.ahCloseLine ?? 0),
    ahCloseHome: Number(data.ahCloseHome ?? -1),
    ahCloseAway: Number(data.ahCloseAway ?? -1),
    ahLineDelta: Number(data.ahLineDelta ?? 0),
    ahLineShifted: Boolean(data.ahLineShifted),
    userNote: String(data.userNote ?? ''),
    createdAtMs: parseTimestampMs(data.createdAt),
    updatedAtMs: parseTimestampMs(data.updatedAt),
  };
}

function computeArchiveSummaryCounts(
  records: Array<Omit<ArchivedMatchRecord, 'createdAtMs' | 'updatedAtMs'>>
): {
  totalMatches: number;
  finishedCount: number;
  ahShiftedCount: number;
  strongPpgCount: number;
} {
  let finishedCount = 0;
  let ahShiftedCount = 0;
  let strongPpgCount = 0;

  for (const r of records) {
    if (r.status === 'finished') finishedCount++;
    if (r.ahLineShifted) ahShiftedCount++;
    if (r.homeOverallPPG >= 0 && r.awayOverallPPG >= 0) {
      if (Math.abs(r.homeOverallPPG - r.awayOverallPPG) >= 1.0) {
        strongPpgCount++;
      }
    }
  }

  return {
    totalMatches: records.length,
    finishedCount: Math.min(records.length, finishedCount),
    ahShiftedCount: Math.min(records.length, ahShiftedCount),
    strongPpgCount: Math.min(records.length, strongPpgCount),
  };
}

export async function hydrateMatchesBeforeArchive(
  matches: MatchItem[],
  dayOffset: number,
  onProgress?: (msg: string) => void,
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
    onProgress?.(
      `Completamento PPG e quote (${Math.min(i + slice.length, unhydratedItems.length)}/${unhydratedItems.length})...`
    );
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
      // Keep existing snapshot if network hiccups on a chunk
    }
  }

  return Array.from(cloneMap.values());
}

export async function saveDailyArchiveToCloud(params: {
  userUid: string;
  dateKey: string;
  dateLabel: string;
  dayOffset: number;
  matchesToSave: MatchItem[];
  onProgress?: (msg: string) => void;
}): Promise<{ savedCount: number; lockedFinishedSkipped: number }> {
  const { userUid, dateKey, dateLabel, dayOffset, matchesToSave, onProgress } = params;
  const cappedMatches = matchesToSave.slice(0, 600);

  // Step 1: Hydrate any unhydrated matches so PPG & odds are stored completely
  const hydratedMatches = await hydrateMatchesBeforeArchive(
    cappedMatches,
    dayOffset,
    onProgress,
    dateKey
  );

  onProgress?.('Verifica archivio giornaliero su Cloud...');

  const archivePath = `users/${userUid}/archives/${dateKey}`;
  const matchesCollectionPath = `${archivePath}/matches`;
  const archiveRef = doc(db, 'users', userUid, 'archives', dateKey);

  let existingArchiveSnap;
  try {
    existingArchiveSnap = await getDoc(archiveRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, archivePath);
  }

  const existingMatchesMap = new Map<string, ArchivedMatchRecord>();
  try {
    const q = query(
      collection(db, 'users', userUid, 'archives', dateKey, 'matches'),
      where('ownerId', '==', userUid)
    );
    const snap = await getDocs(q);
    snap.forEach((docSnap) => {
      const parsed = parseArchivedMatchDoc(docSnap.data());
      existingMatchesMap.set(parsed.matchId, parsed);
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, matchesCollectionPath);
  }

  // Merge existing archived matches with incoming matches (respecting Terminal State Locking on finished matches)
  const mergedForSummary = new Map<
    string,
    Omit<ArchivedMatchRecord, 'createdAtMs' | 'updatedAtMs'>
  >();
  for (const [id, existingRec] of existingMatchesMap.entries()) {
    const { createdAtMs: _c, updatedAtMs: _u, ...rest } = existingRec;
    mergedForSummary.set(id, rest);
  }

  const toCreate: Array<Omit<ArchivedMatchRecord, 'createdAtMs' | 'updatedAtMs'>> = [];
  const toUpdate: Array<Omit<ArchivedMatchRecord, 'createdAtMs' | 'updatedAtMs'>> = [];
  const seenMatchIds = new Set<string>();
  let lockedFinishedSkipped = 0;

  for (const m of hydratedMatches) {
    const matchId = sanitizeId(m.id);
    if (seenMatchIds.has(matchId)) continue;
    seenMatchIds.add(matchId);

    const prev = existingMatchesMap.get(matchId);
    if (prev && prev.status === 'finished') {
      // Terminal state locked: preserve existing finalized record untouched
      lockedFinishedSkipped++;
      continue;
    }

    const mapped = matchItemToArchivedRecord(
      userUid,
      dateKey,
      m,
      prev?.userNote ?? ''
    );
    if (prev) {
      // Never overwrite already-captured pre-match 1X2 / O-U / BTTS odds
      if (prev.odd1 > 1) {
        mapped.odd1 = prev.odd1;
        mapped.oddX = prev.oddX;
        mapped.odd2 = prev.odd2;
        mapped.over25 = prev.over25;
        mapped.under25 = prev.under25;
        mapped.bttsYes = prev.bttsYes;
        mapped.bttsNo = prev.bttsNo;
      }
      // Never overwrite already-captured pre-match Asian Handicap lines
      if (prev.hasAsian) {
        mapped.hasAsian = true;
        mapped.ahBookmaker = prev.ahBookmaker;
        mapped.ahOpenLine = prev.ahOpenLine;
        mapped.ahOpenHome = prev.ahOpenHome;
        mapped.ahOpenAway = prev.ahOpenAway;
        mapped.ahCloseLine = prev.ahCloseLine;
        mapped.ahCloseHome = prev.ahCloseHome;
        mapped.ahCloseAway = prev.ahCloseAway;
        mapped.ahLineDelta = prev.ahLineDelta;
        mapped.ahLineShifted = prev.ahLineShifted;
      }
      if (mapped.status === 'finished') {
        if ((prev.homeRank ?? -1) > 0) mapped.homeRank = prev.homeRank;
        if ((prev.awayRank ?? -1) > 0) mapped.awayRank = prev.awayRank;
        if (prev.homeOverallPPG >= 0) mapped.homeOverallPPG = prev.homeOverallPPG;
        if (prev.awayOverallPPG >= 0) mapped.awayOverallPPG = prev.awayOverallPPG;
        if (prev.homeSplitPPG >= 0) mapped.homeSplitPPG = prev.homeSplitPPG;
        if (prev.awaySplitPPG >= 0) mapped.awaySplitPPG = prev.awaySplitPPG;
        if (prev.homeForm) mapped.homeForm = prev.homeForm;
        if (prev.awayForm) mapped.awayForm = prev.awayForm;
      }
    }
    mergedForSummary.set(matchId, mapped);

    if (!prev) {
      toCreate.push(mapped);
    } else {
      toUpdate.push(mapped);
    }
  }

  const summary = computeArchiveSummaryCounts(Array.from(mergedForSummary.values()));
  const safeLabel = clampString(dateLabel, 120, dateKey);
  const existingNotes = existingArchiveSnap.exists()
    ? clampString(String(existingArchiveSnap.data()?.notes ?? ''), 1000, '')
    : '';

  // Step 2: Create or update parent DailyArchive FIRST (satisfies Master Gate on child writes)
  onProgress?.('Salvataggio riepilogo giornata...');
  if (!existingArchiveSnap.exists()) {
    try {
      await setDoc(archiveRef, {
        ownerId: sanitizeId(userUid),
        dateKey: clampString(dateKey, 10, '2026-01-01'),
        dateLabel: safeLabel,
        notes: existingNotes,
        totalMatches: summary.totalMatches,
        finishedCount: summary.finishedCount,
        ahShiftedCount: summary.ahShiftedCount,
        strongPpgCount: summary.strongPpgCount,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, archivePath);
    }
  } else {
    try {
      await updateDoc(archiveRef, {
        dateLabel: safeLabel,
        notes: existingNotes,
        totalMatches: summary.totalMatches,
        finishedCount: summary.finishedCount,
        ahShiftedCount: summary.ahShiftedCount,
        strongPpgCount: summary.strongPpgCount,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, archivePath);
    }
  }

  // Step 3: Write child ArchivedMatch creates & updates as individual single-document requests
  // (keeps each Firestore request well below the 1,000 security-rule expression limit per commit).
  const operations: Array<{
    mode: 'create' | 'update';
    rec: Omit<ArchivedMatchRecord, 'createdAtMs' | 'updatedAtMs'>;
  }> = [
    ...toCreate.map((rec) => ({ mode: 'create' as const, rec })),
    ...toUpdate.map((rec) => ({ mode: 'update' as const, rec })),
  ];

  const concurrency = 5;
  for (let i = 0; i < operations.length; i += concurrency) {
    const slice = operations.slice(i, i + concurrency);
    onProgress?.(
      `Archiviazione partite (${Math.min(i + slice.length, operations.length)}/${operations.length})...`
    );

    await Promise.all(
      slice.map(async (op) => {
        const mRef = doc(
          db,
          'users',
          userUid,
          'archives',
          dateKey,
          'matches',
          op.rec.matchId
        );
        const matchDocPath = `${matchesCollectionPath}/${op.rec.matchId}`;
        try {
          if (op.mode === 'create') {
            await setDoc(mRef, {
              ...op.rec,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          } else {
            await updateDoc(mRef, {
              homeRank: op.rec.homeRank ?? -1,
              awayRank: op.rec.awayRank ?? -1,
              status: op.rec.status,
              homeScore: op.rec.homeScore,
              awayScore: op.rec.awayScore,
              finalResult: op.rec.finalResult,
              homeOverallPPG: op.rec.homeOverallPPG,
              awayOverallPPG: op.rec.awayOverallPPG,
              homeSplitPPG: op.rec.homeSplitPPG,
              awaySplitPPG: op.rec.awaySplitPPG,
              homeForm: op.rec.homeForm,
              awayForm: op.rec.awayForm,
              odd1: op.rec.odd1,
              oddX: op.rec.oddX,
              odd2: op.rec.odd2,
              over25: op.rec.over25,
              under25: op.rec.under25,
              bttsYes: op.rec.bttsYes,
              bttsNo: op.rec.bttsNo,
              hasAsian: op.rec.hasAsian,
              ahBookmaker: op.rec.ahBookmaker,
              ahOpenLine: op.rec.ahOpenLine,
              ahOpenHome: op.rec.ahOpenHome,
              ahOpenAway: op.rec.ahOpenAway,
              ahCloseLine: op.rec.ahCloseLine,
              ahCloseHome: op.rec.ahCloseHome,
              ahCloseAway: op.rec.ahCloseAway,
              ahLineDelta: op.rec.ahLineDelta,
              ahLineShifted: op.rec.ahLineShifted,
              userNote: op.rec.userNote,
              updatedAt: serverTimestamp(),
            });
          }
        } catch (error) {
          handleFirestoreError(
            error,
            op.mode === 'create' ? OperationType.CREATE : OperationType.UPDATE,
            matchDocPath
          );
        }
      })
    );
  }

  return {
    savedCount: operations.length,
    lockedFinishedSkipped,
  };
}

export async function syncArchivedDayResults(params: {
  userUid: string;
  archive: DailyArchiveRecord;
  existingMatches: ArchivedMatchRecord[];
  onProgress?: (msg: string) => void;
}): Promise<{ newlyFinishedCount: number; updatedCount: number }> {
  const { userUid, archive, existingMatches, onProgress } = params;
  const pendingMatches = existingMatches.filter((m) => m.status !== 'finished');

  if (pendingMatches.length === 0) {
    return { newlyFinishedCount: 0, updatedCount: 0 };
  }

  const syncedById = new Map<string, SyncedMatchPayload>();
  const chunkSize = 50;

  for (let i = 0; i < pendingMatches.length; i += chunkSize) {
    const slice = pendingMatches.slice(i, i + chunkSize);
    onProgress?.(
      `Recupero risultati finali e quote chiusura (${Math.min(i + slice.length, pendingMatches.length)}/${pendingMatches.length})...`
    );

    const data = await fetchApiJson<{ synced?: SyncedMatchPayload[] }>(
      '/api/matches/sync-results',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          dateKey: archive.dateKey,
          items: slice.map((m) => ({
            matchId: m.matchId,
            kickoffTimestamp: m.kickoffTimestamp,
            homeTeam: m.homeTeam,
            awayTeam: m.awayTeam,
            leagueName: m.leagueName,
            countryRaw: m.country,
          })),
        }),
      },
      { maxRetries: 2 }
    );

    for (const s of data.synced ?? []) {
      syncedById.set(s.matchId, s);
    }
  }

  const allUpdatedRecords: Array<Omit<ArchivedMatchRecord, 'createdAtMs' | 'updatedAtMs'>> = [];
  const mutations: Array<Omit<ArchivedMatchRecord, 'createdAtMs' | 'updatedAtMs'>> = [];
  let newlyFinishedCount = 0;

  for (const prev of existingMatches) {
    const { createdAtMs: _c, updatedAtMs: _u, ...base } = prev;
    if (prev.status === 'finished') {
      allUpdatedRecords.push(base);
      continue;
    }

    const synced = syncedById.get(prev.matchId);
    if (!synced) {
      allUpdatedRecords.push(base);
      continue;
    }

    const outcome = normalizeStatusAndOutcome(
      synced.status,
      synced.homeScore,
      synced.awayScore
    );
    if (outcome.status === 'finished') {
      newlyFinishedCount++;
    }

    const hasAsian = Boolean(synced.asianOdds) || prev.hasAsian;
    const ah = synced.asianOdds;

    const merged: Omit<ArchivedMatchRecord, 'createdAtMs' | 'updatedAtMs'> = {
      ...base,
      homeRank:
        (prev.homeRank ?? -1) > 0
          ? prev.homeRank!
          : synced.homeRank !== null
            ? clampInt(synced.homeRank, 1, 200, prev.homeRank ?? -1)
            : (prev.homeRank ?? -1),
      awayRank:
        (prev.awayRank ?? -1) > 0
          ? prev.awayRank!
          : synced.awayRank !== null
            ? clampInt(synced.awayRank, 1, 200, prev.awayRank ?? -1)
            : (prev.awayRank ?? -1),
      status: outcome.status,
      homeScore: outcome.homeScore,
      awayScore: outcome.awayScore,
      finalResult: outcome.finalResult,
      homeOverallPPG:
        prev.homeOverallPPG >= 0
          ? prev.homeOverallPPG
          : synced.homeOverallPPG !== null
            ? clampNum(synced.homeOverallPPG, 0, 3, prev.homeOverallPPG)
            : prev.homeOverallPPG,
      awayOverallPPG:
        prev.awayOverallPPG >= 0
          ? prev.awayOverallPPG
          : synced.awayOverallPPG !== null
            ? clampNum(synced.awayOverallPPG, 0, 3, prev.awayOverallPPG)
            : prev.awayOverallPPG,
      homeSplitPPG:
        prev.homeSplitPPG >= 0
          ? prev.homeSplitPPG
          : synced.homeSplitPPG !== null
            ? clampNum(synced.homeSplitPPG, 0, 3, prev.homeSplitPPG)
            : prev.homeSplitPPG,
      awaySplitPPG:
        prev.awaySplitPPG >= 0
          ? prev.awaySplitPPG
          : synced.awaySplitPPG !== null
            ? clampNum(synced.awaySplitPPG, 0, 3, prev.awaySplitPPG)
            : prev.awaySplitPPG,
      homeForm:
        prev.homeForm
          ? prev.homeForm
          : synced.homeForm
            ? clampString(synced.homeForm, 16, prev.homeForm)
            : prev.homeForm,
      awayForm:
        prev.awayForm
          ? prev.awayForm
          : synced.awayForm
            ? clampString(synced.awayForm, 16, prev.awayForm)
            : prev.awayForm,
      odd1:
        prev.odd1 > 1
          ? prev.odd1
          : synced.odds?.odd1
            ? clampNum(synced.odds.odd1, 1.01, 1000, prev.odd1)
            : prev.odd1,
      oddX:
        prev.oddX > 1
          ? prev.oddX
          : synced.odds?.oddX
            ? clampNum(synced.odds.oddX, 1.01, 1000, prev.oddX)
            : prev.oddX,
      odd2:
        prev.odd2 > 1
          ? prev.odd2
          : synced.odds?.odd2
            ? clampNum(synced.odds.odd2, 1.01, 1000, prev.odd2)
            : prev.odd2,
      over25:
        prev.over25 > 1
          ? prev.over25
          : synced.odds?.over25
            ? clampNum(synced.odds.over25, 1.01, 1000, prev.over25)
            : prev.over25,
      under25:
        prev.under25 > 1
          ? prev.under25
          : synced.odds?.under25
            ? clampNum(synced.odds.under25, 1.01, 1000, prev.under25)
            : prev.under25,
      bttsYes:
        prev.bttsYes > 1
          ? prev.bttsYes
          : synced.odds?.bttsYes
            ? clampNum(synced.odds.bttsYes, 1.01, 1000, prev.bttsYes)
            : prev.bttsYes,
      bttsNo:
        prev.bttsNo > 1
          ? prev.bttsNo
          : synced.odds?.bttsNo
            ? clampNum(synced.odds.bttsNo, 1.01, 1000, prev.bttsNo)
            : prev.bttsNo,
      hasAsian,
      ahBookmaker: prev.hasAsian
        ? prev.ahBookmaker
        : ah
          ? clampString(ah.bookmaker, 60, prev.ahBookmaker)
          : prev.ahBookmaker,
      ahOpenLine: prev.hasAsian
        ? prev.ahOpenLine
        : ah
          ? clampNum(ah.openLine, -20, 20, prev.ahOpenLine)
          : prev.ahOpenLine,
      ahOpenHome: prev.hasAsian
        ? prev.ahOpenHome
        : ah
          ? clampNum(ah.openHome, 1.01, 100, prev.ahOpenHome)
          : prev.ahOpenHome,
      ahOpenAway: prev.hasAsian
        ? prev.ahOpenAway
        : ah
          ? clampNum(ah.openAway, 1.01, 100, prev.ahOpenAway)
          : prev.ahOpenAway,
      ahCloseLine: prev.hasAsian
        ? prev.ahCloseLine
        : ah
          ? clampNum(ah.closeLine, -20, 20, prev.ahCloseLine)
          : prev.ahCloseLine,
      ahCloseHome: prev.hasAsian
        ? prev.ahCloseHome
        : ah
          ? clampNum(ah.closeHome, 1.01, 100, prev.ahCloseHome)
          : prev.ahCloseHome,
      ahCloseAway: prev.hasAsian
        ? prev.ahCloseAway
        : ah
          ? clampNum(ah.closeAway, 1.01, 100, prev.ahCloseAway)
          : prev.ahCloseAway,
      ahLineDelta: prev.hasAsian
        ? prev.ahLineDelta
        : ah
          ? clampNum(ah.lineDelta, -20, 20, prev.ahLineDelta)
          : prev.ahLineDelta,
      ahLineShifted: prev.hasAsian
        ? prev.ahLineShifted
        : ah
          ? Boolean(ah.lineShifted)
          : prev.ahLineShifted,
    };

    allUpdatedRecords.push(merged);
    mutations.push(merged);
  }

  const matchesPath = `users/${userUid}/archives/${archive.dateKey}/matches`;
  const concurrency = 5;
  for (let i = 0; i < mutations.length; i += concurrency) {
    const slice = mutations.slice(i, i + concurrency);
    onProgress?.(
      `Consolidamento archivio Cloud (${Math.min(i + slice.length, mutations.length)}/${mutations.length})...`
    );

    await Promise.all(
      slice.map(async (rec) => {
        const mRef = doc(
          db,
          'users',
          userUid,
          'archives',
          archive.dateKey,
          'matches',
          rec.matchId
        );
        const matchDocPath = `${matchesPath}/${rec.matchId}`;
        try {
          await updateDoc(mRef, {
            homeRank: rec.homeRank ?? -1,
            awayRank: rec.awayRank ?? -1,
            status: rec.status,
            homeScore: rec.homeScore,
            awayScore: rec.awayScore,
            finalResult: rec.finalResult,
            homeOverallPPG: rec.homeOverallPPG,
            awayOverallPPG: rec.awayOverallPPG,
            homeSplitPPG: rec.homeSplitPPG,
            awaySplitPPG: rec.awaySplitPPG,
            homeForm: rec.homeForm,
            awayForm: rec.awayForm,
            odd1: rec.odd1,
            oddX: rec.oddX,
            odd2: rec.odd2,
            over25: rec.over25,
            under25: rec.under25,
            bttsYes: rec.bttsYes,
            bttsNo: rec.bttsNo,
            hasAsian: rec.hasAsian,
            ahBookmaker: rec.ahBookmaker,
            ahOpenLine: rec.ahOpenLine,
            ahOpenHome: rec.ahOpenHome,
            ahOpenAway: rec.ahOpenAway,
            ahCloseLine: rec.ahCloseLine,
            ahCloseHome: rec.ahCloseHome,
            ahCloseAway: rec.ahCloseAway,
            ahLineDelta: rec.ahLineDelta,
            ahLineShifted: rec.ahLineShifted,
            userNote: rec.userNote,
            updatedAt: serverTimestamp(),
          });
        } catch (error) {
          handleFirestoreError(error, OperationType.UPDATE, matchDocPath);
        }
      })
    );
  }

  // Update summary counters on parent DailyArchive
  const summary = computeArchiveSummaryCounts(allUpdatedRecords);
  const archivePath = `users/${userUid}/archives/${archive.dateKey}`;
  try {
    await updateDoc(doc(db, 'users', userUid, 'archives', archive.dateKey), {
      dateLabel: clampString(archive.dateLabel, 120, archive.dateKey),
      notes: clampString(archive.notes, 1000, ''),
      totalMatches: summary.totalMatches,
      finishedCount: summary.finishedCount,
      ahShiftedCount: summary.ahShiftedCount,
      strongPpgCount: summary.strongPpgCount,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, archivePath);
  }

  return { newlyFinishedCount, updatedCount: mutations.length };
}

export async function updateArchiveNotes(
  userUid: string,
  dateKey: string,
  notes: string
): Promise<void> {
  const path = `users/${userUid}/archives/${dateKey}`;
  try {
    await updateDoc(doc(db, 'users', userUid, 'archives', dateKey), {
      notes: clampString(notes, 1000, ''),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateArchivedMatchNote(
  userUid: string,
  dateKey: string,
  matchId: string,
  userNote: string
): Promise<void> {
  const safeMatchId = sanitizeId(matchId);
  const path = `users/${userUid}/archives/${dateKey}/matches/${safeMatchId}`;
  try {
    await updateDoc(
      doc(db, 'users', userUid, 'archives', dateKey, 'matches', safeMatchId),
      {
        userNote: clampString(userNote, 500, ''),
        updatedAt: serverTimestamp(),
      }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteArchivedDay(userUid: string, dateKey: string): Promise<void> {
  const matchesPath = `users/${userUid}/archives/${dateKey}/matches`;
  const archivePath = `users/${userUid}/archives/${dateKey}`;

  // Step 1: Delete child matches first while parent archive still exists (Master Gate check)
  let matchIds: string[] = [];
  try {
    const q = query(
      collection(db, 'users', userUid, 'archives', dateKey, 'matches'),
      where('ownerId', '==', userUid)
    );
    const snap = await getDocs(q);
    matchIds = snap.docs.map((d) => d.id);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, matchesPath);
  }

  const batchSize = 10;
  for (let i = 0; i < matchIds.length; i += batchSize) {
    const slice = matchIds.slice(i, i + batchSize);
    const batch = writeBatch(db);
    for (const id of slice) {
      batch.delete(doc(db, 'users', userUid, 'archives', dateKey, 'matches', id));
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, matchesPath);
    }
  }

  // Step 2: Delete parent archive document
  try {
    await deleteDoc(doc(db, 'users', userUid, 'archives', dateKey));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, archivePath);
  }
}

export function subscribeUserArchives(
  userUid: string,
  onData: (archives: DailyArchiveRecord[]) => void
): () => void {
  const path = `users/${userUid}/archives`;
  const q = query(
    collection(db, 'users', userUid, 'archives'),
    where('ownerId', '==', userUid)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs.map((d) => parseDailyArchiveDoc(d.data()));
      list.sort((a, b) => b.dateKey.localeCompare(a.dateKey));
      onData(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export function subscribeArchiveMatches(
  userUid: string,
  dateKey: string,
  onData: (matches: ArchivedMatchRecord[]) => void
): () => void {
  const path = `users/${userUid}/archives/${dateKey}/matches`;
  const q = query(
    collection(db, 'users', userUid, 'archives', dateKey, 'matches'),
    where('ownerId', '==', userUid)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs.map((d) => parseArchivedMatchDoc(d.data()));
      list.sort(
        (a, b) =>
          a.kickoffTimestamp - b.kickoffTimestamp ||
          a.leagueName.localeCompare(b.leagueName, 'it')
      );
      onData(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

function fmtNumCsv(val: number, decimals = 2): string {
  if (val < 0 && decimals === 2) return '';
  return val.toFixed(decimals);
}

function fmtSignedLineCsv(val: number, hasAsian: boolean): string {
  if (!hasAsian) return '';
  if (Math.abs(val) < 0.005) return '0';
  return val > 0 ? `+${val.toFixed(2)}` : val.toFixed(2);
}

function escapeCsvCell(raw: string): string {
  if (raw.includes(';') || raw.includes('"') || raw.includes('\n')) {
    return `"${raw.replace(/"/g, '""')}"`;
  }
  return raw;
}

export function exportArchivedRecordsToCSV(
  dateKey: string,
  records: Array<Omit<ArchivedMatchRecord, 'createdAtMs' | 'updatedAtMs'>>,
  filenamePrefix = 'quotappg_archivio'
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
    'Note',
  ];

  const lines = [headers.join(';')];

  for (const r of records) {
    const deltaPpg =
      r.homeOverallPPG >= 0 && r.awayOverallPPG >= 0
        ? (r.homeOverallPPG - r.awayOverallPPG).toFixed(2)
        : '';

    const deltaSplit =
      r.homeSplitPPG >= 0 && r.awaySplitPPG >= 0
        ? (r.homeSplitPPG - r.awaySplitPPG).toFixed(2)
        : '';

    const row = [
      r.dateKey,
      r.kickoffTime,
      r.country,
      r.leagueName,
      r.homeTeam,
      r.homeRank && r.homeRank > 0 ? String(r.homeRank) : '',
      r.awayTeam,
      r.awayRank && r.awayRank > 0 ? String(r.awayRank) : '',
      r.status === 'finished'
        ? 'Conclusa'
        : r.status === 'live'
          ? 'In corso'
          : r.status === 'postponed'
            ? 'Rinviata'
            : 'Programmata',
      r.homeScore >= 0 ? String(r.homeScore) : '',
      r.awayScore >= 0 ? String(r.awayScore) : '',
      r.finalResult,
      fmtNumCsv(r.homeOverallPPG),
      fmtNumCsv(r.awayOverallPPG),
      deltaPpg,
      fmtNumCsv(r.homeSplitPPG),
      fmtNumCsv(r.awaySplitPPG),
      deltaSplit,
      fmtNumCsv(r.odd1),
      fmtNumCsv(r.oddX),
      fmtNumCsv(r.odd2),
      fmtNumCsv(r.over25),
      fmtNumCsv(r.under25),
      fmtNumCsv(r.bttsYes),
      fmtNumCsv(r.bttsNo),
      r.ahBookmaker,
      fmtSignedLineCsv(r.ahOpenLine, r.hasAsian),
      fmtNumCsv(r.ahOpenHome),
      fmtNumCsv(r.ahOpenAway),
      fmtSignedLineCsv(r.ahCloseLine, r.hasAsian),
      fmtNumCsv(r.ahCloseHome),
      fmtNumCsv(r.ahCloseAway),
      fmtSignedLineCsv(r.ahLineDelta, r.hasAsian),
      r.ahLineShifted ? 'SI' : 'NO',
      r.userNote,
    ].map(escapeCsvCell);

    lines.push(row.join(';'));
  }

  // Semicolon-separated with UTF-8 BOM opens cleanly in Italian Excel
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

export function exportArchivedRecordsToJSON(
  dateKey: string,
  dateLabel: string,
  notes: string,
  records: Array<Omit<ArchivedMatchRecord, 'createdAtMs' | 'updatedAtMs'>>
): void {
  const payload = {
    app: 'QuotaPPG',
    dateKey,
    dateLabel,
    exportedAt: new Date().toISOString(),
    notes,
    totalMatches: records.length,
    matches: records,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `quotappg_archivio_${dateKey}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
