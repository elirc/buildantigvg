# GlobalWorkforce OS

A local learning application with a working tenant-scoped worker directory: sign-in, profile CRUD, version conflicts, bounded search/pagination, guarded status transitions and transactional worker audit records. Start the detailed [junior-to-mid-level course](astraupskill/README.md).

## Implemented scope

The Nest API and React UI now operate on PostgreSQL records. INTERNAL_OPS, CLIENT_ADMIN and CLIENT_HR can operate within their assigned active tenant. Worker self-service and global administrator access are not implemented. Companies are selectable active records; company maintenance is a future exercise. Contracts, payroll, benefits, documents, support and compliance remain schema/roadmap material. Status changes are learning workflow rules and do not perform real employment or payroll actions.

## Local setup

Use Node 22.12 or newer within Node 22, npm, and a disposable PostgreSQL database. Docker is optional; a local PostgreSQL installation works.

```powershell
npm.cmd ci
Copy-Item apps/api/.env.example apps/api/.env
```

Edit `apps/api/.env`: set DATABASE_URL to your disposable database, JWT_SECRET to at least 32 random characters, and DEMO_PASSWORD to a chosen password of at least 12 characters. Do not retain the JWT placeholder. Then run:

```powershell
npm.cmd run prisma:generate
npm.cmd run prisma:deploy
npm.cmd run prisma:seed
npm.cmd run dev
```

Open http://127.0.0.1:5173. The API listens on loopback port 3000. For Docker's supplied local fixture, database credentials are `user` / `password`; align DATABASE_URL with the Compose file or use your own local database credentials. The first migration creates the full schema and is intended for an empty database. No existing personal database was migrated during implementation; populated installations need a reviewed migration/baselining plan.

Sign in with `client.admin@acme.example.com` or `client.admin@globex.example.com` and your DEMO_PASSWORD. Repeating the seed preserves existing records and passwords rather than resetting them. Legacy bcrypt-hashed demo accounts are not silently converted by this new scrypt seed; use a fresh learning database or design an explicit credential migration. Tokens stay in UI memory and expire after 30 minutes. Reloading signs out; saved database records remain.

## Daily workflow

Create a draft worker, edit its profile, then move through onboarding, active, paused and terminated states. Only unlinked draft workers can be deleted, subject to related-history constraints. Terminated profiles are read-only. Failed saves keep the editor. A conflict requires reviewing current data; Load current worker confirms before replacing the proposal. Directory refresh does not rebase the open editor. Audit entries describe accepted changes and retain minimal metadata.

## Verification

```powershell
npx.cmd playwright install chromium
npm.cmd run test:e2e -- verify
```

The harness creates its own temporary PostgreSQL cluster on loopback, applies migrations, runs API tests, builds both apps, checks the frontend and exercises Chromium. Set POSTGRES_BIN when PostgreSQL binaries are elsewhere; on Windows its default is `C:\Program Files\PostgreSQL\18\bin`. It does not use your DATABASE_URL. Set WORKFORCE_VERIFY_RESULTS_DIR for retained logs/screenshots and PLAYWRIGHT_BROWSERS_PATH for an existing browser installation. See [evidence and limits](astraupskill/VERIFICATION.md).

The app is a local learning edition. It has no refresh-token sessions, MFA, production deployment, distributed rate limiter, outbox, create-idempotency receipt or comprehensive employment workflow. Request references and generic server errors support debugging without returning database details.
