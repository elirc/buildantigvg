# Verify the database behavior you rely on

Use the helper-owned PostgreSQL harness for API integration tests. It refuses to use an arbitrary configured database: the test module checks the loopback host, special test database name and ownership marker before destructive fixture setup. The harness creates a new cluster, applies the migration and shuts the cluster down in a finally block. A shutdown failure retains the directory rather than deleting files beneath a possibly running server.

The API suite uses the real Nest application, guards, validation, exception filter and Prisma client. It covers authentication, suspended users/tenants, unsupported roles, creation, request Location, strict input bounds, per-tenant uniqueness, filtering/pagination, cross-tenant item access, company ownership, inactive companies, stale updates, simultaneous updates, lifecycle restrictions, deletion and request body limits. The concurrency tests issue competing requests with the same version and expect exactly one winner.

One test creates a temporary PostgreSQL trigger that rejects WORKER_UPDATED audit inserts. The worker update executes first inside the same transaction, then the trigger fails. The response must be a generic server failure with a request reference; querying the worker afterward must show the original name and version. The test removes its trigger in finally. This is direct evidence of rollback in the tested database, not an in-memory approximation of transaction behavior.

Browser tests add another layer. They check that the interface preserves failed drafts, requires deletion confirmation, retains accepted changes after signing in again, rejects a stale second-tab edit, limits lifecycle actions, clears data when switching workspaces and renders markup-like names literally. A synthetic unavailable response tests failure presentation without taking down a real service. Screenshots examine desktop and narrow layouts, including intentional horizontal scrolling inside the directory table.

When debugging, start with the request reference shown in the UI and identify the last completed boundary. A 400 suggests parsing or validation; 401 concerns session/account state; 403 concerns permitted role; 404 may mean absent or foreign identity; 409 describes a uniqueness, relationship, status or version conflict. A 500 confirms no success response, and the transactional test demonstrates rollback for the injected audit failure. A network disconnection after commit remains an uncertain outcome: refresh before retrying a create.

Avoid increasing test timeouts as a first response to a race. Await an accepted row, response or loading completion. Check which database and browser profile a test owns before adding cleanup. The verification report separates observed results from proposed exercises and from untested deployment, crash-recovery and high-load behavior.

## The commands these suites run under

Every suite named above is reachable from the root `package.json` scripts; nothing here needs a hand-written jest invocation. These are the exact script lines (root `package.json`, `scripts`).

```bash
npm run test:api    # -> npm run test -w apps/api  -> jest --runInBand
npm run test:web    # -> playwright test
npm run test:e2e    # -> node scripts/test-database.mjs
npm run lint        # -> tsc --noEmit (api) && eslint (web)
```

