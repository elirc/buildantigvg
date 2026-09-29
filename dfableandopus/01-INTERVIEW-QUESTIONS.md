# Interview questions on the GlobalWorkforce worker directory

Twenty-four questions in four groups, each marked junior or mid. Answer out loud first.

## Screening

### 1. Walk me through the data model. (junior)

`Tenant` is the workspace. `Company` belongs to a tenant and carries `@@unique([id, tenantId])` at `apps/api/prisma/schema.prisma:234`. `Worker` belongs to both through a composite relation, `@relation(fields: [companyId, tenantId], references: [id, tenantId])` at line 259, so a worker physically cannot point at another tenant's company even through raw SQL. `Worker` also declares `version Int @default(1)` at line 239 and `@@unique([tenantId, email])` at line 268, so an address is unique per workspace, not globally. `AuditLog` at line 493 stores `action`, `entityType`, `entityId`, `actorUserId` and a small `metadata` Json.

### 2. Trace a successful worker creation from browser to row. (junior)

`save` in `apps/web/src/App.tsx:113` posts `draft` through `request` in `apps/web/src/api.ts:10`, which attaches the bearer token held in memory. Express applies the request id and no-store headers (`apps/api/src/app.ts:12-24`) and the 32 kilobyte JSON limit (line 25). `AuthGuard` (`apps/api/src/auth.ts:150`) sets `request.actor`, then `WorkersController.create` at `apps/api/src/workers.ts:239` calls `Workers.create` at line 96: parse with `input.profile`, open `db.$transaction`, check the company, insert with `tenantId` taken from the actor at line 101 rather than the body, write `WORKER_CREATED`, and set `Location: /api/workers/<id>` at line 245. Nest returns 201.

### 3. Where is the validation boundary, and why `.strict()`? (junior)

`apps/api/src/validation.ts`. `profile` at line 4 ends in `.strict()` at line 21, so an unknown key is an error rather than ignored. That is what stops a client sending `tenantId` or `employmentStatus` to escalate. The test `rejects invalid or caller-owned fields %j` at `apps/api/test/workers.spec.ts:205` covers `{ tenantId: "spoof" }` and `{ employmentStatus: "ACTIVE" }`, expecting 400 and asserting no worker and no audit row were written.

### 4. How does the API know which tenant the caller belongs to? (junior)

Never from the request. `AuthService.authenticate` at `apps/api/src/auth.ts:109` matches the bearer token with a character-class regex capped at 4096 characters, verifies HS256 with a pinned issuer and audience, then reloads the user and tenant from the database at line 127 and rejects an inactive account or workspace. `rechecks suspended users and tenants after token issuance` (`apps/api/test/workers.spec.ts:156`) suspends each in turn and expects 401 with an unchanged token.

### 5. What does `GET /api/workers` return, and how is it paginated? (junior)

`Workers.list` at `apps/api/src/workers.ts:29` parses with `input.query`, also `.strict()` (`apps/api/src/validation.ts:48`), capping `limit` at 50 and `page` at 10000 (lines 41-42). It runs `count` and `findMany` in one `$transaction` at `{ isolationLevel: "RepeatableRead" }` (line 53) so `total` and `items` describe one snapshot, orders by `[{ createdAt: "desc" }, { id: "asc" }]` (line 48) for a total sort, and returns `{ items, total, page, limit }`.

### 6. Which status codes does this API use, and when? (junior)

201 create, 200 read, update and status change, 400 from `ZodError` (`apps/api/src/errors.ts:20`), 401 and 403 from the guard, 404 when the row is outside the tenant, 409 for every concurrency and domain refusal, 413 for an oversized body (`apps/api/src/errors.ts:37`), 429 from the sign-in limiter (`apps/api/src/auth.ts:61`), 500 with the fixed text `The operation failed. No success was confirmed.` (`apps/api/src/errors.ts:18`).

### 7. Why does a foreign worker id return 404 rather than 403? (mid)

403 would confirm the record exists. Every item operation puts `tenantId: actor.tenantId` in the `where` (`apps/api/src/workers.ts:59`, `113`, `145`, `180`), so a foreign id matches nothing. `hides foreign workers for every item operation and excludes foreign audit` (`apps/api/test/workers.spec.ts:265`) asserts 404 on GET, PUT, status and DELETE with the other tenant's token, plus `total: 0` on list and `[]` on audit.

## Deep dive

### 8. Describe the concurrency bug this design prevents. (mid)

