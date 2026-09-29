# Now scale it: system design follow-ups

Seven questions an interviewer asks once the CRUD answer lands. Each starts from what GlobalWorkforce does today.

## The request path today

```
Browser (apps/web/src/App.tsx)
  |  token in React state only, no localStorage  (App.tsx:93)
  v
request() ---- fetch /api/... + Bearer ----------> (apps/web/src/api.ts:16)
  |
  v
Express middleware        requestId, no-store, nosniff   (app.ts:12-24)
  |                       json({ limit: "32kb" })        (app.ts:25)
  v
AuthGuard --> AuthService.authenticate                   (auth.ts:150, 109)
  |             verify HS256 -> reload User+Tenant -> Actor
  v
WorkersController                                        (workers.ts:220)
  v
Workers.<op> --> zod parse --> db.$transaction {
  |                              company check   (workers.ts:65)
  |                              conditional write w/ version
  |                              re-read
  |                              auditLog.create (workers.ts:85)
  |                            }
  v
PostgreSQL  Worker.version | @@unique(tenantId,email) | FK(companyId,tenantId)
  ^
  |__ ApiErrors filter maps ZodError/HttpException/P2002/P2003/P2025
      to 400/409/404 with { error, requestId }           (errors.ts:11)
```

Single Nest process, single PostgreSQL, no cache, no queue, no background worker.

## 1. How do you take this multi-tenant design to a thousand tenants?

Today tenancy is a discriminator column: `tenantId` on `Worker`, `Company`, `AuditLog`, enforced in application predicates (`apps/api/src/workers.ts:32`, `59`, `113`) and in the composite foreign key `Worker_companyId_tenantId_fkey` (`apps/api/prisma/migrations/202609090001_worker_directory/migration.sql:442`). That scales fine to a thousand tenants; the risk is not capacity, it is a single forgotten `where`, which `astraupskill/03b-BREAK-IT.md` step 2 demonstrates costs you a cross-tenant read with the whole suite still green.

The next step is defense in depth, not a rewrite: PostgreSQL row level security with a `SET LOCAL app.tenant_id` issued at the start of each `$transaction`, so a missing predicate returns zero rows instead of foreign data. Trade-off: every connection must be bound to a request, which fights connection pooling, and Prisma needs raw `$executeRaw` inside each transaction. Schema-per-tenant is the other option and is worse here, because the audit and reporting queries this app will grow want one table, and 1000 schemas multiplies migration time by 1000.

## 2. The directory table hits a million workers in one tenant. What changes?

Two problems. Offset pagination at `apps/api/src/workers.ts:50` makes PostgreSQL walk and discard `(page - 1) * limit` rows; `page` is capped at 10000 (`apps/api/src/validation.ts:41`) precisely because deep offsets are unaffordable. Replace it with keyset pagination on `(createdAt, id)`. The groundwork exists: the ordering at line 48 is already total, and `@@index([tenantId, createdAt, id])` (`apps/api/prisma/schema.prisma:269`) already matches.

Second, `count({ where })` at line 44 is a full scan under that filter on every page load. At a million rows, drop the exact total: return "more results" from fetching `limit + 1`, or an approximate count. The cost is that the UI at `apps/web/src/App.tsx:473` prints `{data.total} matching` and the Next button at line 482 compares `page * 20 >= data.total`, so both must change. Also replace the `contains` OR search at line 36, which compiles to `ILIKE '%q%'` and cannot use a b-tree, with a trigram index or a `tsvector` column.

## 3. Ten operators edit the same worker constantly. Does optimistic concurrency still fit?

Optimistic control is the right default when conflicts are rare and the work lost on a conflict is small. Here a conflict costs the user one re-read: `refreshDraft` at `apps/web/src/App.tsx:185` reloads the saved record after an explicit confirmation, keeping the typed text until then. If conflicts become common, the answer is not pessimistic locking, which introduces lock timeouts and an abandoned-tab problem, but finer granularity. Today `PUT /api/workers/:id` sends the whole editable profile (`update` extends `profile` at `apps/api/src/validation.ts:23`), so two people editing different fields still collide. Field-scoped patches with per-field versions, or a merge on non-overlapping fields, remove most of the conflicts without weakening the invariant. Whatever you choose, keep the affected-row check at `apps/api/src/workers.ts:128`: the failure mode you must never accept is a write that reports success without knowing it changed a row.

