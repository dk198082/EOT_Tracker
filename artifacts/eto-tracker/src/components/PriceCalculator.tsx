import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  useGetEtoPriceCalculator,
  useUpdateEtoPriceCalculator,
  getGetEtoPriceCalculatorQueryKey,
  getListDetailChangesQueryKey,
  getGetEtoRequestQueryKey,
} from "@workspace/api-client-react";
import { toast } from "sonner";
import { ArrowRightLeft } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { calculateCurrencyPrice, convertedCostSource, validExchangeRate, type QuoteCurrency, type SalesPriceSuggestion } from "@/lib/price-calculation";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatMoney } from "@/lib/money";
import { CalculatedLeadTime } from "@/components/CalculatedLeadTime";
import type { ReviewLeadTimes } from "@/lib/lead-time-calculation";

type Cost = { value?: string | null; currency?: string | null; loading?: boolean; error?: boolean };
type ReviewRisk = { score?: string | null; notes?: string | null; loading?: boolean; error?: boolean };

interface Props {
  etoId: number;
  canEdit: boolean;
  archived?: boolean;
  quoteCurrency: QuoteCurrency;
  design: Cost;
  procure: Cost;
  assembly: Cost;
  leadTimes: ReviewLeadTimes;
  engineeringRisk?: ReviewRisk;
  productionRisk?: ReviewRisk;
  onSalesPriceChange?: (price: SalesPriceSuggestion | null) => void;
}

function validPct(v: string) {
  const n = Number(v);
  return v.trim() !== "" && Number.isFinite(n) && n >= 0 && n <= 100;
}

function CostRow({ label, cost, original, testId }: { label: string; cost: Cost; original?: Cost; testId: string }) {
  let body: React.ReactNode;
  const source = !cost.loading && !cost.error ? convertedCostSource(original, cost) : null;
  if (cost.loading) body = <span className="text-slate-400">Loading…</span>;
  else if (cost.error) body = <span className="text-red-600">Could not load</span>;
  else if (cost.value === null || cost.value === undefined || cost.value === "")
    body = <span className="text-slate-400 italic">Not recorded</span>;
  else body = <span className="font-medium text-slate-900">{formatMoney(cost.value, cost.currency ?? "USD")}</span>;
  return (
    <div className="flex items-center justify-between text-sm" data-testid={testId}>
      <span className="text-slate-600">{label}</span>
      <span className="inline-flex items-center gap-1.5">
        {source && (
          <Tooltip delayDuration={200}>
            <TooltipTrigger asChild>
              <button type="button"
                aria-label={`${label} converted from ${formatMoney(source.value, source.currency)} ${source.currency}`}
                className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-blue-700 hover:bg-blue-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                data-testid={`${testId}-converted`}>
                <ArrowRightLeft className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="top" collisionPadding={12}
              className="z-[100] max-w-[min(20rem,calc(100vw-2rem)) border border-slate-200 bg-white p-3 text-sm font-normal text-slate-800 shadow-lg">
              Converted from {formatMoney(source.value, source.currency)} {source.currency}
            </TooltipContent>
          </Tooltip>
        )}
        {body}
      </span>
    </div>
  );
}

function CalculatedRow({ label, value, currency, loading, testId, total = false }: {
  label: string; value?: string; currency?: string; loading: boolean; testId: string; total?: boolean;
}) {
  return (
    <div className={`flex items-center justify-between gap-3 text-sm ${total ? "border-t border-slate-200 pt-3 font-semibold" : ""}`}
      data-testid={testId}>
      <span className={total ? "text-slate-900" : "text-slate-600"}>{label}</span>
      <span className={`text-right tabular-nums ${value !== undefined ? "font-medium text-slate-900" : "text-slate-400"}`}>
        {loading ? "Loading…" : value !== undefined ? formatMoney(value, currency ?? "USD") : "Not available"}
      </span>
    </div>
  );
}

function RiskRow({ label, risk, testId }: { label: string; risk: ReviewRisk; testId: string }) {
  const value = risk.loading
    ? "Loading…"
    : risk.error
      ? "Could not load"
      : risk.score || "Not recorded";
  return (
    <div className="flex items-start justify-between gap-3 text-sm" data-testid={testId}>
      <span className="shrink-0 text-slate-600">{label}</span>
      <span className={`text-right ${risk.error ? "text-red-600" : "text-slate-900"}`}>{value}</span>
    </div>
  );
}

function RiskNotesRow({ label, risk, testId }: { label: string; risk: ReviewRisk; testId: string }) {
  if (risk.score !== "High") return null;
  const value = risk.loading
    ? "Loading…"
    : risk.error
      ? "Could not load"
      : risk.notes?.trim() || "Not recorded";
  return (
    <div className="space-y-1 text-sm" data-testid={testId}>
      <span className="text-slate-600">{label}</span>
      <p className={`break-words ${risk.error ? "text-red-600" : "text-slate-900"}`}>{value}</p>
    </div>
  );
}

