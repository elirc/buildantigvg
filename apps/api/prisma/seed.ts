import { existsSync } from "node:fs";
import { PrismaClient, UserRole } from "@prisma/client";
import { hashPassword } from "../src/password";
if (existsSync(".env")) process.loadEnvFile(".env");
const db = new PrismaClient();
async function main() {
  const password = process.env.DEMO_PASSWORD;
  if (!password || password.length < 12)
    throw new Error(
      "Set DEMO_PASSWORD to at least 12 characters. Seed only a disposable learning database.",
    );
  const passwordHash = await hashPassword(password);
  await db.$transaction(async (tx) => {
    for (const [slug, name, email] of [
      ["acme-corp", "Acme Corporation", "client.admin@acme.example.com"],
      ["globex", "Globex Inc", "client.admin@globex.example.com"],
    ]) {
      const tenant = await tx.tenant.upsert({
        where: { slug },
        update: {},
        create: { slug, name },
      });
      const companyId =
        slug === "acme-corp"
          ? "a1111111-1111-4111-8111-111111111111"
          : "b1111111-1111-4111-8111-111111111111";
      const existing = await tx.company.findUnique({
        where: { id: companyId },
      });
      if (existing && existing.tenantId !== tenant.id)
        throw new Error("Demo company identity is already owned elsewhere.");
      await tx.company.upsert({
        where: { id: companyId },
        update: {},
        create: {
          id: companyId,
          tenantId: tenant.id,
          name: `${name} Operations`,
          legalName: name,
        },
      });
      const existingUser = await tx.user.findUnique({ where: { email } });
      if (existingUser && existingUser.tenantId !== tenant.id)
        throw new Error("Demo email is already owned elsewhere.");
      await tx.user.upsert({
        where: { email },
        update: {},
        create: {
          tenantId: tenant.id,
          email,
          passwordHash,
          firstName: "Demo",
          lastName: "Admin",
          role: UserRole.CLIENT_ADMIN,
        },
      });
      await tx.worker.upsert({
        where: {
          tenantId_email: {
            tenantId: tenant.id,
            email: `learner@${slug}.example.com`,
          },
        },
        update: {},
        create: {
          tenantId: tenant.id,
          companyId,
          firstName: "Sample",
          lastName: "Learner",
          email: `learner@${slug}.example.com`,
          countryCode: "US",
          jobTitle: "Junior developer",
          department: "Engineering",
        },
      });
    }
  });
  console.log(
    "Demo tenants, companies, admins and draft workers are present. Existing records/passwords were preserved.",
  );
}
main()
  .catch(() => {
    console.error(
      "Seed failed. Check DEMO_PASSWORD, database schema and demo identity ownership.",
    );
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
