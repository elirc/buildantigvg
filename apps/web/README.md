# Workforce operations UI

Run setup from the [repository README](../../README.md). This React/Vite app calls the loopback Nest API through the Vite `/api` proxy. The API supplies authenticated tenant scope, workers, active companies and recent worker audit events. The UI holds its token in memory and preserves failed profile drafts. Refreshing the page requires signing in again.

Use `npm run dev:web` from the repository root. Use the root verification harness to test both services with an isolated PostgreSQL database. See the [source walkthrough](../../astraupskill/01-CODEBASE-MAP.md) and [verification report](../../astraupskill/VERIFICATION.md).
