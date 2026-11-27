/** Keep actionable API validation errors visible without exposing arbitrary failures. */
export function workflowErrorMessage(error: unknown): string {
  if (error && typeof error === "object" && "data" in error) {
    const data = error.data;
    if (data && typeof data === "object" && "error" in data &&
        typeof data.error === "string" && data.error !== "Validation failed" &&
        (!("status" in error) || (typeof error.status === "number" && error.status < 500))) {
      return data.error;
    }
  }
  return "Could not complete this workflow action. Check the required fields and try again. Your entries have been kept.";
}
