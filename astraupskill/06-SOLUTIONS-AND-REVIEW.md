# Review the invariant before the controller

For department filtering, a strong implementation adds the condition to the same `where` object used by count and list. A common regression applies it only to rows, leaving the displayed total incorrect. Another lets the client send a tenant ID alongside the new filter. The actor's tenant must remain authoritative regardless of the filter shape. Test a page boundary as well as a single matching result.

For a new contact field, distinguish migration compatibility from form validation. A required browser input does not populate existing rows or protect API callers. A nullable database field may require mapping null to an empty editor string without accidentally treating it as a request to erase data. In this application's complete-profile update, the request explicitly carries every editable field. If you switch to PATCH, define omission and null separately and still require a version.

Company archiving exposes a race that does not exist in the delivered read-only company selector. An assignment transaction can read ACTIVE while an archive transaction changes the company. One design locks the company row in both operations and checks the state under that lock. Another models allowed assignments differently. Whichever you choose, give reviewers an interleaving and a real database test proving your rule. A composite foreign key checks tenant ownership, not active status.

Onboarding tasks need parent checks as well as task checks. An ID from another tenant must not become usable just because the submitted task body contains the caller's tenant. If a task completion increments a plan version, explain whether unrelated task completions should conflict. If every task has its own version, explain how the plan-complete invariant is evaluated atomically. Do not add broad automatic activation until you can state exactly which requirements it represents.

An idempotency receipt should be scoped to the authenticated tenant and operation. Store the normalized request fingerprint and accepted response inside the same transaction. If receipt insertion loses a uniqueness race, retrieve the committed receipt and compare fingerprints; do not independently create another worker. Define receipt retention and what happens after deletion. This is a larger behavior contract than catching a duplicate-email error and returning the existing row.

When reviewing the delivered source, ask four concrete questions. Can a caller escape tenant scope through an item ID or company ID? Can two saves both accept the same version? Can an audit failure leave an unaudited worker change? Can the UI claim success while retaining only a local proposal? The integration and browser suites address these boundaries. Other concerns remain, including identity-provider integration, distributed rate limiting, token revocation sessions, pagination under changing datasets and migration of existing populated installations. A mid-level review states those limits precisely without describing every unimplemented feature as a defect in a bounded learning application.

## Exercise 1, worked: department filter

**`apps/api/src/validation.ts`**, in the `query` schema:

```ts
department: z.string().trim().min(1).max(100).optional(),
```

Bounded like the profile field (100), optional, trimmed. An empty string after trim is *absent*, not "match the empty department"; if you want the latter, add an explicit `department=none` token and a test for it.

**`apps/api/src/workers.ts`**, in `list`, extend the `where` that both queries share:

```ts
const where = {
  tenantId: actor.tenantId,
  ...(q.status ? { employmentStatus: q.status } : {}),
  ...(q.department ? { department: q.department } : {}),
  ...(q.search ? { OR: [ /* unchanged */ ] } : {}),
};
```

Both `count` and `findMany` in the `RepeatableRead` transaction use the same `where`, so `total` and `items` describe one filtered view. The tenant predicate stays first.

**`apps/web/src/App.tsx`**: one more piece of query state, a labelled `<select aria-label="Department">` (or a text input) that calls `setDepartment(value); setPage(1);`, and `department` added to the effect's dependency list next to `page, query, status`. Keep the existing "ignore a late response" guard (`reload` token) so a slow response for the previous department cannot overwrite the current page.

**`apps/api/test/workers.spec.ts`**, three cases: two tenants with a `Finance` department each, a `Finance` filter in tenant A returns only A's rows and `total` equals `items.length`; `department=` (empty) behaves like no filter; a filter change resets to page 1 (assert the request's `page` param in the frontend test, or the API's `page: 1` in the response).

Acceptance is met when the count and the list obey the same predicate, and when the two-tenant test fails if you remove `tenantId` from `where`.

