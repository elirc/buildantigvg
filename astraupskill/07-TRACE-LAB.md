# Trace authorization, conflict and rollback

Begin with a disposable database and the two seeded administrator accounts. Sign into Acme, create a worker and copy its UUID from the create response. Sign out and sign into Globex. The directory and recent activity should show Globex data. Send a GET for the copied UUID using Globex's token through a local HTTP client. The response is not found. Repeat with update, status and delete using otherwise valid payloads. The server should never adopt a tenant ID from the request body to make the foreign row accessible.

Read the guard and list the inputs it trusts. The token signature validates the subject, but the role and tenant used for authorization are loaded from PostgreSQL. In the isolated test fixture, suspend the user after issuing a token. The next protected request should fail. Explain the remaining race: a request whose guard already completed is not retroactively canceled by a later suspension. Stronger immediate revocation would require an explicit transaction or session policy.

Next, sign into Acme in two separate tabs and open the same draft worker. Record its version. Submit a title change from A, then a different title from B. Observe the 409 and preserved fields in B. Refresh directory and verify that it does not silently replace the open form's captured version. Cancel Load current worker once, then accept it. The explicit accepted reload replaces the proposal and establishes the current version for a deliberate new edit.

For the rollback trace, run the integration case that creates a rejecting audit trigger. Write down the transaction steps before running it: fetch scoped worker, check state/company, conditional update, read resulting row, insert audit, trigger exception, rollback, generic error response. Query both worker and audit afterward. The worker should retain its old version and the rejected audit should not exist. The request reference ties the visible error to the server event without exposing SQL or employee details.

Finally, follow a successful lifecycle: DRAFT to ONBOARDING to ACTIVE to PAUSED to ACTIVE to TERMINATED. Try deleting after onboarding begins and editing after termination. These failures protect the declared local workflow history. They do not check contracts or country compliance, because those services have not been built. Record a table with actor tenant, worker tenant, expected version, requested action, response and final row version. Include one success, one ownership failure, one conflict and one rollback. This makes your understanding reviewable and exposes where an assumption differs from observed behavior.

## The routes the cross-tenant probe hits

The GET/PUT/status/delete calls in the ownership round all enter through one controller, and none of them accept a tenant from the body: the tenant travels on `req.actor`, which the guard loads from PostgreSQL. From `apps/api/src/workers.ts:233-246`:

```ts
  @Get("workers") list(@Req() req: ActorRequest, @Query() q: unknown) {
    return this.workers.list(req.actor, q);
  }
  @Get("workers/:id") get(@Req() req: ActorRequest, @Param("id") id: string) {
    return this.workers.get(req.actor, id);
  }
  @Post("workers") async create(
    @Req() req: ActorRequest,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    const worker = await this.workers.create(req.actor, body);
    res.setHeader("Location", `/api/workers/${worker.id}`);
    return worker;
  }
```

