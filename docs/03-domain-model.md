# Domain model

Worker version is the optimistic concurrency token. Tenant plus normalized email is unique. Company ID and tenant ID form the referenced company key. Unlinked drafts may be deleted unless related history prevents it; terminated profiles remain read-only.

See the current [detailed learning guide](../astraupskill/02-CONCEPTS.md) and [setup instructions](../README.md). This page replaces the earlier scaffold description so advertised behavior matches the implemented worker slice.
