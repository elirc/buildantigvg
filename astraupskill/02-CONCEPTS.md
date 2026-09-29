# Ownership, versions and atomic acceptance

A tenant-scoped application must answer two different questions: who is calling, and which records may that caller operate on? Sign-in proves knowledge of a password and returns a short-lived signed token. The guard uses its subject to reload the account, role and tenant. Every worker query then includes that tenant ID. Knowing a foreign worker's UUID does not grant access; item operations return not found when the row is outside the caller's workspace.

The current console accepts INTERNAL_OPS, CLIENT_ADMIN and CLIENT_HR within their assigned tenant. It has no global administrator switch or worker self-service flow. Suspended accounts and tenants are rejected on subsequent requests even if a previously issued token has not expired. This is request-time revocation checking, not a promise to cancel a transaction already in progress when an administrator changes a role.

Worker identity and worker version serve different purposes. Identity says which record; version says which accepted state the editor saw. A versioned update uses a conditional database statement conceptually equivalent to:

```sql
UPDATE "Worker"
SET "firstName" = 'Grace', version = version + 1
WHERE id = :id AND "tenantId" = :tenant AND version = :expected;
```

The actual implementation uses Prisma parameters and also protects terminated profiles. If two requests submit the same version, only one conditional update can affect the row. Zero affected rows becomes a conflict; the losing editor retains its proposal. Reading the version and then issuing an unconditional update would reintroduce the race.

The company relation includes both company ID and tenant ID. Application validation gives a useful error for a foreign or inactive company, while the composite foreign key prevents a direct database write from assigning a company owned elsewhere. These protections complement each other. Similarly, the normalized email and tenant form a unique database key, so concurrent creates cannot both claim the same address inside one workspace.

Audit insertion shares the worker transaction. If it fails, the worker change rolls back. A successful HTTP response therefore describes both accepted records. This does not make a later external notification atomic with the database; that would require an outbox or another explicitly designed delivery mechanism.

The lifecycle graph is another invariant. Drafts can enter onboarding; active workers can pause or terminate; terminated profiles remain read-only. Deletion is limited to unlinked drafts and remains subject to foreign-key history protection. These are learning workflow rules, not evidence that statutory employment requirements have been checked. The [Nest authentication guide](https://docs.nestjs.com/security/authentication) describes the bearer-token/guard pattern; this project's tenant and transaction rules come from its own source and tests.
