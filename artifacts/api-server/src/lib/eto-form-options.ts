/**
 * Choices on the New ETO Request form, for other apps that show the same form (the Quote Configurator).
 * Must match the lists in artifacts/eto-tracker/src/pages/NewEtoRequest.tsx; a test checks that they do.
 */
export const ETO_FORM_OPTIONS = {
  distributor: ["Yes", "No"],
  requestType: ["Accessory", "Environmental testing", "Software", "Load Frame"],
  machineType: ["ST", "SL", "Impact", "MFI", "HDVT", "Other"],
  expectedForceUnit: ["kN", "lbs", "N"],
  expectedDisplacementUnit: ["mm", "in"],
  budgetCurrency: ["USD", "GBP", "EUR", "CNY"],
} as const;

export const ETO_FORM_DEFAULTS = {
  expectedForceUnit: "N",
  expectedDisplacementUnit: "mm",
  budgetCurrency: "USD",
} as const;
