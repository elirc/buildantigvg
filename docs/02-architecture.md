# Architecture

React sends bearer-authenticated requests to Nest. The guard derives tenant scope from the current database account. Prisma transactions commit each worker mutation and audit together; PostgreSQL constraints protect email uniqueness and company ownership.

See the current [detailed learning guide](../astraupskill/01-CODEBASE-MAP.md) and [setup instructions](../README.md). This page replaces the earlier scaffold description so advertised behavior matches the implemented worker slice.
