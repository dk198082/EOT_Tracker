import { describe, expect, it } from "vitest";
import { calculateCurrencyPrice, calculateEntityPrice, calculatePrice, convertedCostSource } from "../../../../eto-tracker/src/lib/price-calculation";

const costs = (a: string | null, b: string | null, c: string | null) => [
  { value: a, currency: "USD" }, { value: b, currency: "USD" }, { value: c, currency: "USD" },
] as const;

describe("Price Calculator arithmetic", () => {
  it("adds contingency to the three costs before calculating additive margin", () => {
    expect(calculatePrice(costs("1000", "500", "500"), "10", "55")).toEqual({
      contingencyCost: "200", marginCost: "1210", salesPrice: "3410",
      currency: "USD", multiCurrency: false,
    });
  });

  it("calculates mixed-currency amounts unchanged and labels all derived values Multi-Currency", () => {
    expect(calculatePrice([
      { value: "1250.00", currency: "USD" },
      { value: "350.00", currency: "EUR" },
      { value: "595.00", currency: "USD" },
    ], "10", "55")).toEqual({
      contingencyCost: "220", marginCost: "1328", salesPrice: "3743",
      currency: "Multi-Currency", multiCurrency: true,
    });
  });

  it("handles fractional percentages and live percentage changes", () => {
    expect(calculatePrice(costs("1250", "350", "595"), "12.5", "60")).toMatchObject({
      contingencyCost: "274", marginCost: "1481", salesPrice: "3950",
    });
  });

  it("rounds each derived amount half-up and totals the displayed costs", () => {
    expect(calculatePrice(costs("5", "0", "0"), "10", "50")).toMatchObject({
      contingencyCost: "1", marginCost: "3", salesPrice: "9",
    });
  });

  it("preserves exact whole amounts beyond JavaScript's safe integer limit", () => {
    expect(calculatePrice(costs("9007199254740992.01", "0.01", "0.01"), "0", "0"))
      .toMatchObject({ contingencyCost: "0", marginCost: "0", salesPrice: "9007199254740992" });
  });

  it("rounds historical source amounts so totals agree with displayed whole costs", () => {
    expect(calculatePrice(costs("0.5", "0.5", "0.5"), "10", "55"))
      .toMatchObject({ contingencyCost: "0", marginCost: "2", salesPrice: "5" });
  });

  it("accepts recorded zero costs and zero or 100% percentages", () => {
    expect(calculatePrice(costs("0", "0", "0"), "100", "100")?.salesPrice).toBe("0");
    expect(calculatePrice(costs("100", "0", "0"), "100", "100")?.salesPrice).toBe("400");
  });

  it.each([null, "", " ", "-1", "not recorded", "$100", "Infinity", "NaN"])(
    "does not invent a total from missing or invalid cost %j", (value) => {
      expect(calculatePrice(costs(value, "100", "100"), "10", "55")).toBeNull();
    },
  );

  it.each(["", " ", "-1", "101", "NaN", "Infinity"])("rejects invalid percentage %j", (value) => {
    expect(calculatePrice(costs("100", "100", "100"), value, "55")).toBeNull();
    expect(calculatePrice(costs("100", "100", "100"), "10", value)).toBeNull();
  });

  it("supports scientific notation in numeric review fields", () => {
    expect(calculatePrice(costs("1e3", "5e2", "500.00"), "1e1", "55")?.salesPrice).toBe("3410");
  });

  it("retains a shared recorded non-USD currency", () => {
    const gbp = costs("100", "100", "100").map((cost) => ({ ...cost, currency: "GBP" })) as
      [{ value: string; currency: string }, { value: string; currency: string }, { value: string; currency: string }];
    expect(calculatePrice(gbp, "10", "55")?.currency).toBe("GBP");
  });
});

describe("Entity quote pricing", () => {
  it("shows both currencies and suggests USD for TOUS", () => {
    const result = calculateEntityPrice(costs("1000", "500", "500"), "10", "55", "USD", "0.80");
    expect(result.proposed).toEqual({ USD: "3410", GBP: "2728" });
    expect(result.suggestion).toEqual({ salesPrice: "3410", currency: "USD" });
  });

  it("rounds the final converted price half-up and suggests GBP for TOUK", () => {
    const result = calculateEntityPrice(costs("5", "0", "0"), "0", "0", "GBP", "0.50");
    expect(result.proposed).toEqual({ USD: "5", GBP: "3" });
    expect(result.suggestion).toEqual({ salesPrice: "3", currency: "GBP" });
  });

  it("converts USD procurement to GBP before applying markups for TOUK", () => {
    const result = calculateEntityPrice([
      { value: "100", currency: "GBP" }, { value: "100", currency: "USD" },
      { value: "20", currency: "GBP" },
    ], "10", "50", "GBP", "0.8");
    expect(result.convertedCosts).toBe(true);
    expect(result.proposed).toEqual({ GBP: "330", USD: "413" });
    expect(result.suggestion).toEqual({ salesPrice: "330", currency: "GBP" });
  });

  it("never suggests a quote from unconverted or unsupported costs", () => {
    expect(calculateEntityPrice(costs("100", "50", "20"), "0", "0", "GBP", null).suggestion).toBeNull();
    expect(calculateEntityPrice([
      { value: "100", currency: "GBP" }, { value: "100", currency: "EUR" },
      { value: "20", currency: "GBP" },
    ], "0", "0", "GBP", "0.8")).toMatchObject({ proposed: {}, suggestion: null, price: { multiCurrency: true } });
  });
});