## 4. Where do background jobs belong, and what breaks first?

There are none today, deliberately. The transaction at `apps/api/src/workers.ts:98` commits the worker and its audit row together, which is atomic because both are rows in the same database. The moment you add "email the new worker" or "notify the payroll system", that atomicity ends: a send inside the transaction blocks it and can succeed after a rollback, and a send after it can be lost on a crash.

The pattern is a transactional outbox. Write an `OutboxEvent` row in the same `$transaction` as the worker, and let a separate poller deliver it with at-least-once semantics and idempotent consumers. `astraupskill/05-PRACTICE.md` names the outbox as capstone work and, importantly, says to keep it separate from the ownership work because they need different tests. `astraupskill/VERIFICATION.md` is explicit that there is no notification outbox today and no crash or power-loss test, so the honest interview answer is "the guarantee stops at the database boundary, and here is the design that extends it".

## 5. What is the observability story?

A request id and a generic 500. `apps/api/src/app.ts:18` assigns `randomUUID()` per request and returns it as `X-Request-Id`; `apps/api/src/errors.ts:59-65` logs one JSON line `{"requestId","error":"unhandled-api-error"}` for unhandled failures and returns `{ error, requestId }` to the client; the browser renders `message (reference <id>)` in `failure` at `apps/web/src/App.tsx:41`. The test at `apps/api/test/workers.spec.ts:431` asserts the body contains no database text and that `body.requestId` matches the header. That is enough to correlate a user report with one log line, and nothing more.

What is missing, in priority order: structured logging of every request with method, route, status, actor id and tenant id, so a 409 rate can be measured at all; a counter on conflicts, since a rising conflict rate is the signal that question 3 has become real; trace context propagated into the Prisma query so a slow `count` is attributable; and a health endpoint that is not `GET /api/me`, which the Playwright config currently uses as a readiness probe (`playwright.config.ts`, the API `webServer` url). Note the current logger is disabled entirely under `NODE_ENV === "test"` (`apps/api/src/app.ts:9`).

## 6. Is the auth model ready for production?

No, and the gaps are enumerated rather than hidden. `AuthService.authenticate` reloads the user and tenant on every protected request (`apps/api/src/auth.ts:127`), which gives real request-time revocation; the suspension test at `apps/api/test/workers.spec.ts:156` proves a live token stops working. Tokens are HS256, 30 minutes, with issuer and audience pinned (`apps/api/src/auth.ts:96-105`), and the secret must be at least 32 characters and not start with `replace-` or the process refuses to boot (line 49).

The gaps: no refresh token, so the 30 minute expiry is a hard sign-out; no MFA; sign-in throttling is an in-process `Map` (line 42) keyed on `req.socket.remoteAddress` (line 164), which is per instance and wrong behind a proxy; and roles are a flat allow-list of three strings repeated in two places (lines 83 and 138) rather than a permission model. `astraupskill/VERIFICATION.md` states all of this. Trade-off if you fix the first item: an httpOnly refresh cookie ends the memory-only token story and brings CSRF into scope, which the current design avoids entirely by sending a bearer header from React state.

## 7. You are asked to move this to .NET. What transfers?

The invariant transfers; the mechanics do not. The `version Int @default(1)` column becomes a `[Timestamp] byte[] RowVersion` or a plain `int` with `IsConcurrencyToken()`, and EF Core raises `DbUpdateConcurrencyException` where this code inspects `result.count !== 1` at `apps/api/src/workers.ts:128`. The `$transaction` callback becomes an explicit `IDbContextTransaction` or a `TransactionScope`; the tenant predicate becomes a global query filter, which is safer than repeating `where` clauses by hand but hides the predicate from the reader. `.strict()` Zod schemas become FluentValidation with a model binder configured to reject unknown members, which is not the default in `System.Text.Json` and must be turned on. The `ApiErrors` filter becomes an `IExceptionFilter` or problem-details middleware, and the status mapping stays identical: 400 validation, 404 out-of-tenant, 409 concurrency and domain refusal, 500 generic with a correlation id. What you must not let change in translation is the affected-row check and the audit-in-the-same-transaction rule.
