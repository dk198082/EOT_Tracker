import { and, eq, or, sql } from "drizzle-orm";
import { z } from "zod";
import { etoRequestsTable, stageTransitionsTable, detailChangesTable } from "@workspace/db/schema";

export const personalViewSchema = z.enum(["assigned", "engineering", "production", "submitted", "art"]);
export type PersonalView = z.infer<typeof personalViewSchema>;

/** Identity comes from requireAuth, never from a user ID supplied by the browser. */
export function personalRequestPredicate(view: PersonalView, userId: number) {
  // Explicit qualification is required for Drizzle single-table SELECTs with correlated subqueries.
  const requestId = sql`${etoRequestsTable}.${sql.identifier(etoRequestsTable.id.name)}`;
  if (view === "submitted") return eq(etoRequestsTable.submittedById, userId);
  if (view === "assigned") return and(
    eq(etoRequestsTable.assigneeId, userId),
    sql`${etoRequestsTable.stage} NOT IN ('won', 'declined', 'lost', 'closed', 'abandoned')`,
  );
  const stages = view === "art" ? ["art-review", "art-final-review"] : [`${view}-review`];
  const sections = view === "art" ? ["art-final"] : [view];
  const activity = sql`(
    EXISTS (
      SELECT 1 FROM ${stageTransitionsTable} personal_transition
      WHERE personal_transition.eto_request_id = ${requestId}
        AND personal_transition.actor_id = ${userId}
        AND personal_transition.from_stage IN (${sql.join(stages.map(stage => sql`${stage}`), sql`, `)})
    )
    OR EXISTS (
      SELECT 1 FROM ${detailChangesTable} personal_change
      WHERE personal_change.eto_request_id = ${requestId}
        AND personal_change.changed_by_id = ${userId}
        AND personal_change.section IN (${sql.join(sections.map(section => sql`${section}`), sql`, `)})
    )
  )`;
  // Never infer historical involvement from a user's current role or a text-name match.
  return view === "engineering"
    ? or(eq(etoRequestsTable.stickyEngineerUserId, userId), activity)
    : view === "production"
      ? or(eq(etoRequestsTable.productionAssigneeId, userId), activity)
      : activity;
}