The lost update. Two editors load revision 1; without a guard the second write silently overwrites the first and the row looks healthy because `version` incremented twice. The fix is a conditional write: `tx.worker.updateMany` at `apps/api/src/workers.ts:119` puts `version`, `tenantId` and `employmentStatus: { not: "TERMINATED" }` in the `where`, sets `version: { increment: 1 }`, and line 128 checks `if (result.count !== 1)` before throwing `ConflictException`. `allows exactly one competing versioned update` (`apps/api/test/workers.spec.ts:337`) fires two concurrent PUTs at version 1 and asserts sorted statuses `[200, 409]`, a final version of 2 and 2 audit rows.

### 9. Why `updateMany` rather than `update`? (mid)

`update` needs a unique `where` and throws `P2025` on a miss, conflating "not found" with "stale". `updateMany` accepts arbitrary predicates, which is what lets `version` join the clause, and returns `{ count }` so the service decides what a zero means. The same shape appears in `transition` (line 154) and `deleteMany` in `remove` (line 187).

### 10. Line 116 already throws on a terminated worker. Why is the predicate at line 124 there too? (mid)

Line 116 is a read inside the transaction; line 124 is part of the write. Serially they agree. Concurrently, someone can terminate between the read at line 112 and the write at line 119, and only the predicate stops that edit. `astraupskill/03b-BREAK-IT.md` step 3 is honest about it: delete line 124 and all 29 tests still pass. That guard is proven by reasoning, not by a test, and writing the test is on my list.

### 11. What breaks if you delete `version,` at line 123? (mid)

The second concurrent PUT stops conflicting and overwrites the first. `allows exactly one competing versioned update` fails on the `[200, 409]` assertion, and `updates a profile and rejects a stale proposal without another audit` (`apps/api/test/workers.spec.ts:320`) ends with `firstName` equal to `Stale` instead of `Grace`.

### 12. What breaks if you delete `tenantId: actor.tenantId` from `get` at line 59? (mid)

`get` returns another tenant's worker with 200, a data leak rather than a crash. Every list assertion still passes because `list` builds its own `where` at line 32. That is why the cross-tenant test exercises GET, PUT, status and DELETE separately instead of trusting one of them.

### 13. Where is the transaction boundary, and what proves it holds? (mid)

Each mutation wraps the company check, the row write, the re-read and the audit insert in one `db.$transaction` callback (`apps/api/src/workers.ts:98`, `111`, `143`, `178`). `rolls back profile changes when the database rejects its audit insert` (`apps/api/test/workers.spec.ts:417`) installs a PostgreSQL `BEFORE INSERT` trigger that raises on `WORKER_UPDATED`, expects 500, then asserts `firstName` is still `Ada` and `auditLog.count()` is still 1. It also asserts the body contains no `synthetic` text and that `requestId` matches the `x-request-id` header.

### 14. Two clients create the same email at once. What happens? (mid)

The database decides. `@@unique([tenantId, email])` rejects the loser with `P2002`, mapped to 409 `A worker with this email already exists in this workspace.` at `apps/api/src/errors.ts:48`. Because the audit insert shares the transaction, the loser leaves no audit row. `admits one concurrent duplicate creation and one audit` (`apps/api/test/workers.spec.ts:228`) asserts `[201, 409]`, one worker and one audit row. Email is lowercased by the transform at `apps/api/src/validation.ts:13`, so casing does not dodge the constraint.

### 15. Is creation idempotent? (mid)

No, and that is a stated gap. `astraupskill/VERIFICATION.md` records "There is no create-idempotency receipt", and `astraupskill/05-PRACTICE.md` exercise 5 designs one. A client that commits a create and loses the response retries into the unique email index and gets 409, which says the address is taken but not that the existing worker is the one it created. The fix is a per-tenant idempotency key plus a payload fingerprint and a retained response, committed in the same transaction.

### 16. Why does the status change live on its own route? (mid)

Because status is a graph, not free text. `transitions` at `apps/api/src/validation.ts:49` declares DRAFT to ONBOARDING, ONBOARDING to ACTIVE or TERMINATED, ACTIVE to PAUSED or TERMINATED, PAUSED to ACTIVE or TERMINATED, TERMINATED to nothing. `Workers.transition` checks membership at `apps/api/src/workers.ts:152` and refuses with 409. Keeping status out of `profile` means the editable form cannot express an illegal state at all.

### 17. Why can only some workers be deleted? (mid)

`remove` refuses unless `employmentStatus === "DRAFT"` and `userId` is null (`apps/api/src/workers.ts:183`), and the `deleteMany` at line 187 repeats every condition as a predicate so the check is atomic. Beyond that the database refuses: child tables use `ON DELETE NO ACTION` (`apps/api/prisma/migrations/202609090001_worker_directory/migration.sql:463`), so Prisma raises `P2003`, mapped to 409 at `apps/api/src/errors.ts:52`. `protects linked draft history with a database foreign key` (`apps/api/test/workers.spec.ts:404`) proves it.

