# Interview preparation for GlobalWorkforce (buildantigVG)

This folder turns the worker directory in this repository into hiring material. The `astraupskill/` course next door teaches how the app works; this folder prepares you to be questioned about it by a panel hiring a CRUD web application developer.

## What the project is, in one paragraph

GlobalWorkforce is a tenant-scoped worker directory: a React 19 single page form in `apps/web/src/App.tsx` talking to a NestJS 10 API in `apps/api/src/workers.ts` over Prisma 5 and PostgreSQL. Every worker row carries an integer `version` (`apps/api/prisma/schema.prisma:239`), and every mutation is a conditional `updateMany` guarded by that version plus the caller's tenant, with the affected row count checked at `apps/api/src/workers.ts:128`. The worker change and its `AuditLog` row commit in one `db.$transaction`, so a rejected audit insert rolls the profile change back. Zod schemas in `apps/api/src/validation.ts` are `.strict()`, so a client that tries to send `tenantId` or `employmentStatus` gets a 400 instead of quietly changing ownership. The evidence is 29 Jest integration tests in `apps/api/test/workers.spec.ts` and eight Playwright browser scenarios in `e2e/workers.spec.ts`.

## Target stacks

Primary: Node and TypeScript back end roles (NestJS, Express, Prisma, PostgreSQL) and React front end roles. The concurrency, transaction and tenancy answers transfer directly to a .NET or Spring interview; the mechanics change, the invariant does not.

## Two-week plan

- Days 1 to 3: [01-INTERVIEW-QUESTIONS.md](01-INTERVIEW-QUESTIONS.md), screening group only, out loud.
- Days 4 to 6: the deep-dive group, with `apps/api/src/workers.ts` open beside you.
- Day 7: [02-STORIES-AND-RESUME.md](02-STORIES-AND-RESUME.md). Record the 60-second summary and listen back.
- Days 8 to 10: [03-CODE-READING-DRILL.md](03-CODE-READING-DRILL.md) on a timer, answers covered.
- Days 11 to 12: [04-TAKE-HOME.md](04-TAKE-HOME.md), timed at four hours, graded against its own rubric.
- Day 13: [05-SYSTEM-DESIGN-FOLLOWUPS.md](05-SYSTEM-DESIGN-FOLLOWUPS.md).
- Day 14 and every day before an interview: [06-FLASHCARDS.md](06-FLASHCARDS.md).

Honesty rule: the limits recorded in `astraupskill/VERIFICATION.md` (no create idempotency key, in-process sign-in rate limiting only, token held in memory so reload signs out, Docker configuration never run) belong in your answers. Naming them is what separates a mid-level answer from a junior one here.
