# Flashcards: GlobalWorkforce worker directory

Thirty-six cards. Cover the right column.

| Question | Answer |
| --- | --- |
| Which column carries optimistic concurrency? | `version Int @default(1)` on `model Worker`, `apps/api/prisma/schema.prisma:239` |
| Which Prisma call performs the conditional update? | `tx.worker.updateMany` at `apps/api/src/workers.ts:119`, with `version` in the `where` |
| What single line turns a silent lost update into a 409? | `if (result.count !== 1)` at `apps/api/src/workers.ts:128` |
| Exact 409 message on a stale profile save | `Worker changed elsewhere. Reload current data before retrying; keep your draft.` |
| Why `updateMany` and not `update`? | `update` needs a unique `where` and throws `P2025`; `updateMany` allows arbitrary predicates and returns `{ count }` |
| How is the new version computed? | `version: { increment: 1 }` in the database, `apps/api/src/workers.ts:126`, never in JavaScript |
| Four predicates in the update `where` | `id`, `tenantId`, `version`, `employmentStatus: { not: "TERMINATED" }` |
| Which of those four is covered by no test? | The terminated predicate, `apps/api/src/workers.ts:124`; see `astraupskill/03b-BREAK-IT.md` step 3 |
| Status for a foreign tenant's worker id | 404, from `NotFoundException`, because `tenantId` is in the `where` |
| Why 404 and not 403 for a foreign id? | 403 would confirm the record exists |
| Which test proves cross-tenant isolation on all four item operations? | `hides foreign workers for every item operation and excludes foreign audit`, `apps/api/test/workers.spec.ts:265` |
| The five employment statuses | DRAFT, ONBOARDING, ACTIVE, PAUSED, TERMINATED |
| Legal moves out of ONBOARDING | ACTIVE or TERMINATED, `apps/api/src/validation.ts:51` |
| Legal moves out of TERMINATED | None, empty array at `apps/api/src/validation.ts:54` |
| Status returned by DRAFT to ACTIVE | 409, `This status transition is not allowed.` |
| Why is `POST /api/workers/:id/status` a 200? | `@HttpCode(200)` at `apps/api/src/workers.ts:255`; no resource is created |
| Which workers can be deleted? | Only `DRAFT` workers with a null `userId`, `apps/api/src/workers.ts:183` |
| What stops deleting a worker with an onboarding plan? | `ON DELETE NO ACTION` foreign key, Prisma `P2003`, mapped to 409 at `apps/api/src/errors.ts:52` |
| Version recorded in the `WORKER_DELETED` audit row | The deleted version, not incremented, `apps/api/src/workers.ts:200` |
| Do audit rows survive worker deletion? | Yes; `AuditLog.entityId` is a plain String with no foreign key, `apps/api/prisma/schema.prisma:499` |
| What is stored in audit `metadata`? | `{ version }` only, `apps/api/src/workers.ts:92` |
| Are rejected requests audited? | No. The audit table records accepted domain changes only |
| Where is the transaction boundary for a create? | `this.db.$transaction(async (tx) => {` at `apps/api/src/workers.ts:98` |
| Which test proves audit rollback? | `rolls back profile changes when the database rejects its audit insert`, `apps/api/test/workers.spec.ts:417`, using a PostgreSQL `BEFORE INSERT` trigger |
| Prisma code for a duplicate worker email, and its status | `P2002`, 409, `apps/api/src/errors.ts:48` |
| What makes emails unique? | `@@unique([tenantId, email])`, `apps/api/prisma/schema.prisma:268`; per workspace, not global |
| Where is the email lowercased? | `.transform((v) => v.toLowerCase())`, `apps/api/src/validation.ts:13` |
| What blocks assigning a company from another tenant at the database level? | The composite relation `@relation(fields: [companyId, tenantId], references: [id, tenantId])`, `apps/api/prisma/schema.prisma:259` |
| What does `.strict()` buy on `profile`? | Unknown keys such as `tenantId` or `employmentStatus` become 400 instead of being ignored, `apps/api/src/validation.ts:21` |
| Status for `GET /api/workers/not-a-uuid` | 400, from `input.id.parse` (`z.string().uuid()`), not 404 |
| `limit` and `page` ceilings | 50 and 10000, `apps/api/src/validation.ts:41-42` |
| Why are `count` and `findMany` in one transaction? | `isolationLevel: "RepeatableRead"` at `apps/api/src/workers.ts:53` so `total` and `items` share one snapshot |
| The list ordering, and why the second key | `[{ createdAt: "desc" }, { id: "asc" }]`; the id makes the sort total so page boundaries are deterministic |
| JSON body limit and the status when exceeded | 32kb at `apps/api/src/app.ts:25`, 413 via `entity.too.large` in `apps/api/src/errors.ts` |
| What does the guard do on every protected request? | Reloads the user and tenant from the database and rejects inactive ones, `apps/api/src/auth.ts:127-137` |
| Token algorithm, lifetime, issuer, audience | HS256, 30m, `globalworkforce-local`, `operations-ui`, `apps/api/src/auth.ts:96-105` |
| Password storage format | `scrypt:<16-byte hex salt>:<64-byte hex key>`, compared with `timingSafeEqual`, `apps/api/src/password.ts` |
| Status after 20 failed sign-ins from one address | 429, from the in-process `Map` limiter at `apps/api/src/auth.ts:61` |
| Why does reloading the browser sign you out? | The token lives only in React state (`setSession`, `apps/web/src/App.tsx:93`); nothing is written to storage |
| Which two React state values must stay separate, and why? | `editing` (saved worker plus version) and `draft` (typed text); the PUT sends `{ ...draft, version: editing.version }`, `apps/web/src/App.tsx:124` |
| How does the list effect discard a stale response? | An `active` cleanup flag plus a `generation` ref ticket compared at `apps/web/src/App.tsx:68` |
| Command that runs the 29 API integration tests | `npm run test:api` from the repo root (`package.json:19`), which runs `jest --runInBand` |
| Why does the spec refuse to start sometimes? | It requires `WORKFORCE_TEST_DATABASE=owned-temporary-cluster` and `127.0.0.1/astra_workforce_test`, `apps/api/test/workers.spec.ts:8-14` |
| Three limits to name unprompted in an interview | No create idempotency key, in-process sign-in throttling only, and the 37-check roll-up in `astraupskill/evidence/results.json` is two runs composed, not one transcript |
