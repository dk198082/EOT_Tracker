import { Link } from "wouter";
import { useGetMe } from "@workspace/api-client-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { ClipboardList, AlertTriangle } from "lucide-react";
import { PersonalReportPanel, usePersonalReport } from "@/components/dashboard/PersonalReportPanel";

const roleLabel: Record<string, string> = {
  admin: "Admin",
  superuser: "SuperUser",
  sales: "Sales",
  art: "ART",
  engineering: "Engineering",
  production: "Production",
  "eng-prod": "Eng/Prod",
};

export default function Dashboard() {
  const { data: me } = useGetMe();
  const enabled = !!me && me.role !== "none";
  const overdue = usePersonalReport("assigned", 1, enabled, true);
  const overdueCount = overdue.data?.total;

  return (
    <div className="mx-auto max-w-[1400px] space-y-5 p-4 sm:p-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">User Dashboard</h1>
          <p className="mt-1 text-sm text-slate-500">
            Welcome back{me?.name ? `, ${me.name}` : ""}. Your own ETO work, across every stage.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {me?.role && (
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="cursor-help border-b border-dashed border-slate-300 text-sm font-medium text-slate-500" data-testid="text-role">
                  Role: {roleLabel[me.role] ?? me.role}
                </span>
              </TooltipTrigger>
              <TooltipContent>
                Your role controls available actions. Reports below follow your recorded work, not your current role.
              </TooltipContent>
            </Tooltip>
          )}
          <Link
            href="/eto-requests"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
            data-testid="link-all-requests"
          >
            <ClipboardList className="h-4 w-4" aria-hidden="true" /> All ETO requests
          </Link>
        </div>
      </div>

      {overdue.isSuccess && (overdueCount ?? 0) > 0 && (
        <Link
          href="/eto-requests?view=assigned&overdue=true"
          className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-800 hover:bg-red-100"
          data-testid="link-overdue-assigned"
        >
          <AlertTriangle className="h-4 w-4" aria-hidden="true" />
          <span><strong>{overdueCount}</strong> of your assigned requests {overdueCount === 1 ? "is" : "are"} overdue for activity.</span>
        </Link>
      )}

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <PersonalReportPanel
          view="assigned"
          title="Assigned to me"
          description="Open requests currently waiting on you (excludes won, declined, lost and abandoned)."
          limit={8}
          enabled={enabled}
          emptyText="Nothing is assigned to you right now."
        />
        <PersonalReportPanel
          view="submitted"
          title="Submitted by me"
          description="Requests you created, including drafts."
          limit={5}
          enabled={enabled}
          dense
          emptyText="You have no submitted requests to show."
        />
      </div>

      <div>
        <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500">Work I have handled</h2>
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          <PersonalReportPanel
            view="engineering"
            title="Engineering involvement"
            description="Recorded Engineering assignment or any Engineering review/output activity, including after reassignment."
            limit={5}
            enabled={enabled}
            dense
            emptyText="No requests with your Engineering involvement."
          />
          <PersonalReportPanel
            view="production"
            title="Production involvement"
            description="Recorded Production assignment or any Production review/output activity, including after reassignment."
            limit={5}
            enabled={enabled}
            dense
            emptyText="No requests with your Production involvement."
          />
          <PersonalReportPanel
            view="art"
            title="ART review work"
            description="Requests where you recorded ART Review or ART Final Review work."
            limit={5}
            enabled={enabled}
            dense
            emptyText="No requests with your recorded ART work."
          />
        </div>
      </div>
    </div>
  );
}
