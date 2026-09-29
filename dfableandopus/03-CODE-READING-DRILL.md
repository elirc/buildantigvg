# Code reading drill: six rounds of screen share

Give yourself five minutes per drill, out loud, before opening the answer.

## Drill 1: explain this function

`apps/api/src/workers.ts:175-203`.

```ts
  async remove(actor: Actor, id: string, body: unknown) {
    input.id.parse(id);
    const { version } = input.deletion.parse(body);
    return this.db.$transaction(async (tx) => {
      const current = await tx.worker.findFirst({
        where: { id, tenantId: actor.tenantId },
      });
      if (!current) throw new NotFoundException("Worker not found.");
      if (current.employmentStatus !== "DRAFT" || current.userId)
        throw new ConflictException(
          "Only unlinked draft workers can be deleted.",
        );
      const result = await tx.worker.deleteMany({
        where: {
          id,
          tenantId: actor.tenantId,
          version,
          employmentStatus: "DRAFT",
          userId: null,
        },
      });
```

<details>
<summary>Answer</summary>

Five refusals in one function, in escalating order. `input.id.parse` rejects a non-UUID path parameter with 400 before any database work. `input.deletion` (`apps/api/src/validation.ts:30`) is a strict object with only `version`, so a DELETE body carrying anything else is a 400. The `findFirst` scoped by `tenantId` turns a foreign id into 404, not 403. The read-based check gives a precise 409 message. Then `deleteMany` repeats every condition as a predicate, including `version` and `userId: null`, so the delete is atomic against a concurrent edit or user link; `result.count !== 1` at line 196 becomes 409 with `Worker changed elsewhere. Reload before deleting.` The audit at line 200 records `WORKER_DELETED` with `version`, the revision that was removed, not an incremented one. Even if all of that passed, `ON DELETE NO ACTION` on child tables (`apps/api/prisma/migrations/202609090001_worker_directory/migration.sql:463`) makes PostgreSQL raise `P2003`, which `apps/api/src/errors.ts:52` maps to 409.

The one thing to name unprompted: the `!current.userId` read and the `userId: null` predicate mean a link created concurrently loses the race safely rather than orphaning a user.
</details>

## Drill 2: explain this effect

`apps/web/src/App.tsx:50-83`, trimmed to the mechanism.

```tsx
  useEffect(() => {
    if (!session) return;
    const ticket = ++generation.current;
    let active = true;
    async function load() {
      setLoading(true);
      try {
        const [workers, choices, events] = await Promise.all([...]);
        if (active && ticket === generation.current) {
          setData(workers);
          setCompanies(choices);
          setAudit(events);
        }
      } catch (e) {
        if (active && ticket === generation.current) failure(e);
      } finally {
        if (active && ticket === generation.current) setLoading(false);
      }
    }
    void load();
    return () => { active = false; };
  }, [session, page, query, status, reload]);
```

<details>
<summary>Answer</summary>

Two independent staleness guards. `active` is per-effect-instance and flips in the cleanup function, which React runs before the next effect and on unmount. `ticket` is a monotonic counter in a ref (`apps/web/src/App.tsx:40`) compared against its current value, which also covers a case `active` does not: `signOut` bumps `generation.current` directly at line 213 without the effect re-running, so a request in flight from the previous session cannot paint into a signed-out UI. The dependency array is the state that defines the view: `session`, `page`, `query` (the submitted search, not the `search` input that the user is still typing), `status`, and a `reload` counter that mutations increment to force a refetch without changing any real parameter. All three requests share one `Promise.all` so the directory, the company options and the activity list come from one round trip.

Caveat worth naming: the three requests are not a single database snapshot, only a single client wait. Only `list` itself gets a consistent `total` and `items`, via the `RepeatableRead` transaction at `apps/api/src/workers.ts:53`.
</details>

## Drill 3: spot the bug

This is a modified copy of `Workers.update`. Find the defect.

