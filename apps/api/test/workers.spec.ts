import { INestApplication } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import request = require("supertest");
import { randomUUID } from "node:crypto";
import { createApp } from "../src/app";
import { Database } from "../src/db";
import { hashPassword, verifyPassword } from "../src/password";
const url = new URL(process.env.DATABASE_URL ?? "http://invalid");
if (
  process.env.WORKFORCE_TEST_DATABASE !== "owned-temporary-cluster" ||
  url.hostname !== "127.0.0.1" ||
  url.pathname !== "/astra_workforce_test"
)
  throw new Error("Tests require the helper-owned disposable database.");
let app: INestApplication,
  db: Database,
  token: string,
  otherToken: string,
  tenant: string,
  otherTenant: string,
  company: string,
  otherCompany: string,
  user: string,
  passwordHash: string;
const password = "Synthetic-Test-Password-2026";
const signer = new JwtService();
const sign = (sub: string) =>
  signer.sign(
    { sub },
    {
      secret: process.env.JWT_SECRET,
      algorithm: "HS256",
      issuer: "globalworkforce-local",
      audience: "operations-ui",
      expiresIn: "30m",
    },
  );
const api = () => request(app.getHttpServer());
const input = (email = "person@example.test") => ({
  firstName: "Ada",
  lastName: "Learner",
  email,
  companyId: company,
  countryCode: "US",
  jobTitle: "Developer",
  department: "Engineering",
});
const create = async (email?: string) => {
  const r = await api()
    .post("/api/workers")
    .auth(token, { type: "bearer" })
    .send(input(email))
    .expect(201);
  return r.body;
};
beforeAll(async () => {
  const started = Date.now();
  passwordHash = await hashPassword(password);
  console.info(`Fixture password ready in ${Date.now() - started} ms`);
  app = await createApp();
  db = app.get(Database);
  console.info(`Application and database ready in ${Date.now() - started} ms`);
}, 30000);
afterAll(async () => {
  try {
    if (db) {
      await db.$executeRawUnsafe('TRUNCATE TABLE "Tenant" CASCADE');
      await db.user.deleteMany({});
    }
  } finally {
    await app?.close();
  }
});
beforeEach(async () => {
  await db.$executeRawUnsafe('TRUNCATE TABLE "Tenant" CASCADE');
  await db.user.deleteMany({});
  const a = await db.tenant.create({ data: { name: "Acme", slug: "acme" } });
  const b = await db.tenant.create({
    data: { name: "Globex", slug: "globex" },
  });
  tenant = a.id;
  otherTenant = b.id;
  company = (
    await db.company.create({
      data: { tenantId: tenant, name: "Acme Operations", legalName: "Acme" },
    })
  ).id;
  otherCompany = (
    await db.company.create({
      data: {
        tenantId: otherTenant,
        name: "Globex Operations",
        legalName: "Globex",
      },
    })
  ).id;
  user = (
    await db.user.create({
      data: {
        tenantId: tenant,
        email: "admin@acme.test",
        passwordHash,
        firstName: "Admin",
        lastName: "A",
        role: "CLIENT_ADMIN",
      },
    })
  ).id;
  const other = (
    await db.user.create({
      data: {
        tenantId: otherTenant,
        email: "admin@globex.test",
        passwordHash,
        firstName: "Admin",
        lastName: "B",
        role: "CLIENT_ADMIN",
      },
    })
  ).id;
  token = sign(user);
  otherToken = sign(other);
});
it("hashes salted passwords and rejects incorrect or malformed values", async () => {
  expect(await verifyPassword(password, passwordHash)).toBe(true);
  expect(await verifyPassword("wrong", passwordHash)).toBe(false);
  expect(await verifyPassword(password, "broken")).toBe(false);
  expect(await hashPassword(password)).not.toBe(passwordHash);
});
it("signs in without returning password hashes and scopes the identity", async () => {
  const r = await api()
    .post("/api/auth/login")
    .send({ email: "ADMIN@ACME.TEST", password })
    .expect(200);
  expect(r.body.actor.tenantId).toBe(tenant);
  expect(JSON.stringify(r.body)).not.toContain(passwordHash);
  await api().get("/api/me").auth(r.body.token, { type: "bearer" }).expect(200);
});
it("rejects wrong passwords and unknown login fields", async () => {
  await api()
    .post("/api/auth/login")
    .send({ email: "admin@acme.test", password: "wrong" })
    .expect(401);
  await api()
    .post("/api/auth/login")
    .send({ email: "admin@acme.test", password, tenantId: otherTenant })
    .expect(400);
});
it("requires a valid token for directory reads", async () => {
  await api().get("/api/workers").expect(401);
  await api()
    .get("/api/workers")
    .auth(token + "x", { type: "bearer" })
    .expect(401);
});
it("rechecks suspended users and tenants after token issuance", async () => {
  await db.user.update({ where: { id: user }, data: { status: "SUSPENDED" } });
  await api().get("/api/workers").auth(token, { type: "bearer" }).expect(401);
  await db.user.update({ where: { id: user }, data: { status: "ACTIVE" } });
  await db.tenant.update({
    where: { id: tenant },
    data: { status: "SUSPENDED" },
  });
  await api().get("/api/workers").auth(token, { type: "bearer" }).expect(401);
});
it("denies worker and unscoped platform roles", async () => {
  await db.user.update({ where: { id: user }, data: { role: "WORKER" } });
  await api().get("/api/workers").auth(token, { type: "bearer" }).expect(403);
  await db.user.update({
    where: { id: user },
    data: { role: "PLATFORM_ADMIN", tenantId: null },
  });
  await api().get("/api/workers").auth(token, { type: "bearer" }).expect(401);
});
it("creates a draft with a resolvable Location and transactional audit", async () => {
  const r = await api()
    .post("/api/workers")
    .auth(token, { type: "bearer" })
    .send(input())
    .expect(201);
  expect(r.headers.location).toBe(`/api/workers/${r.body.id}`);
  const read = await api()
    .get(r.headers.location)
    .auth(token, { type: "bearer" })
    .expect(200);
  expect(read.body).toMatchObject({
    version: 1,
    employmentStatus: "DRAFT",
    tenantId: tenant,
  });
  expect(
    await db.auditLog.count({
      where: { entityId: r.body.id, action: "WORKER_CREATED" },
    }),
  ).toBe(1);
});
it.each([
  { firstName: " " },
  { email: "bad" },
  { countryCode: "usa" },
  { companyId: "bad" },
  { tenantId: "spoof" },
  { employmentStatus: "ACTIVE" },
  { jobTitle: "x".repeat(121) },
])("rejects invalid or caller-owned fields %j", async (patch) => {
  await api()
    .post("/api/workers")
    .auth(token, { type: "bearer" })
    .send({ ...input(), ...patch })
    .expect(400);
  expect(await db.worker.count()).toBe(0);
  expect(await db.auditLog.count()).toBe(0);
});
it("normalizes email and enforces uniqueness within each tenant", async () => {
  await create("PERSON@EXAMPLE.TEST");
  await api()
    .post("/api/workers")
    .auth(token, { type: "bearer" })
    .send(input())
    .expect(409);
  await api()
    .post("/api/workers")
    .auth(otherToken, { type: "bearer" })
    .send({ ...input(), companyId: otherCompany })
    .expect(201);
  expect(await db.worker.count()).toBe(2);
});
it("admits one concurrent duplicate creation and one audit", async () => {
  const values = await Promise.all(
    [1, 2].map(() =>
      api().post("/api/workers").auth(token, { type: "bearer" }).send(input()),
    ),
  );
  expect(values.map((v) => v.status).sort()).toEqual([201, 409]);
  expect(await db.worker.count()).toBe(1);
  expect(await db.auditLog.count()).toBe(1);
});
it("filters and paginates with stable identities and strict bounds", async () => {
  for (let i = 0; i < 3; i++) await create(`person${i}@example.test`);
  const a = await api()
    .get("/api/workers?limit=2&page=1&q=person")
    .auth(token, { type: "bearer" })
    .expect(200);
  const b = await api()
    .get("/api/workers?limit=2&page=2&q=person")
    .auth(token, { type: "bearer" })
    .expect(200);
  expect(a.body.total).toBe(3);
  expect(
    new Set([...a.body.items, ...b.body.items].map((w: { id: string }) => w.id))
      .size,
  ).toBe(3);
  for (const q of [
    "limit=51",
    "page=0",
    "limit=2x",
    "q=a&q=b",
    "tenantId=spoof",
  ])
    await api()
      .get("/api/workers?" + q)
      .auth(token, { type: "bearer" })
      .expect(400);
});
it("hides foreign workers for every item operation and excludes foreign audit", async () => {
  const w = await create();
  await api()
    .get(`/api/workers/${w.id}`)
    .auth(otherToken, { type: "bearer" })
    .expect(404);
  await api()
    .put(`/api/workers/${w.id}`)
    .auth(otherToken, { type: "bearer" })
    .send({ ...input(), companyId: otherCompany, version: 1 })
    .expect(404);
  await api()
    .post(`/api/workers/${w.id}/status`)
    .auth(otherToken, { type: "bearer" })
    .send({ version: 1, status: "ONBOARDING" })
    .expect(404);
  await api()
    .delete(`/api/workers/${w.id}`)
    .auth(otherToken, { type: "bearer" })
    .send({ version: 1 })
    .expect(404);
  expect(
    (await api().get("/api/workers").auth(otherToken, { type: "bearer" })).body
      .total,
  ).toBe(0);
  expect(
    (await api().get("/api/audit").auth(otherToken, { type: "bearer" })).body,
  ).toEqual([]);
});
it("rejects cross-tenant company assignment in API and database", async () => {
  await api()
    .post("/api/workers")
    .auth(token, { type: "bearer" })
    .send({ ...input(), companyId: otherCompany })
    .expect(409);
  await expect(
    db.worker.create({
      data: { ...input(), companyId: otherCompany, tenantId: tenant },
    }),
  ).rejects.toMatchObject({ code: "P2003" });
});
it("rejects inactive companies", async () => {
  await db.company.update({
    where: { id: company },
    data: { status: "INACTIVE" },
  });
  await api()
    .post("/api/workers")
    .auth(token, { type: "bearer" })
    .send(input())
    .expect(409);
  expect(
    (await api().get("/api/companies").auth(token, { type: "bearer" })).body,
  ).toEqual([]);
});
it("updates a profile and rejects a stale proposal without another audit", async () => {
  const w = await create();
  await api()
    .put(`/api/workers/${w.id}`)
    .auth(token, { type: "bearer" })
    .send({ ...input(), firstName: "Grace", version: 1 })
    .expect(200);
  await api()
    .put(`/api/workers/${w.id}`)
    .auth(token, { type: "bearer" })
    .send({ ...input(), firstName: "Stale", version: 1 })
    .expect(409);
  expect(
    (await db.worker.findUniqueOrThrow({ where: { id: w.id } })).firstName,
  ).toBe("Grace");
  expect(await db.auditLog.count()).toBe(2);
});
it("allows exactly one competing versioned update", async () => {
  const w = await create();
  const results = await Promise.all(
    ["One", "Two"].map((firstName) =>
      api()
        .put(`/api/workers/${w.id}`)
        .auth(token, { type: "bearer" })
        .send({ ...input(), firstName, version: 1 }),
    ),
  );
  expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  expect(
    (await db.worker.findUniqueOrThrow({ where: { id: w.id } })).version,
  ).toBe(2);
  expect(await db.auditLog.count()).toBe(2);
});
it("uses the status graph and prevents deleting or editing terminated history", async () => {
  const w = await create();
  await api()
    .post(`/api/workers/${w.id}/status`)
    .auth(token, { type: "bearer" })
    .send({ version: 1, status: "ACTIVE" })
    .expect(409);
  let version = 1;
  for (const status of [
    "ONBOARDING",
    "ACTIVE",
    "PAUSED",
    "ACTIVE",
    "TERMINATED",
  ]) {
    const r = await api()
      .post(`/api/workers/${w.id}/status`)
      .auth(token, { type: "bearer" })
      .send({ version, status })
      .expect(200);
    expect(r.body.version).toBe(++version);
  }
  await api()
    .put(`/api/workers/${w.id}`)
    .auth(token, { type: "bearer" })
    .send({ ...input(), version })
    .expect(409);
  await api()
    .delete(`/api/workers/${w.id}`)
    .auth(token, { type: "bearer" })
    .send({ version })
    .expect(409);
});
it("rejects stale deletion and records accepted deletion without removing audit history", async () => {
  const w = await create();
  await api()
    .delete(`/api/workers/${w.id}`)
    .auth(token, { type: "bearer" })
    .send({ version: 2 })
    .expect(409);
  await api()
    .delete(`/api/workers/${w.id}`)
    .auth(token, { type: "bearer" })
    .send({ version: 1 })
    .expect(200);
  await api()
    .get(`/api/workers/${w.id}`)
    .auth(token, { type: "bearer" })
    .expect(404);
  expect(await db.auditLog.count({ where: { entityId: w.id } })).toBe(2);
});
it("protects linked draft history with a database foreign key", async () => {
  const w = await create();
  await db.onboardingPlan.create({
    data: { tenantId: tenant, workerId: w.id },
  });
  await api()
    .delete(`/api/workers/${w.id}`)
    .auth(token, { type: "bearer" })
    .send({ version: 1 })
    .expect(409);
  expect(await db.worker.count()).toBe(1);
  expect(await db.auditLog.count()).toBe(1);
});
it("rolls back profile changes when the database rejects its audit insert", async () => {
  const w = await create();
  await db.$executeRawUnsafe(
    `CREATE FUNCTION reject_worker_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.action = 'WORKER_UPDATED' THEN RAISE EXCEPTION 'synthetic audit failure'; END IF; RETURN NEW; END $$`,
  );
  await db.$executeRawUnsafe(
    'CREATE TRIGGER reject_worker_audit BEFORE INSERT ON "AuditLog" FOR EACH ROW EXECUTE FUNCTION reject_worker_audit()',
  );
  try {
    const r = await api()
      .put(`/api/workers/${w.id}`)
      .auth(token, { type: "bearer" })
      .send({ ...input(), firstName: "Not accepted", version: 1 })
      .expect(500);
    expect(r.body.error).not.toContain("synthetic");
    expect(r.body.requestId).toBe(r.headers["x-request-id"]);
    expect(
      (await db.worker.findUniqueOrThrow({ where: { id: w.id } })).firstName,
    ).toBe("Ada");
    expect(await db.auditLog.count()).toBe(1);
  } finally {
    await db.$executeRawUnsafe(
      'DROP TRIGGER reject_worker_audit ON "AuditLog"',
    );
    await db.$executeRawUnsafe("DROP FUNCTION reject_worker_audit()");
  }
});
it("bounds request bodies and rejects malformed JSON with request references", async () => {
  const malformed = await api()
    .post("/api/workers")
    .auth(token, { type: "bearer" })
    .set("Content-Type", "application/json")
    .send("{bad")
    .expect(400);
  expect(malformed.body.requestId).toBeTruthy();
  await api()
    .post("/api/workers")
    .auth(token, { type: "bearer" })
    .send({ ...input(), firstName: "x".repeat(40000) })
    .expect(413);
});
it("returns not found for absent valid identities and bad request for malformed identities", async () => {
  await api()
    .get("/api/workers/" + randomUUID())
    .auth(token, { type: "bearer" })
    .expect(404);
  await api()
    .get("/api/workers/not-a-uuid")
    .auth(token, { type: "bearer" })
    .expect(400);
});
it("rate limits sign-in attempts in this process", async () => {
  let limited = false;
  for (let i = 0; i < 22; i++) {
    const r = await api()
      .post("/api/auth/login")
      .send({ email: "admin@acme.test", password: "bad" });
    if (r.status === 429) {
      limited = true;
      break;
    }
    expect(r.status).toBe(401);
  }
  expect(limited).toBe(true);
}, 20000);
