# Stories, resume bullets and the spoken summary

## Story 1: the lost update in the worker editor

**Situation.** Two operators open Ada Learner at revision 1. With a read-then-write update, the second save overwrites the first and nothing shows it, because `version` still increments.

**Task.** Make the second save fail, without a locking scheme operators would have to understand.

**Action.** I made the write conditional. `Workers.update` sends `tx.worker.updateMany` with `id`, `tenantId`, `version` and `employmentStatus: { not: "TERMINATED" }` in the `where` and `version: { increment: 1 }` in the data (`apps/api/src/workers.ts:119-127`), then throws `ConflictException` unless `result.count` is 1 (line 128). The client never invents the version: the PUT body is `{ ...draft, version: editing.version }` (`apps/web/src/App.tsx:124`).

**Result.** `allows exactly one competing versioned update` (`apps/api/test/workers.spec.ts:337`) fires two simultaneous PUTs at version 1 and asserts sorted statuses `[200, 409]`, version 2 and 2 audit rows.

## Story 2: proving the audit row and the profile change are atomic

**Situation.** Every accepted mutation writes an `AuditLog` row through `Workers.audit` (`apps/api/src/workers.ts:78-95`), and the claim was that both commit together or not at all. Nothing proved it.

**Task.** Prove the rollback with a real database failure, not a mock, and confirm nothing leaks to the browser.

**Action.** In `apps/api/test/workers.spec.ts:417` I create a PostgreSQL function and a `BEFORE INSERT` trigger on `"AuditLog"` raising `synthetic audit failure` only for `action = 'WORKER_UPDATED'`, send a real PUT, and drop both in a `finally`.

**Result.** The test asserts 500, `firstName` still `Ada`, `auditLog.count()` still 1, no `synthetic` text in the body, and `body.requestId` equal to the `x-request-id` header set at `apps/api/src/app.ts:19`. One test covers atomicity, redaction and correlation.

## Story 3: keeping the tenant boundary out of client hands

**Situation.** One database holds several tenants. A caller who learns another tenant's worker UUID must get nothing back, and a caller who posts `tenantId` must not be able to move a record.

**Task.** Enforce the boundary at three independent layers instead of trusting one.

**Action.** The guard resolves the tenant from the reloaded user row, never the request (`apps/api/src/auth.ts:127-146`). Zod `profile` is `.strict()`, so an extra key is a 400 (`apps/api/src/validation.ts:21`). Every item query carries `tenantId: actor.tenantId` (`apps/api/src/workers.ts:59`, `113`, `145`, `180`), backed by `Worker_companyId_tenantId_fkey` (`apps/api/prisma/migrations/202609090001_worker_directory/migration.sql:442`).

**Result.** `hides foreign workers for every item operation and excludes foreign audit` (`apps/api/test/workers.spec.ts:265`) asserts 404 on all four item operations, `total: 0` on list and `[]` on audit. `rejects cross-tenant company assignment in API and database` (line 294) asserts 409 through the API and a raw Prisma `create` rejected with `code: "P2003"`, so the guarantee survives a bypassed application layer.

## Resume bullets

- Built a multi-tenant worker directory (NestJS 10, Prisma 5, PostgreSQL 18, React 19) with optimistic concurrency on an integer `version` column; two concurrent updates resolve to exactly one 200 and one 409, verified by 29 Jest integration tests and 8 Playwright scenarios.
- Enforced tenant isolation at three layers (guard-resolved actor, strict Zod schemas rejecting caller-supplied `tenantId`, composite `(companyId, tenantId)` foreign key), proving the database layer by asserting a raw cross-tenant insert fails with Prisma `P2003`.
- Paired every accepted mutation with an audit row inside one Prisma `$transaction`; proved rollback with a temporary PostgreSQL `BEFORE INSERT` trigger forcing the audit insert to fail, confirming the profile change reverts and no database text reaches the client.
- Modeled employment lifecycle as an explicit transition table enforced on a dedicated status endpoint, making TERMINATED a read-only terminal state and limiting deletion to unlinked drafts.
- Shipped a React editor separating the loaded record from unsaved form text, so a 409 keeps the user's typing and reloading the saved record is an explicit confirmed action, not a silent rebase.

## Sixty-second spoken summary

GlobalWorkforce is a worker directory for an employer-of-record workspace: a React single-page app over a NestJS API, Prisma and PostgreSQL. The interesting part is not the CRUD, it is what happens when two people edit the same person at once. Every worker row carries an integer version, and the update is a conditional `updateMany` whose `where` includes the id, the tenant, the expected version and a not-terminated predicate; the service checks the affected row count rather than assuming success. One writer gets 200, the other gets 409 and keeps their draft. Each accepted change writes an audit row in the same transaction, which I proved by installing a PostgreSQL trigger that rejects the audit insert and asserting the profile change rolled back. Tenancy is enforced at the guard, at strict Zod schemas, and at a composite foreign key, so even a raw write cannot cross workspaces. It is verified by 29 API integration tests and eight browser scenarios. What it does not do: no idempotency key on create, in-process sign-in throttling only, and a token held in memory so a reload signs you out.

## What I would do next

1. Write the missing test from `astraupskill/03b-BREAK-IT.md` step 3: two transactions where one terminates a worker between the other's read at `apps/api/src/workers.ts:112` and its write at line 119.
2. Add create idempotency (`astraupskill/05-PRACTICE.md` exercise 5): a per-tenant request key, a payload fingerprint and a retained response, committed with the worker and the audit row.
3. Move the sign-in limiter off the in-process `Map` at `apps/api/src/auth.ts:42` to a shared store, keyed on a trusted forwarded address, not `req.socket.remoteAddress`.
4. Replace offset with keyset pagination on `(createdAt, id)`; the index at `apps/api/prisma/schema.prisma:269` and the total ordering at `apps/api/src/workers.ts:48` already exist.