```ts
  async update(actor: Actor, id: string, body: unknown) {
    input.id.parse(id);
    const { version, ...data } = input.update.parse(body);
    return this.db.$transaction(async (tx) => {
      const current = await tx.worker.findFirst({
        where: { id, tenantId: actor.tenantId },
      });
      if (!current) throw new NotFoundException("Worker not found.");
      if (current.employmentStatus === "TERMINATED")
        throw new ConflictException("Terminated profiles are read-only.");
      await this.company(tx, actor.tenantId, data.companyId);
      const result = await tx.worker.update({
        where: { id },
        data: { ...data, version: current.version + 1 },
      });
      const worker = await tx.worker.findUniqueOrThrow({
        where: { id },
        include,
      });
      await this.audit(tx, actor, id, "WORKER_UPDATED", worker.version);
      return worker;
    });
  }
```

<details>
<summary>Answer</summary>

The conditional write became unconditional. Three things went wrong at once compared with `apps/api/src/workers.ts:119-131`:

1. `update` with `where: { id }` drops `version`, `tenantId` and `employmentStatus: { not: "TERMINATED" }` from the predicate. Every guard now depends on the read at line 112, which is not atomic with the write.
2. `version: current.version + 1` computes the new value in application code from a value read earlier, instead of `version: { increment: 1 }` computed by the database. Two writers can compute the same 2.
3. The `if (result.count !== 1)` check is gone, so nothing detects a stale proposal. The submitted `version` is now parsed and thrown away.

Observable effect: the second of two concurrent PUTs at version 1 returns 200 and overwrites the first, so `allows exactly one competing versioned update` (`apps/api/test/workers.spec.ts:337`) fails on the `[200, 409]` assertion, and `updates a profile and rejects a stale proposal without another audit` (line 320) ends with `firstName` equal to `Stale` instead of `Grace`.
</details>

## Drill 4: spot the bug

A modified copy of the query schema in `apps/api/src/validation.ts`.

```ts
const pageNumber = (max: number, fallback: number) =>
  z
    .string()
    .regex(/^[1-9][0-9]*$/)
    .transform(Number)
    .pipe(z.number().int().max(max))
    .optional()
    .default(String(fallback));
export const query = z.object({
  page: pageNumber(10000, 1),
  limit: pageNumber(50, 20),
  q: z.string().trim().max(100).optional().default(""),
  status: z.string().optional(),
});
```

<details>
<summary>Answer</summary>

Two defects.

First, `.strict()` is missing. The real schema ends with `.strict()` at `apps/api/src/validation.ts:48`. Without it, unknown query keys are silently dropped instead of rejected, so the assertions in `filters and paginates with stable identities and strict bounds` (`apps/api/test/workers.spec.ts:238`) that expect 400 for `q=a&q=b` and `tenantId=spoof` return 200 instead. Strictness is what makes a typo or a spoof attempt loud.

Second, `status` widened from `z.enum([...])` (`apps/api/src/validation.ts:44-46`) to a free string. It goes straight into `employmentStatus: status` at `apps/api/src/workers.ts:33`, so an unmatched value now produces a Prisma enum error surfaced as a 500 by `apps/api/src/errors.ts:17`, rather than a clean 400 from the boundary. Value objects at the edge, not at the ORM.
</details>

## Drill 5: predict the status codes

The actor is an authenticated `CLIENT_ADMIN` in tenant Acme. A worker exists at version 1 in `DRAFT`. Give the status for each call, in order.

1. `POST /api/workers` with a valid profile plus `"employmentStatus": "ACTIVE"`
2. `POST /api/workers/{id}/status` with `{ "version": 1, "status": "ACTIVE" }`
3. `POST /api/workers/{id}/status` with `{ "version": 1, "status": "ONBOARDING" }`
4. `PUT /api/workers/{id}` with a valid profile and `{ "version": 1 }`
5. `GET /api/workers/not-a-uuid`
6. `DELETE /api/workers/{id}` with `{ "version": 2 }` while the worker is `ONBOARDING`

<details>
<summary>Answer</summary>

