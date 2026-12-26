# Security Specification — Dropframe

## 1. Data Invariants
1. **Public Read Access (No Login Required):** Every document in `/drops/{dropId}` and `/drops/{dropId}/chunks/{chunkId}` carries `visibility == 'public'` and is intentionally readable (`get`, `list`) by any visitor, whether signed in or not.
2. **No PII in Public Docs:** Public documents contain only `ownerId` (opaque UID) and `ownerName` (display label). Emails, phone numbers, and private metadata are never stored in Firestore.
3. **Verified Authenticated Writes:** Only signed-in users with `request.auth.token.email_verified == true` may create, update, or delete their own drops and chunks.
4. **Master Gate Sync:** Every chunk in `/drops/{dropId}/chunks/{chunkId}` must match the parent drop's `dropId` and `ownerId` (enforced via `getAfter` on create for atomic batched writes, and `get` on delete/update).
5. **Immutability & Temporal Integrity:** `id`, `type`, `visibility`, `ownerId`, and `createdAt` cannot be modified after creation. `createdAt` and `updatedAt` must equal `request.time`.
6. **Strict Payload Boundaries:** Strict `hasAll`/`hasOnly` keys, exact types, `.size()` caps on every string and array (`tags.size() <= 8`, `title <= 120`, `bodyText <= 20000`, `previewDataUrl <= 60000`, chunk `data <= 240000`, `chunkCount` in `0..8`).

## 2. The "Dirty Dozen" Attack Payloads (All Must Return `PERMISSION_DENIED`)
1. **Unauthenticated Create:** Anonymous visitor tries `setDoc('/drops/d1', ...)` → denied (`request.auth != null`).
2. **Identity Spoofing:** User A creates a drop with `ownerId: 'userB'` → denied (`data.ownerId == request.auth.uid`).
3. **Shadow Field Injection:** Valid create payload plus `isAdmin: true` → denied (`hasOnly`).
4. **Unverified Email Write:** Signed-in user with `email_verified: false` creates a drop → denied.
5. **ID Poisoning:** Create `/drops/<150-char junk id>` → denied (`isValidId`).
6. **Oversized Text Body:** Drop with `bodyText` of 25,000 chars → denied (`size() <= 20000`).
7. **Unbounded Tags Array:** Drop with 12 tags or non-string first element → denied (`tags.size() <= 8 && tags[0] is string`).
8. **Cross-Owner Update:** User B tries to edit User A's drop title → denied (`existing().ownerId == request.auth.uid`).
9. **Cross-Owner Delete:** User B tries to delete User A's drop or chunk → denied.
10. **Immutable Field Tampering:** Owner updates `createdAt`, `ownerId`, or `type` → denied (`affectedKeys().hasOnly(['title','bodyText','isMonospace','tags','updatedAt'])`).
11. **Client Timestamp Forgery:** Owner sets `createdAt: Timestamp(2020-01-01)` → denied (`incoming().createdAt == request.time`).
12. **Orphaned / Oversized Chunk:** User creates chunk under another user's drop or with `data` of 300,000 bytes → denied (`getAfter` parent owner check + `size() <= 240000`).
