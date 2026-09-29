# Take-home: worker notes with a retention rule

Budget: three to four hours. Do not refactor anything you were not asked to change.

## The brief

Operations staff need to attach short internal notes to a worker profile. A note is text plus who wrote it and when. Notes must never be visible to another tenant, a note can be edited by its author only, and a terminated worker's notes are read-only.

Deliver `POST /api/workers/:id/notes`, `GET /api/workers/:id/notes` and `PUT /api/workers/:id/notes/:noteId`, plus a minimal UI in the existing worker editor.

## Acceptance criteria

1. **Schema.** A `WorkerNote` model in `apps/api/prisma/schema.prisma` with `id`, `tenantId`, `workerId`, `authorUserId`, `body`, `version Int @default(1)`, `createdAt`, `updatedAt`. The worker relation must be composite on `(workerId, tenantId)` in the same style as `Worker.company` at `apps/api/prisma/schema.prisma:259`, so a note cannot reference a worker in another tenant even through raw SQL. This requires a matching `@@unique([id, tenantId])` on `Worker`. Ship a new migration directory beside `apps/api/prisma/migrations/202609090001_worker_directory/`; do not edit the existing migration.
2. **Validation.** New Zod schemas in `apps/api/src/validation.ts`, `.strict()` like `profile` at line 21. `body` is trimmed, non-empty, maximum 2000 characters. The update schema carries `version`, reusing the exported `version` schema at line 22. `tenantId`, `workerId` and `authorUserId` must not be accepted from the client.
3. **Tenancy and ownership.** Every query is scoped by `tenantId: actor.tenantId` the way `Workers.get` is at `apps/api/src/workers.ts:59`. A note id belonging to another tenant returns 404, not 403. Editing a note you did not author returns 403.
4. **Concurrency.** The note update is a conditional `updateMany` carrying the expected `version`, with `if (result.count !== 1)` throwing `ConflictException`, exactly as `Workers.update` does at `apps/api/src/workers.ts:119-131`.
5. **Terminated workers.** Creating or editing a note on a `TERMINATED` worker returns 409. Reading them still returns 200. Put the guard in the write predicate, not only in a preceding read, and say in your notes why (see `astraupskill/03b-BREAK-IT.md` step 3).
6. **Audit.** Note creation and note update write `WORKER_NOTE_CREATED` and `WORKER_NOTE_UPDATED` through the existing `Workers.audit` helper (`apps/api/src/workers.ts:78`) inside the same `db.$transaction` as the note write. A rejected note write must leave no audit row.
7. **Pagination.** `GET .../notes` returns the 50 most recent notes with a total ordering, mirroring `orderBy: [{ createdAt: "desc" }, { id: "asc" }]` at `apps/api/src/workers.ts:48`. A separate index on `(tenantId, workerId, createdAt, id)` is expected.
8. **UI.** In the editor panel of `apps/web/src/App.tsx` (the `formOpen` section starting at line 489), list existing notes and offer one textarea to add a note. On a 409 the typed text must survive, the way `save` at line 113 leaves `draft` untouched in its `catch`. Reuse `request` and `ApiError` from `apps/web/src/api.ts`; do not add a fetch client.
9. **Errors.** No new error handling in the controller. Rely on `ApiErrors` in `apps/api/src/errors.ts`, and check that a `P2003` from a missing worker surfaces as 409, not 500.

## Tests you must write

Add them to `apps/api/test/workers.spec.ts`, using the existing `beforeEach` fixtures (`tenant`, `otherTenant`, `company`, `token`, `otherToken`, the `create()` helper at line 48). At minimum:

- a note is created and read back, with exactly one `WORKER_NOTE_CREATED` audit row;
- `otherToken` gets 404 for create, list and update against an Acme worker;
- two concurrent note updates at one version produce sorted statuses `[200, 409]`;
- a note on a `TERMINATED` worker is 409 for create and update, 200 for list;
- a 2001 character body is 400 and writes nothing.

Run them with `npm run test:api` from the repository root (`package.json:19`, which runs `jest --runInBand` in `apps/api`). Note that `apps/api/test/workers.spec.ts:8-14` refuses to run unless `WORKFORCE_TEST_DATABASE=owned-temporary-cluster` and `DATABASE_URL` points at `127.0.0.1/astra_workforce_test`; the harness that provisions that cluster is `scripts/test-database.mjs`, invoked by `npm run test:e2e` (`package.json:21`). Do not point the suite at any other database; `beforeEach` truncates `Tenant` with `CASCADE` at line 75.

## What to submit

One branch, commits that each build, and a `NOTES.md` giving the invariant you enforced, the transaction boundary, the failure response for each refusal, one thing you did not do and why, and your `npm run test:api` output. Do not submit `node_modules`, a `.env`, or a modified `202609090001_worker_directory` migration.

## Grading rubric

| Criterion | Strong | Weak |
| --- | --- | --- |
| Tenancy | Composite `(workerId, tenantId)` foreign key plus `tenantId` in every `where`; a test proves the database refuses a raw cross-tenant note, as `apps/api/test/workers.spec.ts:294` does for companies | A single `workerId` foreign key and a tenant check only in the service; returns 403 instead of 404 for a foreign note |
| Concurrency | `updateMany` with `version` in the predicate, `{ increment: 1 }` in the data, and an affected-row check; a concurrent test asserting `[200, 409]` | Read, compare in JavaScript, then unconditional `update`; or an automatic retry that overwrites the other author |
| Transaction and audit | Note write and audit insert in one `$transaction`; a failure test shows no orphan audit row | Audit written after the transaction commits, or with `void`, so a failure leaves a lie in the log |
| Validation boundary | `.strict()` schemas, bounded body length, no client-supplied identity fields, 400 asserted at the boundary | `class-validator` decorators bolted on beside the existing Zod schemas, or length checked in the database only, giving a 500 |
| Tests | New cases in the existing spec using the existing fixtures; failure paths outnumber happy paths | One happy-path test, or a new spec file that bypasses the disposable-database guard at line 8 |
| Migration safety | New migration directory, additive, nullable or defaulted columns, existing migration untouched | Edited the existing migration, or ran `prisma db push` and committed a drifted schema |
| Front end | Notes rendered in the editor panel; a 409 keeps the textarea content and shows the message with its request reference, as `failure` does at `apps/web/src/App.tsx:41` | Clears the textarea on error, or refetches and silently discards the typed note |

## Reviewer's notes

The first file opened is `apps/api/test/workers.spec.ts` to see which failures you tested. Second is the new migration, checked for additive-only changes and for whether an existing populated table would survive it; `astraupskill/VERIFICATION.md` already records that the initial migration targets an empty database. Third is the `where` clause of the note update, looking for `version` and the terminated predicate rather than a preceding `if`. After that: whether the audit insert is inside the transaction callback, whether a foreign note returns 404 rather than 403, and whether `NOTES.md` names a limit you knowingly left. A submission that states "I did not cover the concurrent terminate-then-note interleaving and here is the test that would" scores higher than one that claims complete coverage.
