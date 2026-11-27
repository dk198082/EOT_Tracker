export type ReviewCost = { value?: string | null; currency?: string | null };
export type QuoteCurrency = "USD" | "GBP";
export function isCalculatorCurrency(value: unknown): value is QuoteCurrency {
  return value === "USD" || value === "GBP";
}
export type SalesPriceSuggestion = { salesPrice: string; currency: QuoteCurrency };
type Decimal = { numerator: bigint; denominator: bigint };

function parseDecimal(value: string | null | undefined): Decimal | null {
  if (!value?.trim() || value.length > 512 || !Number.isFinite(Number(value))) return null;
  const match = value.trim().match(/^\+?(\d+(?:\.\d*)?|\.\d+)(?:e([+-]?\d+))?$/i);
  if (!match) return null;
  const [whole, fraction = ""] = match[1].split(".");
  const exponent = Number(match[2] ?? 0);
  if (Math.abs(exponent) > 308) return null;
  const scale = fraction.length - exponent;
  const digits = BigInt(`${whole}${fraction}`);
  return scale >= 0
    ? { numerator: digits, denominator: 10n ** BigInt(scale) }
    : { numerator: digits * 10n ** BigInt(-scale), denominator: 1n };
}

function add(a: Decimal, b: Decimal): Decimal {
  return {
    numerator: a.numerator * b.denominator + b.numerator * a.denominator,
    denominator: a.denominator * b.denominator,
  };
}

function percentageOf(amount: Decimal, percentage: Decimal): Decimal {
  return {
    numerator: amount.numerator * percentage.numerator,
    denominator: amount.denominator * percentage.denominator * 100n,
  };
}

// Half-up rounding in integer arithmetic avoids floating-point rounding errors.
function wholeAmount(amount: Decimal): bigint {
  return (amount.numerator * 2n + amount.denominator) / (amount.denominator * 2n);
}

export function roundMoneyAmount(value: string | null | undefined): string | null {
  const amount = parseDecimal(value);
  return amount ? String(wholeAmount(amount)) : null;
}

export function convertedCostSource(original: ReviewCost | undefined, displayed: ReviewCost) {
  const source = original?.currency?.trim().toUpperCase() || "USD";
  const target = displayed.currency?.trim().toUpperCase() || "USD";
  if (!original || !isCalculatorCurrency(source) || !isCalculatorCurrency(target) ||
      source === target || !parseDecimal(original.value) || !parseDecimal(displayed.value)) return null;
  return { value: original.value!, currency: source };
}

export function calculatePrice(
  costs: readonly [ReviewCost, ReviewCost, ReviewCost],
  contingencyPercent: string,
  marginPercent: string,
) {
  const amounts = costs.map((cost) => parseDecimal(cost.value));
  const contingency = parseDecimal(contingencyPercent);
  const margin = parseDecimal(marginPercent);
  if (amounts.some((amount) => !amount) || !contingency || !margin ||
    contingency.numerator > contingency.denominator * 100n ||
    margin.numerator > margin.denominator * 100n) return null;

  const base = amounts.reduce<Decimal>(
    (sum, amount) => add(sum, { numerator: wholeAmount(amount!), denominator: 1n }),
    { numerator: 0n, denominator: 1n },
  );
  const contingencyAmount = wholeAmount(percentageOf(base, contingency));
  const subtotal = add(base, { numerator: contingencyAmount, denominator: 1n });
  const marginAmount = wholeAmount(percentageOf(subtotal, margin));
  const salesAmount = wholeAmount(add(subtotal, { numerator: marginAmount, denominator: 1n }));
  const currencies = costs.map((cost) => cost.currency?.trim().toUpperCase() || "USD");
  const multiCurrency = new Set(currencies).size > 1;

  return {
    contingencyCost: String(contingencyAmount),
    marginCost: String(marginAmount),
    salesPrice: String(salesAmount),
    currency: multiCurrency ? "Multi-Currency" : currencies[0],
    multiCurrency,
  };
}