1. **400.** `profile` is `.strict()` (`apps/api/src/validation.ts:21`) and has no `employmentStatus` key, so the unknown key fails parsing and `ZodError` maps to 400 at `apps/api/src/errors.ts:20`. Exactly the `{ employmentStatus: "ACTIVE" }` case in `apps/api/test/workers.spec.ts:203`.
2. **409.** `transitions.DRAFT` is `["ONBOARDING"]` (`apps/api/src/validation.ts:50`), so the membership check at `apps/api/src/workers.ts:152` throws `This status transition is not allowed.` The version was correct; the transition was not. The first assertion in `uses the status graph and prevents deleting or editing terminated history` (`apps/api/test/workers.spec.ts:353`) is this call.
3. **200.** A legal hop, and `@HttpCode(200)` at `apps/api/src/workers.ts:255` overrides the POST default of 201 because no new resource is created. The response body carries `version: 2`.
4. **409.** After step 3 the row is at version 2, so `version: 1` in the `updateMany` `where` at `apps/api/src/workers.ts:119` matches zero rows and line 128 throws `Worker changed elsewhere. Reload current data before retrying; keep your draft.`
5. **400,** not 404. `input.id.parse(id)` at `apps/api/src/workers.ts:59` is `z.string().uuid()`, so a malformed id fails validation before any query. A well-formed but absent UUID is 404. Both are asserted at `apps/api/test/workers.spec.ts:458`.
6. **409.** Two reasons, and the first one wins: `current.employmentStatus !== "DRAFT"` at `apps/api/src/workers.ts:183` throws `Only unlinked draft workers can be deleted.` before the version is ever compared.
</details>

## Drill 6: review this diff

A colleague proposes the department filter from `astraupskill/05-PRACTICE.md` exercise 1. Find the defects.

```diff
--- a/apps/api/src/validation.ts
+++ b/apps/api/src/validation.ts
   .object({
     page: pageNumber(10000, 1),
     limit: pageNumber(50, 20),
     q: z.string().trim().max(100).optional().default(""),
+    department: z.string().optional(),
     status: z

--- a/apps/api/src/workers.ts
+++ b/apps/api/src/workers.ts
-    const { page, limit, q, status } = input.query.parse(raw);
+    const { page, limit, q, status, department } = input.query.parse(raw);
     const where: Prisma.WorkerWhereInput = {
       tenantId: actor.tenantId,
       ...(status ? { employmentStatus: status } : {}),
+      ...(department ? { department } : {}),
     };
-    const [total, items] = await this.db.$transaction([...], {
-      isolationLevel: "RepeatableRead",
-    });
+    const total = await this.db.worker.count({ where });
+    const items = await this.db.worker.findMany({ where, include, ... });

--- a/apps/web/src/App.tsx
+++ b/apps/web/src/App.tsx
+  <input
+    value={department}
+    onChange={(e) => setDepartment(e.target.value)}
+  />
```

<details>
<summary>Answer</summary>

Three defects.

1. **The count and list transaction was split.** `apps/api/src/workers.ts:42-54` deliberately runs `count` and `findMany` in one `$transaction` at `RepeatableRead` so `total` and `items` describe the same snapshot. Splitting them lets a concurrent insert land between the two queries, producing a `total` the rows do not support. `astraupskill/05-PRACTICE.md` exercise 1 calls this out by name: "Preserve the count/list transaction".
2. **The new input is unbounded.** Every other string in `apps/api/src/validation.ts` is bounded: `q` at `.max(100)` (line 43), `department` in the profile at `.max(100)` (line 19). An unbounded query string has no ceiling and no `.trim()`, so `?department=%20` matches nothing in a confusing way. It should be `z.string().trim().max(100).optional()`.
3. **The UI does not reset pagination.** The status `select` at `apps/web/src/App.tsx:373` calls `setPage(1)` before `setStatus`, and the search form does the same at line 355. Without it, changing the department while on page 3 asks for page 3 of a smaller result set and shows an empty table. Add `setPage(1)` in the handler.

Bonus, worth raising in review: `department` on `Worker` is nullable (`apps/api/prisma/schema.prisma:249`), so the diff never defines whether an empty department means "no filter" or "workers with no department". The truthiness spread makes empty string mean "no filter", which is defensible, but it should be a stated decision, not an accident of `...(department ? ...)`.
</details>
