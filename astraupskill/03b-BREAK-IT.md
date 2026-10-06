# 03b. Break it first

[Course index](README.md) · [Previous: worked change](03-WORKED-CHANGE.md) · [Next: testing](04-TESTING-AND-DEBUGGING.md)

Each step removes one guard, predicts the failure, runs the suite, then restores the guard. Do not skip the prediction: it is the measurement.

## 1. Lose the version predicate

In `apps/api/src/workers.ts`, inside `update`, delete the line `version,` from the `updateMany` `where` clause (keep `tenantId` and the status predicate). Prediction: the concurrency spec in `apps/api/test/workers.spec.ts` that updates the same worker from two stale clients no longer sees a `ConflictException` on the second write; the second client's data silently overwrites the first (a lost update), and `version` still increments twice, so the row *looks* healthy. Run `npm run test:api` from the repo root (it resolves to `npm run test -w apps/api`; the workspace package is named plain `api`, so `--workspace api` also works). Note which assertion fails and what the persisted row contains. Restore the line.

## 2. Lose the tenant predicate on read

In `get`, change `where: { id: input.id.parse(id), tenantId: actor.tenantId }` to `where: { id: input.id.parse(id) }`. Prediction: the cross-tenant spec that fetches another tenant's worker id now returns 200 with the foreign row instead of 404; every list test still passes because `list` keeps its own predicate. This is why the tests exist per operation. Restore the line.

## 3. Lose the terminated guard

Remove `employmentStatus: { not: "TERMINATED" }` from the `updateMany` `where`. Prediction: the pre-check (`if (current.employmentStatus === "TERMINATED") throw`) still catches the serial case, so the spec that edits a terminated worker still passes. Only a concurrent terminate-then-update loses its protection, which no unit test covers. Write the test that would (two transactions, one terminating between the read and the write), or accept that this guard is proven only by reasoning. Restore the line.

What you should have noticed: step 1 is caught by an existing test, step 2 by an existing test, step 3 by nothing. Pick your next exercise from `05-PRACTICE.md` accordingly.
