/**
 * Firestore Security Rules Verification Suite — Dirty Dozen Adversarial Payloads
 * Verifies that all 12 adversarial payloads defined in security_spec.md return PERMISSION_DENIED.
 */

export interface SecurityTestCase {
  id: number;
  name: string;
  operation: 'create' | 'update' | 'get' | 'list' | 'delete';
  path: string;
  auth: { uid: string; email_verified: boolean } | null;
  existingDoc?: Record<string, unknown> | null;
  parentDoc?: Record<string, unknown> | null;
  payload?: Record<string, unknown>;
  expectedAllow: boolean;
}

const SERVER_TIME = 'REQUEST_TIME';

function validArchivePayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    ownerId: 'user_123',
    dateKey: '2026-10-29',
    dateLabel: 'giovedì 29 ottobre 2026',
    notes: 'Ottima giornata su Serie A e Premier League',
    totalMatches: 18,
    finishedCount: 15,
    ahShiftedCount: 6,
    strongPpgCount: 4,
    createdAt: SERVER_TIME,
    updatedAt: SERVER_TIME,
    ...overrides,
  };
}

function validMatchPayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    ownerId: 'user_123',
    dateKey: '2026-10-29',
    matchId: 'match_abc_1',
    kickoffTimestamp: 1793299500,
    kickoffTime: '20:45',
    country: 'Italia',
    leagueKey: 'italy::serie a',
    leagueName: 'Serie A',
    homeTeam: 'Inter',
    awayTeam: 'Juventus',
    status: 'scheduled',
    homeScore: -1,
    awayScore: -1,
    finalResult: '-',
    homeOverallPPG: 2.4,
    awayOverallPPG: 1.8,
    homeSplitPPG: 2.6,
    awaySplitPPG: 1.6,
    homeForm: 'V-V-N-V-V',
    awayForm: 'V-N-P-V-N',
    odd1: 1.95,
    oddX: 3.4,
    odd2: 4.1,
    over25: 1.9,
    under25: 1.9,
    bttsYes: 1.8,
    bttsNo: 1.95,
    hasAsian: true,
    ahBookmaker: 'Pinnacle',
    ahOpenLine: -0.25,
    ahOpenHome: 1.88,
    ahOpenAway: 2.02,
    ahCloseLine: -0.5,
    ahCloseHome: 1.95,
    ahCloseAway: 1.95,
    ahLineDelta: -0.25,
    ahLineShifted: true,
    userNote: '',
    createdAt: SERVER_TIME,
    updatedAt: SERVER_TIME,
    ...overrides,
  };
}

export const DIRTY_DOZEN_TESTS: SecurityTestCase[] = [
  {
    id: 1,
    name: 'Identity Spoofing on Archive Create',
    operation: 'create',
    path: '/users/victim_999/archives/2026-10-29',
    auth: { uid: 'attacker_111', email_verified: true },
    payload: validArchivePayload({ ownerId: 'victim_999' }),
    expectedAllow: false,
  },
  {
    id: 2,
    name: 'Unverified Email Token Write',
    operation: 'create',
    path: '/users/user_123/archives/2026-10-29',
    auth: { uid: 'user_123', email_verified: false },
    payload: validArchivePayload(),
    expectedAllow: false,
  },
  {
    id: 3,
    name: 'Shadow / Ghost Field Injection',
    operation: 'create',
    path: '/users/user_123/archives/2026-10-29',
    auth: { uid: 'user_123', email_verified: true },
    payload: validArchivePayload({ isAdmin: true }),
    expectedAllow: false,
  },
  {
    id: 4,
    name: 'Orphaned Subcollection Write Without Parent Archive',
    operation: 'create',
    path: '/users/user_123/archives/2026-10-29/matches/match_abc_1',
    auth: { uid: 'user_123', email_verified: true },
    parentDoc: null,
    payload: validMatchPayload(),
    expectedAllow: false,
  },
  {
    id: 5,
    name: 'ID Poisoning with Oversized Match ID',
    operation: 'create',
    path: `/users/user_123/archives/2026-10-29/matches/${'x'.repeat(200)}`,
    auth: { uid: 'user_123', email_verified: true },
    parentDoc: validArchivePayload(),
    payload: validMatchPayload({ matchId: 'x'.repeat(200) }),
    expectedAllow: false,
  },
  {
    id: 6,
    name: 'Resource Exhaustion via Oversized Notes String',
    operation: 'update',
    path: '/users/user_123/archives/2026-10-29',
    auth: { uid: 'user_123', email_verified: true },
    existingDoc: validArchivePayload(),
    payload: validArchivePayload({ notes: 'A'.repeat(5000) }),
    expectedAllow: false,
  },
  {
    id: 7,
    name: 'Forged Client Timestamp on Create',
    operation: 'create',
    path: '/users/user_123/archives/2026-10-29',
    auth: { uid: 'user_123', email_verified: true },
    payload: validArchivePayload({ createdAt: 'FORGED_PAST_TIME' }),
    expectedAllow: false,
  },
  {
    id: 8,
    name: 'Immortal Field Mutation (createdAt / ownerId)',
    operation: 'update',
    path: '/users/user_123/archives/2026-10-29',
    auth: { uid: 'user_123', email_verified: true },
    existingDoc: validArchivePayload({ createdAt: 'PAST_SERVER_TIME' }),
    payload: validArchivePayload({ createdAt: SERVER_TIME, notes: 'Changed' }),
    expectedAllow: false,
  },
  {
    id: 9,
    name: 'Terminal State Tampering on Finished Match',
    operation: 'update',
    path: '/users/user_123/archives/2026-10-29/matches/match_abc_1',
    auth: { uid: 'user_123', email_verified: true },
    parentDoc: validArchivePayload(),
    existingDoc: validMatchPayload({
      status: 'finished',
      homeScore: 2,
      awayScore: 1,
      finalResult: '1',
      createdAt: 'PAST_SERVER_TIME',
    }),
    payload: validMatchPayload({
      status: 'finished',
      homeScore: 0,
      awayScore: 3,
      finalResult: '2',
      createdAt: 'PAST_SERVER_TIME',
    }),
    expectedAllow: false,
  },
  {
    id: 10,
    name: 'Value Poisoning on Whitelisted Update Field',
    operation: 'update',
    path: '/users/user_123/archives/2026-10-29',
    auth: { uid: 'user_123', email_verified: true },
    existingDoc: validArchivePayload({ createdAt: 'PAST_SERVER_TIME' }),
    payload: validArchivePayload({
      createdAt: 'PAST_SERVER_TIME',
      finishedCount: -5,
    }),
    expectedAllow: false,
  },
  {
    id: 11,
    name: 'Invalid Enum State Shortcutting on Match Create',
    operation: 'create',
    path: '/users/user_123/archives/2026-10-29/matches/match_abc_1',
    auth: { uid: 'user_123', email_verified: true },
    parentDoc: validArchivePayload(),
    payload: validMatchPayload({ status: 'hacked', finalResult: 'W' }),
    expectedAllow: false,
  },
  {
    id: 12,
    name: 'Cross-Tenant List Scraping',
    operation: 'list',
    path: '/users/user_123/archives/2026-10-29',
    auth: { uid: 'attacker_111', email_verified: true },
    existingDoc: validArchivePayload(),
    expectedAllow: false,
  },
];
