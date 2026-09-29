import { z } from "zod";
export const id = z.string().uuid();
const text = (max: number) => z.string().trim().min(1).max(max);
export const profile = z
  .object({
    firstName: text(80),
    lastName: text(80),
    email: z
      .string()
      .trim()
      .email()
      .max(254)
      .transform((v) => v.toLowerCase()),
    companyId: id,
    countryCode: z
      .string()
      .regex(/^[A-Z]{2}$/, "Use a two-letter uppercase country code."),
    jobTitle: z.string().trim().max(120),
    department: z.string().trim().max(100),
  })
  .strict();
export const version = z.number().int().min(1).max(2147483646);
export const update = profile.extend({ version }).strict();
export const changeStatus = z
  .object({
    version,
    status: z.enum(["DRAFT", "ONBOARDING", "ACTIVE", "PAUSED", "TERMINATED"]),
  })
  .strict();
export const deletion = z.object({ version }).strict();
const pageNumber = (max: number, fallback: number) =>
  z
    .string()
    .regex(/^[1-9][0-9]*$/)
    .transform(Number)
    .pipe(z.number().int().max(max))
    .optional()
    .default(String(fallback));
export const query = z
  .object({
    page: pageNumber(10000, 1),
    limit: pageNumber(50, 20),
    q: z.string().trim().max(100).optional().default(""),
    status: z
      .enum(["DRAFT", "ONBOARDING", "ACTIVE", "PAUSED", "TERMINATED"])
      .optional(),
  })
  .strict();
export const transitions: Record<string, readonly string[]> = {
  DRAFT: ["ONBOARDING"],
  ONBOARDING: ["ACTIVE", "TERMINATED"],
  ACTIVE: ["PAUSED", "TERMINATED"],
  PAUSED: ["ACTIVE", "TERMINATED"],
  TERMINATED: [],
};
