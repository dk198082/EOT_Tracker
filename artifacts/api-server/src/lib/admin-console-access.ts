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
 * Authorization is a fail-closed gate. The API key stays server-side and is
 * never included in errors, logs, or browser responses.
 */
export async function checkAdminConsoleAccess(entraObjectId: string): Promise<AdminConsoleAccess> {
  const baseUrl = process.env.ADMIN_CONSOLE_URL?.trim();
  const apiKey = process.env.ADMIN_CONSOLE_API_KEY;
  const appName = process.env.ADMIN_CONSOLE_APP_NAME?.trim();
  if (!baseUrl || !apiKey || !appName) {
    throw new AdminConsoleUnavailableError("not_configured");
  }

  let endpoint: URL;
  try {
    endpoint = new URL(`${baseUrl.replace(/\/+$/, "")}/api/access-check`);
    if (endpoint.protocol !== "https:") {
      throw new Error("HTTPS is required");
    }
  } catch {
    throw new AdminConsoleUnavailableError("not_configured");
  }

  endpoint.searchParams.set("entraObjectId", entraObjectId);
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

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new AdminConsoleUnavailableError("invalid_response");
  }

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
