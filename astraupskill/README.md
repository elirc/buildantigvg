# GlobalWorkforce: learn a tenant-scoped CRUD application

This course follows the implemented worker directory from a React form to a Nest controller, a Prisma transaction and a PostgreSQL row. It starts with a junior developer's familiar create/edit/delete workflow and builds toward mid-level concerns: ownership, competing edits, state transitions, rollback, truthful responses and reproducible verification. The surrounding EOR schema contains many future domains; their presence does not mean payroll or compliance automation has been implemented.

Run the local app using the root setup guide. Sign in as the seeded Acme administrator with the password you chose for the disposable demo database. Create a worker named Ada Learner with a unique email and an active company. Save, edit the job title and refresh the directory. Each successful mutation should have a corresponding entry in Recent worker activity. A failed proposal should leave the form available and should not create another audit record.

Read [the map](01-CODEBASE-MAP.md) first. Then study [the concepts](02-CONCEPTS.md), follow [the worked change](03-WORKED-CHANGE.md), then [03b: break it first](03b-BREAK-IT.md), and run [the testing exercises](04-TESTING-AND-DEBUGGING.md). Attempt [practice changes](05-PRACTICE.md) before reading [review guidance](06-SOLUTIONS-AND-REVIEW.md). Finish with [the trace lab](07-TRACE-LAB.md) and compare your evidence with [verification](VERIFICATION.md).

Your first milestone is explaining a successful create without skipping the authorization boundary. The second is reproducing a stale update in two tabs and explaining why automatically retrying would lose data. The third is showing that a database failure during audit insertion rolls back the worker change. The fourth is designing a new feature with tests for both its happy path and its ownership/concurrency boundaries.

Keep an engineering notebook with small request/response examples, observed versions and the database rows affected. Avoid copying real employee data into this learning project. The demo uses synthetic people; country codes are format-checked labels, not legal eligibility decisions. Moving a worker to ACTIVE is a local workflow exercise, not a verified employment or payroll operation.

You are ready to move on when you can review another developer's change and identify the invariant, the commit boundary, the failure response and the remaining limitation. Do not judge your progress by how many endpoints you can generate. A small directory that reliably rejects the wrong edit teaches more useful reasoning than a large schema whose advertised workflows do not exist.

## Prerequisites and glossary

**Prerequisites:** React with `useState` and controlled forms; enough TypeScript to read a NestJS controller; Prisma `where`, `updateMany` and `$transaction`; 403, 404 and 409. The `master3` course here is a natural predecessor.

| term | meaning | where in this project |
| --- | --- | --- |
| actor | the authenticated user and their tenant, resolved before any handler | `Actor` and `AuthGuard` setting `request.actor` in `apps/api/src/auth.ts` |
| tenant scope | the tenant id in every query, so a foreign id returns 404 not data | `where: { id, tenantId: actor.tenantId }` in `apps/api/src/workers.ts` |
| version | the integer naming which revision an editor read | `version Int @default(1)` on `model Worker` in `apps/api/prisma/schema.prisma` |
| conditional update | an update carrying the expected version, so a stale edit changes nothing | `tx.worker.updateMany({ where: { ..., version } })` in `apps/api/src/workers.ts` |
| affected-row check | reading how many rows changed instead of assuming success | `if (result.count !== 1)` in `apps/api/src/workers.ts` |
| conflict | the refusal when that update matched nothing, returned as 409 | `ConflictException` in `apps/api/src/workers.ts` |
| state transition table | the declared map of which employment status may follow which | `transitions` in `apps/api/src/validation.ts`, enforced in `Workers.transition` |
| read-only terminal state | a status from which no further edit is accepted | the `TERMINATED` guard and `not: "TERMINATED"` predicate in `apps/api/src/workers.ts` |
| referential precondition | the company must exist, be in this tenant and be active | `Workers.company(tx, tenantId, companyId)` in `apps/api/src/workers.ts` |
| audit entry | the who-changed-what row written inside the same transaction | `Workers.audit` calling `tx.auditLog.create` in `apps/api/src/workers.ts` |
| atomic acceptance | worker row and audit row commit together or not at all | the `db.$transaction` wrapper around each mutation in `apps/api/src/workers.ts` |
| draft versus editing state | the form's local text kept apart from the record it was based on | `draft`, `editing` and `{ ...draft, version: editing.version }` in `apps/web/src/App.tsx` |