export function PriceCalculator({ etoId, canEdit, archived = false, quoteCurrency, design, procure, assembly, leadTimes, engineeringRisk = {}, productionRisk = {}, onSalesPriceChange }: Props) {
  const qc = useQueryClient();
  const calc = useGetEtoPriceCalculator(etoId);
  const update = useUpdateEtoPriceCalculator();
  const [draft, setDraft] = useState<{ c: string; m: string } | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  // Browsing another currency never changes the entity's quote default.
  const [selectedCurrency, setSelectedCurrency] = useState<QuoteCurrency>(quoteCurrency);
  useEffect(() => { setSelectedCurrency(quoteCurrency); }, [etoId, quoteCurrency]);

  const base = calc.data && (!archived || calc.data.saved)
    ? { c: calc.data.contingencyPercent, m: calc.data.marginPercent }
    : null;
  const cur = draft ?? base;
  const changed = !!draft && !!base && (draft.c !== base.c || draft.m !== base.m);
  const valid = !!cur && validPct(cur.c) && validPct(cur.m);
  const unsaved = calc.data && !calc.data.saved;
  const loadErr = calc.isError;
  const loading = calc.isPending;
  const costsLoading = !!(design.loading || procure.loading || assembly.loading);
  const costsError = !!(design.error || procure.error || assembly.error);
  const rate = archived ? null : calc.data?.usdToGbpRate;
  const ready = cur && valid && !loading && !loadErr && !costsLoading && !costsError;
  const usd = calculateCurrencyPrice([design, procure, assembly], cur?.c ?? "", cur?.m ?? "", "USD", rate);
  const gbp = calculateCurrencyPrice([design, procure, assembly], cur?.c ?? "", cur?.m ?? "", "GBP", rate);
  const entityView = quoteCurrency === "GBP" ? gbp : usd;
  const salesPrice = ready ? entityView.price?.salesPrice : undefined;
  useEffect(() => {
    onSalesPriceChange?.(salesPrice !== undefined ? { salesPrice, currency: quoteCurrency } : null);
  }, [onSalesPriceChange, salesPrice, quoteCurrency]);

  function save() {
    if (!cur || !valid) return;
    setSaveError(null);
    update.mutate(
      { id: etoId, data: { contingencyPercent: cur.c.trim(), marginPercent: cur.m.trim() } },
      {
        onSuccess: (saved) => {
          qc.setQueryData(getGetEtoPriceCalculatorQueryKey(etoId), saved);
          setDraft(null);
          qc.invalidateQueries({ queryKey: getGetEtoPriceCalculatorQueryKey(etoId) });
          qc.invalidateQueries({ queryKey: getListDetailChangesQueryKey(etoId) });
          qc.invalidateQueries({ queryKey: getGetEtoRequestQueryKey(etoId) });
          toast.success("Price calculator saved");
        },
        onError: (err: any) => {
          const msg = err?.data?.error ?? err?.response?.data?.error ?? "Could not save price calculator. Please try again.";
          setSaveError(msg);
          toast.error(msg);
        },
      },
    );
  }

  const field = (id: string, label: string, key: "c" | "m") => (
    <div className="space-y-1">
      <Label htmlFor={id} required>{label}</Label>
      <Input
        id={id}
        data-testid={`input-${id}`}
        type="number" min="0" max="100" step="any"
        disabled={archived || !canEdit || !cur || update.isPending}
        value={cur ? cur[key] : ""}
        onChange={(e) => cur && setDraft({ ...cur, [key]: e.target.value })}
      />
    </div>
  );

  return (
    <Card className="order-[2]" data-testid="card-price-calculator">
      <CardHeader>
        <CardTitle className="text-base font-semibold text-slate-800">Price Calculator</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-3" data-testid="price-calculator-assumptions">
          <RiskRow label="Engineering Risk" risk={engineeringRisk} testId="text-engineering-risk" />
          {engineeringRisk.score === "High" && (
            <RiskNotesRow label="Engineering Risk Notes" risk={engineeringRisk} testId="text-engineering-risk-notes" />
          )}
          <RiskRow label="Production Risk" risk={productionRisk} testId="text-production-risk" />
          {productionRisk.score === "High" && (
            <RiskNotesRow label="Production Risk Notes" risk={productionRisk} testId="text-production-risk-notes" />
          )}
          {loading ? (
            <p className="text-sm text-slate-400">Loading percentages…</p>
          ) : loadErr ? (
            <p className="text-sm text-red-600">
              Could not load percentages.{" "}
              <button className="underline" onClick={() => calc.refetch()}>Try again</button>
            </p>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3">
                {field("price-contingency", "Contingency %", "c")}
                {field("price-margin", "Margin %", "m")}
              </div>
              {unsaved && !changed && (
                <p className="text-xs text-slate-500">{archived
                  ? "No calculator percentages were saved for this archived ETO. Current admin defaults are not applied."
                  : "Showing admin defaults. Save to set values for this ETO."}</p>
              )}
              {changed && canEdit && (
                <p className="text-xs text-slate-500">Unsaved percentages. Save to keep these values for this ETO.</p>
              )}
              {cur && !valid && <p className="text-xs text-red-600">Enter percentages from 0 to 100.</p>}
              {saveError && <p className="text-sm text-red-600" role="alert">{saveError}</p>}
            </>
          )}
        </div>
        <div className="border-t-2 border-slate-200 pt-4 space-y-3" data-testid="price-calculator-financials">
          <Tabs value={selectedCurrency} onValueChange={(value) => setSelectedCurrency(value as QuoteCurrency)}>
            <TabsList aria-label="Price calculator currency" className="grid w-full grid-cols-2 bg-slate-100 text-slate-600">
              <TabsTrigger value="USD" className="data-[state=active]:bg-white data-[state=active]:text-slate-900">USD ($)</TabsTrigger>
              <TabsTrigger value="GBP" className="data-[state=active]:bg-white data-[state=active]:text-slate-900">GBP (£)</TabsTrigger>
            </TabsList>
            {(["USD", "GBP"] as const).map((currency) => {
              const view = currency === "GBP" ? gbp : usd;
              const price = ready ? view.price : null;
              return (
                <TabsContent key={currency} value={currency} className="space-y-2 pt-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">All amounts in {currency}</h3>
                  <CostRow label="Design Cost" original={design} cost={{ ...design, ...view.costs[0] }} testId="text-design-cost" />
                  <CostRow label="Procure Cost" original={procure} cost={{ ...procure, ...view.costs[1] }} testId="text-procure-cost" />
                  <CostRow label="Assembly Cost" original={assembly} cost={{ ...assembly, ...view.costs[2] }} testId="text-assembly-cost" />
                  <CalculatedRow label="Contingency Cost" value={price?.contingencyCost} currency={currency}
                    loading={loading || costsLoading} testId="text-contingency-cost" />
                  <CalculatedRow label="Margin" value={price?.marginCost} currency={currency}
                    loading={loading || costsLoading} testId="text-margin-cost" />
                  <CalculatedRow label="Proposed Sales Price" value={price?.salesPrice} currency={currency}
                    loading={loading || costsLoading} testId="text-sales-price" total />
                  {view.issue === "missing-rate" && (
                    <p role="status" className="text-xs text-amber-700">
                      {archived ? "No exchange rate was saved for this archived ETO." : "Set the exchange rate in Admin → Price Calculator to convert amounts in this tab."}
                    </p>
                  )}
                  {view.issue === "unsupported-currency" && (
                    <p role="status" className="text-xs text-amber-700">A review cost uses a currency other than USD or GBP. It cannot be converted using the USD/GBP exchange rate.</p>
                  )}
                  {!loading && !costsLoading && !loadErr && !price && !view.issue && (
                    <p className="text-xs text-slate-500">
                      {costsError ? "Could not load review costs." : !valid
                        ? "Enter valid percentages to calculate Sales Price."
                        : "All three review costs must be recorded as numeric amounts to calculate Sales Price."}
                    </p>
                  )}
                </TabsContent>
              );
            })}
          </Tabs>
          {validExchangeRate(rate) && <p className="text-xs text-slate-500">Exchange rate: $1 = £{rate}. Converted costs are rounded to whole amounts before calculating totals.</p>}
          <p className="text-xs text-slate-500">Generate ETO Proposal defaults to {quoteCurrency} based on this ETO’s entity. Switching tabs only changes this view.</p>
          {canEdit && !archived && !loading && !loadErr && (
            <div className="flex justify-end gap-2 pt-3">
              {changed && (
                <Button type="button" size="sm" variant="outline" disabled={update.isPending} onClick={() => { setDraft(null); setSaveError(null); }}>
                  Discard
                </Button>
              )}
              <Button
                type="button" size="sm" data-testid="button-save-price-calculator"
                disabled={!valid || update.isPending || !(changed || unsaved)}
                onClick={save}
                className="bg-[#00523D] hover:bg-[#003D2D] text-white"
              >
                {update.isPending ? "Saving…" : unsaved && !changed ? "Save to ETO" : "Save"}
              </Button>
            </div>
          )}
        </div>
        <CalculatedLeadTime times={leadTimes} />
      </CardContent>
    </Card>
  );
}
