export class ApiError extends Error {
  status: number;
  requestId?: string;
  constructor(message: string, status: number, requestId?: string) {
    super(message);
    this.status = status;
    this.requestId = requestId;
  }
}
export async function request<T>(
  path: string,
  token: string,
  method = "GET",
  body?: unknown,
): Promise<T> {
  const response = await fetch(`/api${path}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const value = await response
    .json()
    .catch(() => ({ error: "The server returned an unreadable response." }));
  if (!response.ok)
    throw new ApiError(
      value.error ?? "Request failed.",
      response.status,
      value.requestId,
    );
  return value;
}
export type Actor = {
  id: string;
  tenantId: string;
  email: string;
  role: string;
  tenantName: string;
};
export type Company = { id: string; name: string };
export type Profile = {
  firstName: string;
  lastName: string;
  email: string;
  companyId: string;
  countryCode: string;
  jobTitle: string;
  department: string;
};
export type Worker = Profile & {
  id: string;
  version: number;
  employmentStatus: string;
  company: Company;
};
export type Audit = {
  id: string;
  action: string;
  entityId: string;
  actorUserId: string;
  createdAt: string;
};
export type Page = {
  items: Worker[];
  total: number;
  page: number;
  limit: number;
};
export const moves: Record<string, string[]> = {
  DRAFT: ["ONBOARDING"],
  ONBOARDING: ["ACTIVE", "TERMINATED"],
  ACTIVE: ["PAUSED", "TERMINATED"],
  PAUSED: ["ACTIVE", "TERMINATED"],
  TERMINATED: [],
};
export const profileOf = (w: Worker): Profile => ({
  firstName: w.firstName,
  lastName: w.lastName,
  email: w.email,
  companyId: w.companyId,
  countryCode: w.countryCode,
  jobTitle: w.jobTitle ?? "",
  department: w.department ?? "",
});
