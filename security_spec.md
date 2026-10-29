# QuotaPPG Firestore Security Specification (Phase 0 Security TDD)

## 1. Data Invariants & Relationship Mapping

1. **Master Source of Truth (`DailyArchive`)**:
   - Path: `/users/{userId}/archives/{dateKey}`
   - Every archive document belongs strictly to a single authenticated & email-verified Google user (`request.auth.uid == userId && request.auth.token.email_verified == true`).
   - `ownerId` inside the payload MUST match both `request.auth.uid` and `{userId}`.
   - `dateKey` inside the payload MUST match `{dateKey}` and conform to `^[0-9]{4}-[0-9]{2}-[0-9]{2}$` (`size() == 10`).
   - No PII (emails, phone numbers, addresses) is stored in any document; access is strictly isolated to `isVerifiedOwner(userId)`.
   - `createdAt` and `updatedAt` MUST equal `request.time`; `ownerId`, `dateKey`, and `createdAt` are immutable on updates.

2. **Relational Child Collection (`ArchivedMatch`)**:
   - Path: `/users/{userId}/archives/{dateKey}/matches/{matchId}`
   - Master Gate: Single-document operations (`get`, `create`, `update`, `delete`) require the parent `/users/{userId}/archives/{dateKey}` document to exist and have `data.ownerId == request.auth.uid`.
   - `allow list` enforces `isVerifiedOwner(userId) && resource.data.ownerId == request.auth.uid` with zero `get()`/`exists()` calls (preventing O(n) read amplification while blocking cross-user query scraping).
   - **Terminal State Locking**: Once an `ArchivedMatch` reaches `status == 'finished'`, ALL subsequent updates to that document are denied (`existing().status != 'finished'`), preventing tampering with finalized match outcomes (`homeScore`, `awayScore`, `finalResult`).

---

## 2. The "Dirty Dozen" Adversarial Payloads

1. **Payload 1 (Identity Spoofing on Archive Create)**: Authenticated user `uid_attacker` writes to `/users/uid_victim/archives/2026-10-29` setting `ownerId: "uid_victim"`. -> `PERMISSION_DENIED`.
2. **Payload 2 (Unverified Email Token)**: User with `email_verified: false` attempts to create `/users/uid_unverified/archives/2026-10-29`. -> `PERMISSION_DENIED`.
3. **Payload 3 (Shadow / Ghost Field Injection)**: Owner creates `DailyArchive` with valid fields plus `"isAdmin": true`. -> `PERMISSION_DENIED` (`hasOnly` check).
4. **Payload 4 (Orphaned Subcollection Write)**: Owner attempts to create `/users/uid_owner/archives/2026-10-30/matches/m1` when `/users/uid_owner/archives/2026-10-30` does not exist. -> `PERMISSION_DENIED` (`exists()` + `get()` Master Gate).
5. **Payload 5 (ID Poisoning / Oversized Path ID)**: Owner creates `/users/uid_owner/archives/2026-10-29/matches/<200-char-junk-id>`. -> `PERMISSION_DENIED` (`isValidId` check).
6. **Payload 6 (Resource Exhaustion / 1MB String in Notes)**: Owner updates `DailyArchive.notes` with a 5,000-character string (`maxLength` is 1000). -> `PERMISSION_DENIED` (`isValidDailyArchive` check).
7. **Payload 7 (Forged Client Timestamp)**: Owner creates `DailyArchive` with `createdAt: Timestamp.fromMillis(1700000000000)` instead of `serverTimestamp()`. -> `PERMISSION_DENIED` (`createdAt == request.time`).
8. **Payload 8 (Immortal Field Mutation)**: Owner updates `DailyArchive` changing `createdAt` or `ownerId`. -> `PERMISSION_DENIED` (immutability + `affectedKeys().hasOnly(...)`).
9. **Payload 9 (Terminal State Tampering)**: Owner attempts to update `homeScore` from `2` to `0` on an `ArchivedMatch` whose existing `status` is `'finished'`. -> `PERMISSION_DENIED` (`existing().status != 'finished'`).
10. **Payload 10 (Value Poisoning on Update)**: Owner updates whitelisted field `finishedCount` on `DailyArchive` with a string `"ten"` or negative integer `-5`. -> `PERMISSION_DENIED` (`isValidDailyArchive(incoming())` wraps `allow update`).
11. **Payload 11 (Invalid Enum State Shortcutting)**: Owner creates `ArchivedMatch` with `status: "hacked"` or `finalResult: "W"`. -> `PERMISSION_DENIED` (`enum` validation).
12. **Payload 12 (Cross-Tenant List Scraping)**: Authenticated user `uid_attacker` executes `getDocs(collection(db, 'users/uid_victim/archives'))` without or with `where('ownerId', '==', 'uid_victim')`. -> `PERMISSION_DENIED` (`isVerifiedOwner(userId) && resource.data.ownerId == request.auth.uid`).