### 18. How does the front end avoid losing typing on a 409? (mid)

`App.tsx` splits state: `editing` holds the saved worker including its version, `draft` holds the form text. The PUT body is `{ ...draft, version: editing.version }` at `apps/web/src/App.tsx:124`, so the version checked is the one loaded. The `catch` at line 131 only sets an error string, so the form stays open untouched. Replacing it is a separate confirmed action, `refreshDraft` at line 185, whose prompt warns the user to copy their text first. Auto-retrying would silently overwrite the other editor.

## Behavioral

### 19. Tell me about a correctness bug your tests did not catch. (mid)

Situation: two overlapping terminated-worker guards in the update path. Task: decide whether the predicate at `apps/api/src/workers.ts:124` was dead code. Action: I removed it and all 29 API tests still passed, so I reasoned through the interleaving and found the uncovered case, a terminate committing between the read at line 112 and the write at line 119. Result: the guard stayed and the gap is documented in `astraupskill/03b-BREAK-IT.md` step 3 with the missing test specified. Saying "our tests do not cover this" beats deleting the line.

### 20. Tell me about choosing to fail loudly instead of recovering automatically. (mid)

Situation: a second editor's save arrives with a stale version. Task: decide the behavior. Action: return 409 with `Worker changed elsewhere. Reload current data before retrying; keep your draft.` (`apps/api/src/workers.ts:130`) and keep the form. Result: the Playwright scenario `two-tab stale edit retains its form until explicit current-data reload` (`e2e/workers.spec.ts:67`) passes, and the API test at `apps/api/test/workers.spec.ts:320` confirms the persisted name is `Grace` with exactly two audit rows. An automatic retry would have been green and lossy.

### 21. Tell me about making a failure reproducible. (mid)

Situation: I claimed the audit insert and the worker update were atomic but had no evidence. Task: prove rollback with a real database failure, not a mock. Action: in `apps/api/test/workers.spec.ts:417` I created a PostgreSQL function and `BEFORE INSERT` trigger that raises only for `WORKER_UPDATED`, ran a real PUT, and dropped both in a `finally`. Result: one test now covers atomicity, error redaction and request correlation together.

### 22. Tell me about reporting a limit instead of a success. (junior)

Situation: writing `astraupskill/VERIFICATION.md` after the runs. Task: describe what was actually proven. Action: I recorded that the 37-check roll-up in `astraupskill/evidence/results.json` composes two separate runs, the 29-test API run in `evidence/fourth/` and the browser run in `evidence/browser/`, and that the Docker configuration was never executed because no daemon was available. Result: a reviewer can tell which claims have evidence behind them.

## Follow-ups the interviewer asks next

### F1. "Why 409 rather than 412 with an ETag?" (mid)

412 with `If-Match` is the more RESTful shape and `version` maps cleanly to a weak ETag. This project puts `version` in the JSON body instead (`apps/api/src/validation.ts:23`), which also lets the DELETE body carry one (`deletion`, line 30). Cost: the contract is not proxy-visible or cacheable. Benefit: one validation schema, no header plumbing, and the client just sends `editing.version`.

### F2. "The sign-in limiter is a Map. What about two instances?" (mid)

It stops being a limit. `attempts` at `apps/api/src/auth.ts:42` is per process, so N instances give N times the budget and a restart clears it. It is keyed on `req.socket.remoteAddress` (line 164), so a proxy collapses every client into one bucket. The eviction loop at lines 54-55 and the 10000 entry cap at line 56 stop it leaking memory, but a real deployment needs a shared store. `astraupskill/VERIFICATION.md` names the absence of distributed throttling.

### F3. "You reload the user on every request. Is that a query per call?" (mid)

Yes, one indexed `user.findUnique` with the tenant included (`apps/api/src/auth.ts:127`). That buys request-time revocation, which the suspension test relies on. The cheaper option is trusting the claims for the 30 minute lifetime set at line 101, which makes suspension take up to 30 minutes. For a directory with a handful of operators, a primary key lookup is not the bottleneck.

### F4. "Your search is `contains` with `mode: 'insensitive'`. Does that scale?" (mid)

No. The OR over `firstName`, `lastName` and `email` at `apps/api/src/workers.ts:36` compiles to `ILIKE '%q%'`, which cannot use the b-tree indexes at `apps/api/prisma/schema.prisma:269-272`. At a few thousand rows per tenant it is fine; past that it needs a trigram index or a generated `tsvector`. The 100 character bound on `q` (`apps/api/src/validation.ts:43`) limits abuse, not the scan.
