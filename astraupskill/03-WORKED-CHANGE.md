# Worked change: update a worker without losing another edit

Create a draft worker through the UI and open Edit. Read the response in the network panel: the record includes a UUID, its tenant, company, employment status and version 1. The editor copies only profile fields into `draft` and retains the accepted record in `editing`. Type a different job title. Nothing has reached PostgreSQL yet, even though the input visibly changed.

The Save worker handler sends a complete editable profile plus the captured version. A shortened teaching example looks like this:

```json
{
  "firstName": "Ada",
  "lastName": "Learner",
  "email": "ada@example.test",
  "companyId": "a1111111-1111-4111-8111-111111111111",
  "countryCode": "US",
  "jobTitle": "Software developer",
  "department": "Engineering",
  "version": 1
}
```

Use the actual company ID from your seed or company selector; this example ID belongs to the documented disposable seed. The request goes to `PUT /api/workers/:id` with the token in the Authorization header. There is no tenant or employment-status field in the editable profile. Adding one causes strict validation to reject the body rather than accidentally changing ownership or bypassing the status graph.

The guard authenticates the caller. The service validates input, starts a transaction and looks up the worker inside the actor's tenant. It rejects a terminated profile and verifies that the selected company is active in the same workspace. The conditional update matches the expected version and increments it. After retrieving the accepted row, the service inserts WORKER_UPDATED with the actor, worker identity and resulting version. Only the transaction's successful completion returns that row to the controller.

Now repeat with two tabs signed into the same workspace. Both open revision 1. A changes the title and saves, producing revision 2. B submits a different title with revision 1 and receives a conflict. The UI displays the message and reference, keeps B's fields and leaves its captured version unchanged. Refresh directory does not secretly rebase the open editor. Load current worker requires confirmation before replacing it with the saved profile.

Inspect the audit table after this sequence: create and A's update exist; B's rejected attempt did not become a successful audit event. A security-event log of rejected requests would be a separate feature. Do not confuse recording accepted domain changes with logging every attempted request. The implementation intentionally stores minimal audit metadata instead of duplicating the whole employee profile in another table.
