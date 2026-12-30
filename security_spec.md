# Security Specification — KasSaku Financial & Telegram Tracker

## 1. Data Invariants
1. **Owner-Only PII Isolation**: `/users/{userId}` stores PII (`email`, `telegramUsername`, `telegramChatId`). Only the verified owner (`request.auth.uid == userId`) can `get`, `create`, or `update` their profile. Blanket `list` on `/users` is denied.
2. **Relational Ownership**: Every transaction (`/users/{userId}/transactions/{transactionId}`) and budget (`/users/{userId}/budgets/{budgetId}`) must belong to an existing `/users/{userId}` parent document and strictly enforce `userId == request.auth.uid`.
3. **Strict Schema & Bounds**: Every string field has explicit `.size()` bounds; `amount` must be positive (`> 0`); `limitAmount` must be non-negative (`>= 0`); `type` is restricted to `['expense', 'income']`; `source` is restricted to `['telegram', 'dashboard']`.
4. **Immutable Ownership & Temporal Integrity**: `createdAt` and `userId`/`uid` are immutable after creation; `createdAt == request.time` on create and `updatedAt == request.time` on update.

## 2. The "Dirty Dozen" Payloads (Must Return PERMISSION_DENIED)
1. Unauthenticated `get` on `/users/userA/transactions/tx1`.
2. Cross-user `get` (`userB` reading `/users/userA`).
3. Cross-user `list` (`userB` querying `/users/userA/transactions`).
4. Shadow field injection (`isAdmin: true` or `extraField: "hack"`) on `UserProfile` create.
5. Unverified email write (`request.auth.token.email_verified == false`) on transaction create.
6. Spoofed `userId` (`userB` creating a doc in `/users/userA/transactions` with `userId: "userA"`).
7. Oversized ID poisoning (`transactionId` > 128 chars or invalid characters like `../etc`).
8. Negative transaction amount (`amount: -50000`) on create or update.
9. Invalid `source` enum (`source: "whatsapp"`) on transaction create.
10. Client-forged timestamp (`createdAt` != `request.time`) on transaction create.
11. Immutable `userId` / `createdAt` mutation on transaction update.
12. Ghost field on budget update (`affectedKeys()` containing unauthorized keys).
