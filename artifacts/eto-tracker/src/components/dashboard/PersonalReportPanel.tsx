import { Link } from "wouter";
import { format, isBefore, isValid, parseISO, startOfDay } from "date-fns";
import { AlertTriangle, ArrowRight, RotateCw } from "lucide-react";
import {
  useListEtoRequests,
  getListEtoRequestsQueryKey,
  type ListEtoRequestsParams,
  type ListEtoRequestsPersonalView,
  type EtoRequest,
} from "@workspace/api-client-react";
import { etoLabel } from "@/lib/eto-label";
import { StagePill } from "@/components/StagePill";
import { Skeleton } from "@/components/ui/skeleton";

export function requestHref(eto: Pick<EtoRequest, "id" | "recordKey">) {
  return `/eto-requests/${eto.id}${eto.recordKey ? `?recordKey=${encodeURIComponent(eto.recordKey)}` : ""}`;
}

export function usePersonalReport(view: ListEtoRequestsPersonalView, limit: number, enabled: boolean, overdue?: boolean) {
  const params: ListEtoRequestsParams = {
    personalView: view,
    archive: "active",
    columnFilters: "{}",
    page: 1,
    limit,
    ...(overdue ? { overdue: true } : {}),
  };
  return useListEtoRequests(params, {
    query: {
      queryKey: getListEtoRequestsQueryKey(params),
      enabled,
      staleTime: 0,
      refetchInterval: 30_000,
      refetchOnWindowFocus: true,
      retry: 1,
    },
  });
}

interface PanelProps {
  view: ListEtoRequestsPersonalView;
  title: string;
  description: string;
  limit: number;
  enabled: boolean;
  emptyText: string;
  dense?: boolean;
}

export function PersonalReportPanel({ view, title, description, limit, enabled, emptyText, dense }: PanelProps) {
  const q = usePersonalReport(view, limit, enabled);
  const items = q.data?.items ?? [];
  const total = q.data?.total;
  const reportHref = `/eto-requests?view=${view}`;

  return (
    <section
      className="flex flex-col rounded-xl border border-slate-200 bg-white shadow-[0_1px_0_rgba(30,58,95,0.04)]"
      data-testid={`panel-report-${view}`}
    >
      <header className="flex items-start justify-between gap-3 border-b border-slate-100 px-4 py-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
            <span
              className="rounded-md bg-[#1E3A5F]/[0.07] px-1.5 py-0.5 font-mono text-xs font-semibold tabular-nums text-[#1E3A5F]"
              data-testid={`text-total-${view}`}
              aria-label={q.isError ? "Count unavailable" : total === undefined ? "Loading count" : `${total} requests`}
            >
              {q.isLoading ? "..." : q.isError ? "--" : total}
            </span>
          </div>
          <p className="mt-0.5 text-xs leading-5 text-slate-500">{description}</p>
        </div>
        <Link
          href={reportHref}
          className="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-[#1E3A5F] hover:bg-slate-100"
          data-testid={`link-report-${view}`}
        >
          Open report <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      </header>

      <div className="flex-1">
        {q.isLoading || (!enabled && !q.data) ? (
          <div className="space-y-2 p-4">
            {Array.from({ length: Math.min(limit, 4) }).map((_, i) => (
              <Skeleton key={i} className="h-9 w-full rounded" />
            ))}
          </div>
        ) : q.isError ? (
          <div className="flex flex-col items-start gap-2 p-4" role="alert">
            <p className="flex items-center gap-2 text-sm font-medium text-red-700">
              <AlertTriangle className="h-4 w-4" aria-hidden="true" /> Could not load this report.
            </p>
            <p className="text-xs text-slate-500">The count shown is unknown, not zero.</p>
            <button
              type="button"
              onClick={() => q.refetch()}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
              data-testid={`button-retry-${view}`}
            >
              <RotateCw className={`h-3.5 w-3.5 ${q.isFetching ? "animate-spin" : ""}`} aria-hidden="true" /> Retry
            </button>
          </div>
        ) : items.length === 0 ? (
          <div className="px-4 py-6">
            <p className="text-sm text-slate-600">{emptyText}</p>
            <p className="mt-1 text-xs text-slate-400">Archived requests are excluded. Use archive visibility in the full report to include them.</p>
          </div>
        ) : (
          <ul className="divide-y divide-slate-100">
            {items.map((eto) => (
              <ReportRow key={eto.recordKey ?? eto.id} eto={eto} dense={dense} />
            ))}
          </ul>
        )}
      </div>

      {q.data && total !== undefined && total > items.length && (
        <footer className="border-t border-slate-100 px-4 py-2 text-xs text-slate-500">
          Showing {items.length} of {total}.{" "}
          <Link href={reportHref} className="font-medium text-[#1E3A5F] hover:underline">See all</Link>
        </footer>
      )}
    </section>
  );
}

function ReportRow({ eto, dense }: { eto: EtoRequest; dense?: boolean }) {
  const parsedDue = eto.dueDate ? parseISO(eto.dueDate) : null;
  const due = parsedDue && isValid(parsedDue) ? parsedDue : null;
  const terminal = ["won", "declined", "lost", "abandoned", "closed"].includes(eto.stage);
  const late = !!due && !terminal && isBefore(due, startOfDay(new Date()));
  return (
    <li>
      <Link
        href={requestHref(eto)}
        className={`grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-4 ${dense ? "py-2" : "py-2.5 sm:grid-cols-[minmax(0,1fr)_auto] 2xl:grid-cols-[8.5rem_minmax(0,1fr)_auto_5.5rem]"} hover:bg-slate-50`}
        data-testid={`link-request-${eto.id}`}
      >
        <span className="flex min-w-0 flex-wrap items-center gap-1.5 font-mono text-xs font-semibold text-[#1E3A5F]">
          {etoLabel(eto)}
          {eto.entity && <span className="rounded bg-slate-100 px-1 text-[10px] font-medium text-slate-500">{eto.entity}</span>}
          {eto.overdue && <span className="h-1.5 w-1.5 rounded-full bg-red-500" title="Overdue (inactive)" aria-label="Overdue" />}
        </span>
        <span className={`col-span-2 min-w-0 truncate text-sm text-slate-700 ${dense ? "" : "2xl:col-span-1"}`}>
          {eto.customerName}
          {eto.machineType && <span className="text-slate-400"> · {eto.machineType}</span>}
        </span>
        <span className={`row-start-1 col-start-2 ${dense ? "" : "2xl:row-auto 2xl:col-auto"}`}><StagePill stage={eto.stage} /></span>
        <span className={`col-span-2 text-xs tabular-nums ${dense ? "" : "2xl:col-span-1 2xl:text-right"} ${late ? "font-semibold text-red-600" : "text-slate-500"}`}>
          {due ? `Due ${format(due, "MMM d")}` : format(new Date(eto.updatedAt), "MMM d")}
        </span>
      </Link>
    </li>
  );
}
