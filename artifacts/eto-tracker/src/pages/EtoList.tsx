import { useEffect, useState } from "react";
import { Link, useLocation } from "wouter";
import { useGetMe, useListEtoRequests, useListUsers, getListEtoRequestsQueryKey, type ListEtoRequestsParams } from "@workspace/api-client-react";
import { EtoColumnHeader } from "@/components/EtoColumnHeader";
import { EtoGridCell } from "@/components/EtoGridCell";
import { EtoGridColumnPicker } from "@/components/EtoGridColumnPicker";
import { ETO_GRID_COLUMNS, defaultGridPreferences, type GridColumn, type GridColumnId, type GridPreferences } from "@/lib/eto-grid-columns";
import { useEtoGridPreferences } from "@/hooks/use-eto-grid-preferences";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { ClipboardList, Plus, Search, X } from "lucide-react";

const PAGE_SIZE = 50;
const STAGES = [
  ["", "All stages"], ["draft", "Draft"], ["art-review", "ART Review"],
  ["engineering-review", "Engineering Review"], ["production-review", "Production Review"],
  ["art-final-review", "ART Final Review"], ["quoted", "Proposed"], ["won", "Won"],
  ["declined", "Declined"], ["lost", "Lost"], ["abandoned", "Abandoned"],
];
const SYSTEM_TYPES = ["ST", "SL", "Impact", "MFI", "HDVT", "Other"] as const;
const AUTHORS = [
  ["submittedByName", "Sales", "submittedById"],
  ["artReviewEnteredByName", "ART Review", "artReviewEnteredById"],
  ["engineeringEnteredByName", "Engineering", "engineeringEnteredById"],
  ["productionEnteredByName", "Production", "productionEnteredById"],
  ["artFinalEnteredByName", "ART Final", "artFinalEnteredById"],
] as const;
const selectClass = "h-9 w-full rounded-md border border-slate-300 bg-white px-2 text-sm text-slate-900";
const PERSONAL_VIEWS = [
  ["assigned", "Currently assigned to me"],
  ["engineering", "My Engineering involvement"],
  ["production", "My Production involvement"],
  ["submitted", "Submitted by me"],
  ["art", "My ART review activity"],
] as const;
type PersonalView = NonNullable<ListEtoRequestsParams["personalView"]>;

function personalViewFromUrl(): PersonalView | "" {
  const value = new URLSearchParams(window.location.search).get("view");
  return PERSONAL_VIEWS.find(([key]) => key === value)?.[0] ?? "";
}

