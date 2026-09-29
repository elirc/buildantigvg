# Authentication and authorization

The implemented operations roles are INTERNAL_OPS, CLIENT_ADMIN and CLIENT_HR within the assigned active tenant. Login uses salted scrypt hashes and signed thirty-minute JWTs. Each protected request reloads account and tenant status. There is no global admin workspace switch, worker self-service flow, MFA or refresh-session service.

See the current [detailed learning guide](../astraupskill/02-CONCEPTS.md) and [setup instructions](../README.md). This page replaces the earlier scaffold description so advertised behavior matches the implemented worker slice.
