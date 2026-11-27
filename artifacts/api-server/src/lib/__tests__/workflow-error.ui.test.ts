import { describe, expect, it } from "vitest";
import { workflowErrorMessage } from "../../../../eto-tracker/src/lib/workflow-error";

describe("Workflow action feedback", () => {
  it("shows the exact missing formula instruction returned by the API", () => {
    const message = "Set the TOUK assembly hourly rate in Admin before calculating this review.";
    expect(workflowErrorMessage({ status: 422, data: { error: message } })).toBe(message);
  });

  it("keeps permission and stale-stage explanations actionable", () => {
    for (const status of [403, 409]) {
      expect(workflowErrorMessage({ status, data: { error: "Refresh this request before continuing." } }))
        .toBe("Refresh this request before continuing.");
    }
  });

  it.each([null, new Error("Network error"), { status: 500, data: { error: "Database internals" } },
    { status: 422, data: { error: "Validation failed" } }])("handles non-actionable errors safely", (error) => {
    expect(workflowErrorMessage(error)).toContain("Your entries have been kept");
  });
});