describe("Single-currency calculator tabs", () => {
  const mixed = [
    { value: "100", currency: "GBP" }, { value: "100", currency: "USD" }, { value: "20", currency: "GBP" },
  ] as const;

  it("shows every cost and total in GBP, converting USD costs first", () => {
    const view = calculateCurrencyPrice(mixed, "10", "50", "GBP", "0.8");
    expect(view.costs).toEqual([
      { value: "100", currency: "GBP" }, { value: "80", currency: "GBP" }, { value: "20", currency: "GBP" },
    ]);
    expect(view.price).toMatchObject({ contingencyCost: "20", marginCost: "110", salesPrice: "330", currency: "GBP", multiCurrency: false });
    expect(view.issue).toBeNull();
  });

  it("shows the same costs and total in USD using the inverse rate", () => {
    const view = calculateCurrencyPrice(mixed, "10", "50", "USD", "0.8");
    expect(view.costs.map((cost) => cost.value)).toEqual(["125", "100", "25"]);
    expect(view.price).toMatchObject({ contingencyCost: "25", marginCost: "138", salesPrice: "413", currency: "USD", multiCurrency: false });
  });

  it.each(["USD", "GBP"] as const)("sums displayed whole-number lines exactly in %s", (currency) => {
    const view = calculateCurrencyPrice(mixed, "10", "50", currency, "0.73");
    const sum = view.costs.reduce((total, cost) => total + BigInt(cost.value!), 0n)
      + BigInt(view.price!.contingencyCost) + BigInt(view.price!.marginCost);
    expect(String(sum)).toBe(view.price!.salesPrice);
    expect(mixed[0]).toEqual({ value: "100", currency: "GBP" });
  });

  it("does not relabel unconverted costs or offer a mixed-currency total without a rate", () => {
    const view = calculateCurrencyPrice(mixed, "10", "50", "GBP", null);
    expect(view.price).toBeNull();
    expect(view.issue).toBe("missing-rate");
    expect(view.costs[1]).toEqual({ value: null, currency: "GBP" });
  });

  it("allows the original currency without a rate and preserves zero", () => {
    expect(calculateCurrencyPrice(costs("0", "100", "0"), "0", "0", "USD").price?.salesPrice).toBe("100");
  });

  it("does not invent conversions for EUR, missing costs, or an invalid rate", () => {
    expect(calculateCurrencyPrice([{ value: "100", currency: "EUR" }, mixed[1], mixed[2]], "10", "50", "GBP", "0.8"))
      .toMatchObject({ price: null, issue: "unsupported-currency" });
    expect(calculateCurrencyPrice(costs(null, "100", "0"), "10", "50", "USD", "0.8").price).toBeNull();
    expect(calculateCurrencyPrice(mixed, "10", "50", "GBP", "0").issue).toBe("missing-rate");
  });
});

describe("Converted amount indicators", () => {
  it("retains the original amount and currency in both conversion directions", () => {
    expect(convertedCostSource({ value: "3000", currency: "GBP" }, { value: "3750", currency: "USD" }))
      .toEqual({ value: "3000", currency: "GBP" });
    expect(convertedCostSource({ value: "3000", currency: "USD" }, { value: "2400", currency: "GBP" }))
      .toEqual({ value: "3000", currency: "USD" });
  });

  it("marks conversions even when zero or rounding leaves the numeric amount unchanged", () => {
    expect(convertedCostSource({ value: "0", currency: "USD" }, { value: "0", currency: "GBP" })).not.toBeNull();
    expect(convertedCostSource({ value: "1", currency: "USD" }, { value: "1", currency: "GBP" })).not.toBeNull();
  });

  it("does not mark original-currency amounts, failed conversions, or missing values", () => {
    expect(convertedCostSource({ value: "100", currency: "USD" }, { value: "100", currency: "USD" })).toBeNull();
    expect(convertedCostSource({ value: "100", currency: "EUR" }, { value: null, currency: "USD" })).toBeNull();
    expect(convertedCostSource({ value: "100", currency: "GBP" }, { value: null, currency: "USD" })).toBeNull();
    expect(convertedCostSource(undefined, { value: "100", currency: "USD" })).toBeNull();
  });
});