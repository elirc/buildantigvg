# Extend one reliable vertical flow at a time

These are proposed exercises. None should be described as implemented until your branch includes code, a user flow and relevant evidence. Start with the smallest change, retain the existing tenant/concurrency tests and use the disposable database harness. A feature is complete when its failure behavior is understandable as well as its successful behavior.

## 1. Add a department filter

Extend the strict query schema with a bounded department string, add a tenant-scoped condition and connect a labeled UI control. Preserve the count/list transaction so total and rows describe the same filtered view. Reset pagination when the filter changes. Evidence: two tenants with the same department name remain isolated, empty departments behave deliberately and a late response from a previous filter cannot overwrite the current page.

## 2. Add a contact field end to end

Choose a non-sensitive field such as preferred display name. Define whether empty means absent or an intentionally blank label. Add a migration, input validation, response field, editor control and one read-after-update test. Existing records need a safe default or nullable representation. Test a stale update involving the new field; merely adding it to the form must not bypass the captured version.

## 3. Implement company maintenance

The delivered UI only selects active companies. Add company create/update/archive with its own version and audit events. Decide what archiving means for current workers. A concurrent worker create and company archive require a transaction/locking rule if your invariant forbids new assignments to an archived company. Test both operations racing in real PostgreSQL. Do not assume the current read-then-create company check covers a future company mutation API.

## 4. Add onboarding tasks

Use the existing plan/task models but implement a narrow task checklist first. Scope every plan and task through the actor's tenant and verify parent ownership. Decide whether completing all required tasks permits activation automatically or merely enables an explicit action. If activation and completion are coupled, commit the relevant changes and audit together. Test a foreign plan ID and two people completing the same task simultaneously.

## 5. Make retryable creation explicit

The current create endpoint has no idempotency key. Design a per-tenant request key, normalized payload fingerprint and retained response. A repeated key with identical content should return the original outcome; a changed payload should conflict. Commit the receipt with worker creation and audit. Simulate a client losing the response after commit, then retrying. Email uniqueness alone is insufficient because it does not prove that an existing worker belongs to that request.

For a larger capstone, introduce a notification outbox and a worker self-service role. Keep them separate changes: ownership policy and delivery reliability require different tests. Present a short design before implementation containing the invariant, database constraint, transaction boundary and expected failure response. Use the review guide to challenge your first design rather than treating it as a checklist of files to copy.
