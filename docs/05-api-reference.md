# API reference

All paths use /api. POST /auth/login accepts email/password. Authenticated GET /me, /companies and /audit return current identity, up to 100 active company choices and the latest 30 worker events. GET /workers supports page, limit (maximum 50), q and status. POST /workers creates a draft. GET /workers/:id reads it. PUT /workers/:id accepts the complete editable profile plus version. POST /workers/:id/status accepts version/status. DELETE /workers/:id accepts a JSON body with version. Unknown body/query fields are rejected. Item access is tenant-scoped.

See the current [detailed learning guide](../astraupskill/03-WORKED-CHANGE.md) and [setup instructions](../README.md). This page replaces the earlier scaffold description so advertised behavior matches the implemented worker slice.
