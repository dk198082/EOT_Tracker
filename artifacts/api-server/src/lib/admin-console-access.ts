export interface AdminConsoleAccess {
  allowed: boolean;
  reason: string | null;
  roles: string[];
}

export class AdminConsoleUnavailableError extends Error {
  constructor(readonly kind: "not_configured" | "request_failed" | "invalid_response") {
    super("Admin Console access could not be verified");
    this.name = "AdminConsoleUnavailableError";
  }
}

/**
 * Server-to-server read from the Admin Console. The API key stays server-side
 * and is never included in errors, logs, or browser responses.
 */
async function getFromAdminConsole(path: string, params: Record<string, string>): Promise<unknown> {
  const baseUrl = process.env.ADMIN_CONSOLE_URL?.trim();
  const apiKey = process.env.ADMIN_CONSOLE_API_KEY;
  const appName = process.env.ADMIN_CONSOLE_APP_NAME?.trim();
  if (!baseUrl || !apiKey || !appName) {
    throw new AdminConsoleUnavailableError("not_configured");
  }

  let endpoint: URL;
  try {
    endpoint = new URL(`${baseUrl.replace(/\/+$/, "")}/api/${path}`);
    if (endpoint.protocol !== "https:") {
      throw new Error("HTTPS is required");
    }
  } catch {
    throw new AdminConsoleUnavailableError("not_configured");
  }

  for (const [name, value] of Object.entries(params)) endpoint.searchParams.set(name, value);
  endpoint.searchParams.set("app", appName);

  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: "GET",
      headers: {
        Accept: "application/json",
        "X-API-Key": apiKey,
      },
      signal: AbortSignal.timeout(5_000),
      redirect: "error",
      cache: "no-store",
      credentials: "omit",
    });
  } catch {
    throw new AdminConsoleUnavailableError("request_failed");
  }

  if (!response.ok) {
    throw new AdminConsoleUnavailableError("request_failed");
  }

  try {
    return await response.json();
  } catch {
    throw new AdminConsoleUnavailableError("invalid_response");
  }
}

/** Authorization is a fail-closed gate. */
export async function checkAdminConsoleAccess(entraObjectId: string): Promise<AdminConsoleAccess> {
  const body = await getFromAdminConsole("access-check", { entraObjectId });

  if (
    typeof body !== "object" ||
    body === null ||
    !("allowed" in body) ||
    typeof body.allowed !== "boolean" ||
    !("reason" in body) ||
    (body.reason !== null && typeof body.reason !== "string") ||
    !("roles" in body) ||
    !Array.isArray(body.roles) ||
    !body.roles.every((role) => typeof role === "string")
  ) {
    throw new AdminConsoleUnavailableError("invalid_response");
  }

  return {
    allowed: body.allowed,
    reason: body.reason,
    roles: body.roles,
  };
}

export interface AdminConsoleAppUser {
  /** Null when the person was added to the Admin Console without an Entra link. */
  entraObjectId: string | null;
  name: string;
  email: string;
}

/** Active people assigned to this app in the Admin Console. */
export async function listAdminConsoleAppUsers(): Promise<AdminConsoleAppUser[]> {
  const body = await getFromAdminConsole("app-users", {});
  const users = typeof body === "object" && body !== null && "users" in body ? body.users : undefined;
  if (!Array.isArray(users) || !users.every(isAppUser)) {
    throw new AdminConsoleUnavailableError("invalid_response");
  }
  return users.map(({ entraObjectId, name, email }) => ({ entraObjectId, name, email }));
}

function isAppUser(value: unknown): value is AdminConsoleAppUser {
  if (typeof value !== "object" || value === null) return false;
  const user = value as Record<string, unknown>;
  return (
    (user.entraObjectId === null || typeof user.entraObjectId === "string") &&
    typeof user.name === "string" &&
    typeof user.email === "string"
  );
}