export default function EtoList() {
  const [location, navigate] = useLocation();
  const { data: me } = useGetMe();
  const { preferences, update: updatePreferences, saveError } = useEtoGridPreferences(me?.id);
  const { data: users = [], isLoading: usersLoading, isError: usersError, refetch: refetchUsers } = useListUsers();
  const sortedUsers = [...users].sort((a, b) => a.name.localeCompare(b.name));
  const userLabel = (user: typeof users[number]) =>
    users.some(other => other.id !== user.id && other.name === user.name)
      ? `${user.name} (${user.email})` : user.name;
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [personalView, setPersonalView] = useState<PersonalView | "">(personalViewFromUrl);
  useEffect(() => {
    const syncReport = () => { setPersonalView(personalViewFromUrl()); setPage(1); };
    syncReport();
    window.addEventListener("popstate", syncReport);
    return () => window.removeEventListener("popstate", syncReport);
  }, [location]);
  const [debouncedFilters, setDebouncedFilters] = useState("{}");
  const [stage, setStage] = useState("");
  const [assignee, setAssignee] = useState("");
  const [archive, setArchive] = useState<"active" | "archived" | "all">("active");
  const [overdue, setOverdue] = useState(() => new URLSearchParams(window.location.search).get("overdue") === "true");
  const [splitOnly, setSplitOnly] = useState(() => new URLSearchParams(window.location.search).get("splitOnly") === "true");
  const [splitFamilyId, setSplitFamilyId] = useState<number | null>(() => {
    const value = Number(new URLSearchParams(window.location.search).get("splitFamilyId"));
    return Number.isInteger(value) && value > 0 ? value : null;
  });
  const [page, setPage] = useState(1);
  const visibleColumns = preferences.order.filter(id => !preferences.hidden.includes(id))
    .map(id => ETO_GRID_COLUMNS.find(column => column.id === id)!);
  const widthOf = (column: GridColumn) => preferences.widths[column.id] ?? column.width;
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedFilters(JSON.stringify(Object.fromEntries(Object.entries(filters).filter(([, value]) => value.trim()))));
      setPage(1);
    }, 350);
    return () => clearTimeout(timer);
  }, [filters]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  const params: NonNullable<Parameters<typeof useListEtoRequests>[0]> = {
    page, limit: PAGE_SIZE, archive, columnFilters: debouncedFilters,
    ...(debouncedSearch ? { search: debouncedSearch } : {}),
    ...(preferences.sort ? { sortBy: preferences.sort.column, sortDirection: preferences.sort.direction } : {}),
    ...(personalView ? { personalView } : {}),
    ...(stage ? { stage } : {}),
    ...(assignee ? { assigneeId: Number(assignee) } : {}),
    ...(overdue ? { overdue: true } : {}),
    ...(splitOnly ? { splitOnly: true } : {}),
    ...(splitFamilyId ? { splitFamilyId } : {}),
  };
  const { data, isLoading, isError, refetch } = useListEtoRequests(params, {
    query: { queryKey: getListEtoRequestsQueryKey(params), staleTime: 0, refetchOnMount: "always", refetchOnWindowFocus: true, refetchInterval: 30_000 },
  });

  const filter = (key: string) => ({
    value: filters[key] ?? "",
    onChange: (value: string) => setFilters(current => ({ ...current, [key]: value })),
  });
  const clearFilters = () => {
    setFilters({}); setDebouncedFilters("{}"); setSearch(""); setDebouncedSearch(""); setStage(""); setAssignee("");
    setArchive("active"); setOverdue(false); setSplitOnly(false); setSplitFamilyId(null); setPage(1);
    setPersonalView("");
    const url = new URL(window.location.href);
    ["overdue", "splitOnly", "splitFamilyId", "view"].forEach(key => url.searchParams.delete(key));
    window.history.replaceState(null, "", `${url.pathname}${url.search}`);
  };
  const items = data?.items ?? [];
  const hasFilters = !!(search.trim() || Object.values(filters).some(Boolean) || personalView || stage || assignee || overdue || archive !== "active" || splitOnly || splitFamilyId);
  function changeLayout(next: GridPreferences) {
    const newlyHidden = next.hidden.filter(id => !preferences.hidden.includes(id));
    const keys = ETO_GRID_COLUMNS.filter(column => newlyHidden.includes(column.id) && !!filters[column.filter]).map(column => column.filter);
    if (keys.length) setFilters(current => Object.fromEntries(Object.entries(current).filter(([key]) => !keys.includes(key as typeof keys[number]))));
    if (newlyHidden.includes("stage")) {
      setStage(""); setOverdue(false); setPage(1);
      const url = new URL(window.location.href);
      url.searchParams.delete("overdue");
      window.history.replaceState(null, "", `${url.pathname}${url.search}`);
    }
    if (newlyHidden.includes("assigneeName")) { setAssignee(""); setPage(1); }
    updatePreferences(next);
  }
  function toggleColumn(id: GridColumnId) {
    const hidden = preferences.hidden.includes(id) ? preferences.hidden.filter(key => key !== id) : [...preferences.hidden, id];
    if (hidden.length < ETO_GRID_COLUMNS.length) changeLayout({ ...preferences, hidden });
  }
  function sortColumn(id: GridColumnId) {
    const current = preferences.sort;
    updatePreferences({ ...preferences, sort: current?.column !== id ? { column: id, direction: "asc" } :
      current.direction === "asc" ? { column: id, direction: "desc" } : undefined });
    setPage(1);
  }
  function columnHeader(column: GridColumn) {
    const props = {
      title: column.label, width: widthOf(column),
      sortDirection: preferences.sort?.column === column.id ? preferences.sort.direction : undefined,
      onSort: () => sortColumn(column.id),
      onResize: (width: number) => updatePreferences({ ...preferences, widths: { ...preferences.widths, [column.id]: width } }),
      onResetWidth: () => updatePreferences({ ...preferences, widths: { ...preferences.widths, [column.id]: column.width } }),
    };
    if (column.id === "machineType") return <EtoColumnHeader key={column.id} {...props} active={!!filters.machineType}>
      <select aria-label="Filter System Type value" className={selectClass} value={filters.machineType ?? ""}
        onChange={event => filter("machineType").onChange(event.target.value)}>
        <option value="">All system types</option>
        {SYSTEM_TYPES.map(value => <option key={value} value={value}>{value}</option>)}
      </select>
    </EtoColumnHeader>;
    if (column.id === "stage") return <EtoColumnHeader key={column.id} {...props} active={!!stage || overdue}>
      <select aria-label="Filter Stage value" className={selectClass} value={stage} onChange={event => { setStage(event.target.value); setPage(1); }}>
        {STAGES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select>
      <label className="flex items-center gap-2"><input type="checkbox" checked={overdue} onChange={event => { setOverdue(event.target.checked); setPage(1); }} />Overdue only</label>
    </EtoColumnHeader>;
    if (column.id === "assigneeName") return <EtoColumnHeader key={column.id} {...props} active={!!assignee}>
      <select aria-label="Filter Assignee value" className={selectClass} disabled={usersLoading || usersError} value={assignee} onChange={event => { setAssignee(event.target.value); setPage(1); }}>
        <option value="">{usersLoading ? "Loading assignees…" : usersError ? "Assignees unavailable" : "All assignees"}</option>
        <option value="-1">Unassigned</option>
        {sortedUsers.map(user => <option key={user.id} value={user.id}>{userLabel(user)}</option>)}
      </select>
      {usersError && <Button variant="outline" size="sm" onClick={() => refetchUsers()}>Retry assignees</Button>}
    </EtoColumnHeader>;
    const author = AUTHORS.find(([key]) => key === column.id);
    if (author) return <EtoColumnHeader key={column.id} {...props} active={!!filters[author[2]]}>
      <select aria-label={`Filter ${column.label} value`} className={selectClass} disabled={usersLoading || usersError}
        value={filters[author[2]] ?? ""} onChange={event => filter(author[2]).onChange(event.target.value)}>
        <option value="">{usersLoading ? "Loading users…" : usersError ? "Users unavailable" : "All users"}</option>
        {sortedUsers.map(user => <option key={user.id} value={String(user.id)}>{userLabel(user)}</option>)}
      </select>
      {usersError && <Button variant="outline" size="sm" onClick={() => refetchUsers()}>Retry users</Button>}
      <p className="text-xs text-slate-500">{column.id === "submittedByName" ? "Request submitted by" : column.id === "artReviewEnteredByName" ? "Employee who completed ART Review" : "Employee who last saved the output"}</p>
    </EtoColumnHeader>;
    return <EtoColumnHeader key={column.id} {...props} {...filter(column.filter)} type={"date" in column ? "date" : "text"}>
      {"date" in column && <p className="text-xs text-slate-500">{column.id === "dueDate" ? "Filter by due date." : "Filter by recorded date (UTC)."}</p>}
    </EtoColumnHeader>;
  }
  return (
    <div className="space-y-6 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">ETO Requests</h1>
          <p className="mt-1 text-sm text-slate-500">{data ? `${data.total} requests` : ""} · Click column names to sort; use filter icons to filter</p>
        </div>
        {(me?.role === "sales" || me?.role === "superuser") && (
          <Button onClick={() => navigate("/eto-requests/new")} className="bg-[#00523D] text-white hover:bg-[#003D2D]">
            <Plus className="mr-2 h-4 w-4" />New Request
          </Button>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-1 flex-wrap items-center gap-3">
          <div className="relative w-full sm:w-80">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input
              type="text"
              aria-label="Search all ETO request information"
              placeholder="Search all ETO request info…"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              className="h-9 bg-white pl-8 pr-8 text-sm"
            />
            {search && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => { setSearch(""); setDebouncedSearch(""); setPage(1); }}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-slate-600"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <EtoGridColumnPicker preferences={preferences} onChange={changeLayout} onToggle={toggleColumn}
            onReset={() => { changeLayout(defaultGridPreferences()); setPage(1); }} />
          <label className="flex items-center gap-2 text-sm text-slate-600">Archive visibility
            <select aria-label="Archive visibility" className={`${selectClass} w-auto`} value={archive} onChange={event => { setArchive(event.target.value as typeof archive); setPage(1); }}>
              <option value="active">Active ETOs</option><option value="archived">Archived workspace ETOs</option><option value="all">Active and archived ETOs</option>
            </select>
          </label>
          {hasFilters && <Button variant="outline" size="sm" onClick={clearFilters}>Clear all filters</Button>}
        </div>
        {preferences.sort && <Button variant="ghost" size="sm" onClick={() => { updatePreferences({ ...preferences, sort: undefined }); setPage(1); }}>
          Sorted by {ETO_GRID_COLUMNS.find(column => column.id === preferences.sort?.column)?.label} ({preferences.sort.direction}) <X className="ml-2 h-3.5 w-3.5" />
        </Button>}
      </div>
      {saveError && <p role="status" className="text-sm text-amber-700">This browser blocked saving your grid layout. Changes work now but may not remain after you leave.</p>}
      {personalView && <div className="flex flex-wrap items-center justify-between gap-3 rounded border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900">
        <div>
          <p className="font-semibold">{PERSONAL_VIEWS.find(([key]) => key === personalView)?.[1]}</p>
          <p className="mt-1 text-xs">Personal report for {me?.name ?? "the signed-in user"}. {personalView === "engineering" || personalView === "production"
            ? "Includes recorded departmental assignments and review/output activity across all stages, including previous contributors."
            : personalView === "assigned" ? "Current assignments only; terminal requests are excluded." : "Based on recorded submission or ART review activity."} Column filters apply within this report.</p>
        </div>
        <Button size="sm" variant="outline" onClick={clearFilters}>Show all requests</Button>
      </div>}
      {(splitFamilyId || splitOnly) && <div className="flex items-center justify-between gap-3 rounded border border-blue-200 bg-blue-50 p-3 text-sm text-blue-800">
        {splitFamilyId ? personalView ? "Showing matching Split Requests within your personal report." : "Showing all linked Split Requests. Clear this view to filter individual requests." : "Showing Split Requests."}
        <Button size="sm" variant="ghost" onClick={clearFilters}><X className="mr-1 h-4 w-4" />Clear view</Button>
      </div>}
      <Card>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="table-fixed text-sm" style={{ minWidth: "100%", width: visibleColumns.reduce((total, column) => total + widthOf(column), 0) }}>
              <colgroup>{visibleColumns.map(column => <col key={column.id} style={{ width: widthOf(column) }} />)}</colgroup>
              <thead><tr className="border-b border-slate-200 bg-[#F6F6F5]">
                {visibleColumns.map(columnHeader)}
              </tr></thead>
              <tbody>
                {isLoading ? <tr><td colSpan={visibleColumns.length} className="p-4"><Skeleton className="h-24 w-full" /></td></tr>
                  : isError ? <tr><td colSpan={visibleColumns.length} className="p-8 text-center text-red-700">Requests could not be loaded. <Button variant="outline" size="sm" onClick={() => refetch()}>Retry</Button></td></tr>
                  : items.length === 0 ? <tr><td colSpan={visibleColumns.length} className="p-12 text-center text-slate-500">
                    <ClipboardList className="mx-auto mb-3 h-8 w-8" />No ETO requests found.
                    {hasFilters && <div className="mt-3"><Button variant="outline" onClick={clearFilters}>Clear all filters</Button></div>}
                  </td></tr>
                  : items.map(eto => <tr key={eto.id} className="cursor-pointer border-b border-slate-100 hover:bg-[#F5F6F4]/70"
                    onClick={() => navigate(`/eto-requests/${eto.id}${eto.recordKey ? `?recordKey=${encodeURIComponent(eto.recordKey)}` : ""}`)}>
                    {visibleColumns.map((column, index) => <td key={column.id} className="overflow-hidden px-4 py-3 text-slate-600">
                      {index === 0 ? <Link className="block rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00523D]"
                        onClick={event => event.stopPropagation()} href={`/eto-requests/${eto.id}${eto.recordKey ? `?recordKey=${encodeURIComponent(eto.recordKey)}` : ""}`}>
                        <EtoGridCell eto={eto} column={column.id} />
                      </Link> : <EtoGridCell eto={eto} column={column.id} />}
                    </td>)}
                  </tr>)}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
      {data && data.totalGroups > PAGE_SIZE && <div className="flex items-center justify-between text-sm text-slate-600">
        <span>Page {page} of {Math.ceil(data.totalGroups / PAGE_SIZE)} · {data.total} requests</span>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage(value => Math.max(1, value - 1))}>Previous</Button>
          <Button variant="outline" size="sm" disabled={page * PAGE_SIZE >= data.totalGroups} onClick={() => setPage(value => value + 1)}>Next</Button>
        </div>
      </div>}
    </div>
  );
}
