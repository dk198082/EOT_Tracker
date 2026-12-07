import { useState } from "react";
import { type EtoRequest, useListUsers, useUpdateEtoRequest } from "@workspace/api-client-react";
import { Loader2, Pencil } from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { HelpLabel as Label } from "@/components/FieldHelp";
import { DetailField } from "@/components/DetailField";
import { OutputAttribution } from "@/components/OutputAttribution";
import { formatStepDueDate, type ReviewStepSchedule } from "@/lib/review-step-dates";
import { detailValue } from "@/lib/detail-value";
import { workflowErrorMessage } from "@/lib/workflow-error";

export function ArtReviewOutput({ eto, reviewStepDates, canEdit, onSaved }: {
  eto: EtoRequest;
  reviewStepDates: ReviewStepSchedule;
  canEdit: boolean;
  onSaved: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [assignee, setAssignee] = useState("");
  const { data: users = [], isLoading: usersLoading, isError: usersError } = useListUsers();
  const engineers = users.filter(user => ["engineering", "eng-prod"].includes(user.role));
  const productionAssignee = users.find(user => user.id === eto.productionAssigneeId)?.name;
  const { mutate: update, isPending } = useUpdateEtoRequest();
  const canEditEngineer = canEdit && eto.stage === "engineering-review";
  function save() {
    if (!canEditEngineer) return;
    update({ id: eto.id, data: { assigneeId: assignee ? Number(assignee) : null } }, {
      onSuccess: () => { setEditing(false); toast.success("Engineer assignment updated"); onSaved(); },
      onError: error => toast.error(workflowErrorMessage(error)),
    });
  }
  const pendingDate = "Not set — calculated when ART accepts";
  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-3">
          <div>
            <CardTitle className="text-base font-semibold text-blue-800">ART Output</CardTitle>
            <OutputAttribution name={eto.artReviewEnteredByName} enteredAt={eto.artReviewEnteredAt} />
          </div>
          {canEditEngineer && !editing && <Button variant="ghost" size="sm" className="h-7 px-2 text-slate-500"
            onClick={() => { setAssignee(eto.assigneeId == null ? "" : String(eto.assigneeId)); setEditing(true); }}>
            <Pencil className="mr-1 h-3.5 w-3.5" />Edit Engineer
          </Button>}
          {editing && canEditEngineer && <div className="flex gap-2">
            <Button variant="outline" size="sm" disabled={isPending} onClick={() => setEditing(false)}>Cancel</Button>
            <Button size="sm" className="bg-[#1E3A5F] text-white hover:bg-[#162d4a]" disabled={isPending || usersLoading || usersError} onClick={save}>
              {isPending && <Loader2 className="mr-1 h-3 w-3 animate-spin" />}Save
            </Button>
          </div>}
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {editing && canEditEngineer && <div className="space-y-1">
          <Label>Assigned Engineer</Label>
          <Select value={assignee || "__unassigned__"} onValueChange={value => setAssignee(value === "__unassigned__" ? "" : value)}>
            <SelectTrigger><SelectValue placeholder="Select an Engineer…" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="__unassigned__">Unassigned</SelectItem>
              {engineers.map(user => <SelectItem key={user.id} value={String(user.id)}>{user.name}</SelectItem>)}
            </SelectContent>
          </Select>
          {usersError && <p role="alert" className="text-xs text-red-700">Users could not be loaded. Please reload before changing the assignment.</p>}
        </div>}
        <div className="grid grid-cols-1 gap-4 text-sm sm:grid-cols-2">
          <DetailField label="Entity" value={eto.entity} />
          <DetailField label="ART Review Completed By" value={eto.artReviewEnteredByName ?? "Not recorded"} />
          <DetailField label="ART Review Accepted On" value={detailValue(eto.artReviewAcceptedDate, formatStepDueDate)} />
          <DetailField label="Current Assignee" value={eto.assigneeName} />
          <DetailField label="Engineering Review Included" value={reviewStepDates.includeEngineering ? "Yes" : "No"} />
          <DetailField label="Production Review Included" value={reviewStepDates.includeProduction ? "Yes" : "No"} />
          <DetailField label="Engineering Assignee" value={eto.stickyEngineerName} />
          <DetailField label="Production Assignee" value={eto.productionAssigneeId == null ? null : productionAssignee ?? (usersLoading ? "Loading…" : usersError ? "Unable to load employee" : "Not recorded")} />
          <DetailField label="Engineering Review Duration (weeks)" value={detailValue(eto.engineeringReviewDurationWeeks)} />
          <DetailField label="Production Review Duration (weeks)" value={detailValue(eto.productionReviewDurationWeeks)} />
          <DetailField label="ART Final Review Duration (weeks)" value={detailValue(eto.artFinalReviewDurationWeeks)} />
          <DetailField label="Due Date" value={eto.dueDate ? formatStepDueDate(eto.dueDate) : pendingDate} />
          <DetailField label="Engineering Review Due Date" value={!reviewStepDates.includeEngineering ? "Not included in the accepted schedule" : reviewStepDates.engineering ? formatStepDueDate(reviewStepDates.engineering) : pendingDate} />
          <DetailField label="Production Review Due Date" value={!reviewStepDates.includeProduction ? "Not included in the accepted schedule" : reviewStepDates.production ? formatStepDueDate(reviewStepDates.production) : pendingDate} />
          <DetailField label="ART Final Review Due Date" value={reviewStepDates.artFinal ? formatStepDueDate(reviewStepDates.artFinal) : pendingDate} fullWidth />
          <DetailField label="Decline Reason" value={eto.stage === "lost" || eto.stage === "closed" ? null : eto.declineReason} fullWidth />
        </div>
      </CardContent>
    </Card>
  );
}
