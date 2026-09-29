# Testing strategy

The API suite uses a fresh helper-owned PostgreSQL cluster and actual Nest routes. Competing updates, foreign tenant IDs and a database audit-rejection trigger exercise the important boundaries. Chromium scenarios cover drafts, CRUD, lifecycle, workspace changes, failure presentation and responsive layout.

See the current [detailed learning guide](../astraupskill/04-TESTING-AND-DEBUGGING.md) and [setup instructions](../README.md). This page replaces the earlier scaffold description so advertised behavior matches the implemented worker slice.
