import { db, assemblyFormulaSettingsTable } from "@workspace/db";
import { eq } from "drizzle-orm";
import { parseDesignFormula, type DesignFormula } from "./design-formula";
import { calculateWholeCost } from "./money";
import { formulaSettingsId, requireFormulaRate } from "./formula-entity";

export type AssemblyFormula = DesignFormula;
export const parseAssemblyFormula = parseDesignFormula;

export const DEFAULT_ASSEMBLY_FORMULA: AssemblyFormula = {
  hourlyRate: "70",
  hoursPerWeek: "40",
  capacityFactor: "0.65",
};

export function defaultAssemblyFormula(entity?: string | null): AssemblyFormula {
  return entity === "TOUK" ? { ...DEFAULT_ASSEMBLY_FORMULA, hourlyRate: "" } : DEFAULT_ASSEMBLY_FORMULA;
}

export async function getAssemblyFormula(entity?: string | null, client: Pick<typeof db, "select"> = db): Promise<AssemblyFormula & { updatedAt: Date | null }> {
  const [row] = await client.select().from(assemblyFormulaSettingsTable)
    .where(eq(assemblyFormulaSettingsTable.id, formulaSettingsId(entity))).limit(1);
  return row
    ? { hourlyRate: row.hourlyRate, hoursPerWeek: row.hoursPerWeek, capacityFactor: row.capacityFactor, updatedAt: row.updatedAt }
    : { ...defaultAssemblyFormula(entity), updatedAt: null };
}

export function calculateAssemblyEstimate(hours: string, formula: AssemblyFormula, currency: "USD" | "GBP" = "USD") {
  requireFormulaRate(formula.hourlyRate, "assembly");
  const assemblyCost = Number(hours) * Number(formula.hourlyRate);
  const assemblyLeadTimeWeeks = Number(hours) / Number(formula.hoursPerWeek) / Number(formula.capacityFactor);
  if (!Number.isFinite(assemblyCost) || !Number.isFinite(assemblyLeadTimeWeeks) ||
      assemblyCost < 0 || assemblyLeadTimeWeeks < 0) {
    throw new RangeError("Assembly estimate is outside the supported numeric range");
  }
  return {
    assemblyCost: calculateWholeCost(hours, formula.hourlyRate),
    assemblyCostCurrency: currency,
    assemblyLeadTimeWeeks: assemblyLeadTimeWeeks.toFixed(2),
    assemblyHourlyRate: formula.hourlyRate,
    assemblyHoursPerWeek: formula.hoursPerWeek,
    assemblyCapacityFactor: formula.capacityFactor,
  };
}