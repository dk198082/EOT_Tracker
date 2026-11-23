import { db, etoRequestsTable } from "@workspace/db";
import { eq } from "drizzle-orm";

export type FormulaEntity = "TOUS" | "TOUK";

// The existing singleton (id 1) remains TOUS for backward compatibility.
export const formulaSettingsId = (entity?: string | null) => entity === "TOUK" ? 2 : 1;
export const formulaCurrency = (entity?: string | null) => entity === "TOUK" ? "GBP" : "USD";

export class FormulaNotConfiguredError extends Error {}

export function requireFormulaRate(hourlyRate: string, name: string) {
  if (!hourlyRate) {
    throw new FormulaNotConfiguredError(`Set the TOUK ${name} hourly rate in Admin before calculating this review.`);
  }
}

export async function getRequestFormulaEntity(id: number) {
  const [request] = await db.select({ entity: etoRequestsTable.entity }).from(etoRequestsTable)
    .where(eq(etoRequestsTable.id, id)).limit(1);
  return request?.entity;
}