export function validExchangeRate(rate: unknown): rate is string {
  return typeof rate === "string" && rate.length <= 24 &&
    /^(?:\d+(?:\.\d+)?|\.\d+)$/.test(rate) && Number(rate) > 0;
}

function convert(amount: Decimal, from: QuoteCurrency, rate: Decimal): Decimal {
  return from === "USD"
    ? { numerator: amount.numerator * rate.numerator, denominator: amount.denominator * rate.denominator }
    : { numerator: amount.numerator * rate.denominator, denominator: amount.denominator * rate.numerator };
}

const isQuoteCurrency = (currency: string): currency is QuoteCurrency => currency === "USD" || currency === "GBP";

/** One complete calculator view; never add numbers in different currencies. */
export function calculateCurrencyPrice(
  costs: readonly [ReviewCost, ReviewCost, ReviewCost],
  contingency: string,
  margin: string,
  currency: QuoteCurrency,
  exchangeRate?: string | null,
) {
  const rate = validExchangeRate(exchangeRate) ? parseDecimal(exchangeRate) : null;
  let issue: "unsupported-currency" | "missing-rate" | null = null;
  const normalize = (cost: ReviewCost): ReviewCost => {
    const source = cost.currency?.trim().toUpperCase() || "USD";
    const amount = parseDecimal(cost.value);
    if (!isQuoteCurrency(source)) {
      issue = "unsupported-currency";
      return { currency, value: null };
    }
    if (source !== currency && !rate) {
      issue ??= "missing-rate";
      return { currency, value: null };
    }
    return {
      currency,
      value: amount ? String(wholeAmount(source === currency ? amount : convert(amount, source, rate!))) : null,
    };
  };
  const converted: [ReviewCost, ReviewCost, ReviewCost] = [
    normalize(costs[0]), normalize(costs[1]), normalize(costs[2]),
  ];
  return { costs: converted, price: calculatePrice(converted, contingency, margin), issue };
}

export function calculateEntityPrice(
  costs: readonly [ReviewCost, ReviewCost, ReviewCost],
  contingency: string,
  margin: string,
  quoteCurrency: QuoteCurrency,
  exchangeRate?: string | null,
) {
  const rate = validExchangeRate(exchangeRate) ? parseDecimal(exchangeRate) : null;
  const currencies = costs.map((cost) => cost.currency?.trim().toUpperCase() || "USD");
  const convertedCosts = !!rate && currencies.every(isQuoteCurrency) && new Set(currencies).size > 1;
  // Keep the original cost lines for display. Normalize USD/GBP costs only for
  // arithmetic, before adding contingency and margin in the entity currency.
  const normalize = (cost: ReviewCost, currency: string): ReviewCost => {
    if (!convertedCosts || !rate || currency === quoteCurrency || !isQuoteCurrency(currency)) return cost;
    const amount = parseDecimal(cost.value);
    return { currency: quoteCurrency, value: amount ? String(wholeAmount(convert(amount, currency, rate))) : null };
  };
  const price = calculatePrice([
    normalize(costs[0], currencies[0]), normalize(costs[1], currencies[1]), normalize(costs[2], currencies[2]),
  ], contingency, margin);
  const proposed: Partial<Record<QuoteCurrency, string>> = {};
  if (price && isQuoteCurrency(price.currency)) {
    const source = price.currency;
    proposed[source] = price.salesPrice;
    if (rate) {
      const other = source === "USD" ? "GBP" : "USD";
      proposed[other] = String(wholeAmount(convert({ numerator: BigInt(price.salesPrice), denominator: 1n }, source, rate)));
    }
  }
  const salesPrice = proposed[quoteCurrency];
  const suggestion: SalesPriceSuggestion | null = salesPrice === undefined ? null : { salesPrice, currency: quoteCurrency };
  return { price, proposed, suggestion, convertedCosts, rateConfigured: rate !== null };
}