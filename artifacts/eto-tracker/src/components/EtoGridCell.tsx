import type { EtoRequest } from "@workspace/api-client-react";
import { format, isValid, parseISO } from "date-fns";
import { etoLabel } from "@/lib/eto-label";
import type { GridColumnId } from "@/lib/eto-grid-columns";
import { StagePill, stageLabels } from "@/components/StagePill";
import { Badge } from "@/components/ui/badge";

export function gridCellText(eto: EtoRequest, column: GridColumnId): string {
  if (column === "etoNumber") return etoLabel(eto);
  if (column === "quoteNumber") return `${eto.quoteNumber ?? ""}${eto.quoteRevision ? ` Rev ${eto.quoteRevision}` : ""}`.trim() || "N/A";
  if (column === "stage") return stageLabels[eto.stage] ?? eto.stage;
  if (column === "assigneeName") return eto.assigneeName || "Unassigned";
  const value = eto[column];
  if (value === null || value === undefined || String(value).trim() === "") return "N/A";
  if (column.endsWith("At") || column === "dueDate") {
    const date = parseISO(String(value));
    return isValid(date) ? format(date, column === "dueDate" || column === "createdAt" ? "MMM d, yyyy" : "MMM d, yyyy HH:mm") : "N/A";
  }
  return String(value);
}

export function EtoGridCell({ eto, column }: { eto: EtoRequest; column: GridColumnId }) {
  const text = gridCellText(eto, column);
  return <div className="overflow-hidden text-ellipsis whitespace-nowrap" title={text}>
    {column === "stage" ? <StagePill stage={eto.stage} /> : column === "etoNumber"
      ? <div className="flex items-center gap-2 font-medium text-[#1E3A5F]">
          <span className="shrink-0">{text}</span>
          {eto.source && <Badge variant="outline">{eto.archived ? "Archived" : "Active"} · {eto.source}</Badge>}
          {eto.overdue && <Badge className="border-red-200 bg-red-100 text-red-700">Overdue</Badge>}
        </div>
      : text}
  </div>;
}
