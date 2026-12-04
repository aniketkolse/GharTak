# GharTak Firestore Security Specification

## 1. Data Invariants
1. **Default Deny**: Any unmatched path is denied (`allow read, write: if false`).
2. **Ephemeral Transit Reports (`/reports/{reportId}`)**:
   - Contains zero PII (no email, phone, or home address).
   - Must enforce `isPublic == true`, `authorId == request.auth.uid`, `createdAt == request.time`, bounded string lengths matching `firebase-blueprint.json`, valid `problemType` enum (including `CROWDED` and `SIGN_UNCLEAR`), and `confirmations == 1` on create.
   - Public `get` and `list` are strictly gated by `resource.data.isPublic == true`.
   - Updates are restricted to verified users incrementing `confirmations` by `+1` (`affectedKeys().hasOnly(['confirmations', 'updatedAt'])`) or Team Admin moderation.
   - Deletes are restricted to document author or Team Admin.
3. **Official Agency Replies (`/replies/{replyId}`)**:
   - Public `get` and `list` gated by `resource.data.isPublic == true`.
   - Writes strictly restricted to verified Team Admin / City Desk officials (`isAdmin()`).
4. **Verified Station Metadata (`/verified_stations/{stationId}`)**:
   - Public `get` and `list` gated by `resource.data.isPublic == true`.
   - Writes strictly restricted to verified Team Admin (`isAdmin()`).
5. **Private Saved Routes (`/users/{userId}/saved_routes/{routeId}`)**:
   - Strictly isolated to `request.auth.uid == userId` with verified email.
   - Immutable `userId` and `createdAt == request.time`.
6. **Weekly Civic Aggregates (`/weekly_aggregates/{weekId}`)**:
   - Public read only when `resource.data.isPublic == true`.
   - Write restricted strictly to Team Admin (`isAdmin()`).

## 2. The "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. Unauthenticated create on `/reports/rep1`
2. Unverified email create on `/reports/rep1`
3. Shadow field injection (`isVerified: true`) on `/reports/rep1`
4. Identity spoofing (`authorId: "other-user"`) on `/reports/rep1`
5. Invalid path ID (`../etc/passwd` or >128 chars) on `/reports/{reportId}`
6. Oversized `summary` (>280 chars) Denial-of-Wallet write on `/reports/rep1`
7. Client-forged `createdAt` (not equal to `request.time`) on `/reports/rep1`
8. Invalid `problemType` (`"FREE_TEXT"`) on `/reports/rep1`
9. Malicious update altering `stationId` or `authorId` on `/reports/rep1`
10. Jumping `confirmations` from 1 to 999 on `/reports/rep1`
11. Cross-user read of `/users/otherUid/saved_routes/r1`
12. Non-admin write to `/weekly_aggregates/2026-W49`, `/replies/r1`, or `/verified_stations/maan`
