/** Read-only comparison of the SQL reports against independently collected audit history. */
import { db, pool } from "@workspace/db";
import { sql } from "drizzle-orm";
import { etoRequestsTable, usersTable, stageTransitionsTable, detailChangesTable } from "@workspace/db/schema";
import { personalRequestPredicate, type PersonalView } from "../lib/personal-requests";

async function verify() {
  try {
    const result = await db.transaction(async tx => {
      await tx.execute(sql`SET TRANSACTION READ ONLY`);
      const users = await tx.select({ id: usersTable.id }).from(usersTable);
      const requests = await tx.select({
        id: etoRequestsTable.id, stage: etoRequestsTable.stage,
        assignee: etoRequestsTable.assigneeId, submitted: etoRequestsTable.submittedById,
        engineer: etoRequestsTable.stickyEngineerUserId, production: etoRequestsTable.productionAssigneeId,
      }).from(etoRequestsTable);
      const transitions = await tx.select({
        requestId: stageTransitionsTable.etoRequestId, actor: stageTransitionsTable.actorId, stage: stageTransitionsTable.fromStage,
      }).from(stageTransitionsTable);
      const edits = await tx.select({
        requestId: detailChangesTable.etoRequestId, actor: detailChangesTable.changedById, section: detailChangesTable.section,
      }).from(detailChangesTable);
      let reportChecks = 0;
      const terminal = ["won", "declined", "lost", "closed", "abandoned"];
      for (const user of users) {
        for (const view of ["assigned", "submitted", "engineering", "production", "art"] as PersonalView[]) {
          const stages = view === "art" ? ["art-review", "art-final-review"] : [`${view}-review`];
          const sections = view === "art" ? ["art-final"] : [view];
          const activity = new Set([
            ...transitions.filter(event => event.actor === user.id && stages.includes(event.stage)).map(event => event.requestId),
            ...edits.filter(event => event.actor === user.id && sections.includes(event.section)).map(event => event.requestId),
          ]);
          const expected = requests.filter(request => view === "assigned"
            ? request.assignee === user.id && !terminal.includes(request.stage)
            : view === "submitted" ? request.submitted === user.id
              : activity.has(request.id) || (view === "engineering" && request.engineer === user.id)
                || (view === "production" && request.production === user.id)).map(request => request.id).sort((a,b) => a-b);
          const actual = (await tx.select({ id: etoRequestsTable.id }).from(etoRequestsTable)
            .where(personalRequestPredicate(view, user.id))).map(request => request.id).sort((a,b) => a-b);
          if (JSON.stringify(expected) !== JSON.stringify(actual)) throw new Error(`Personal ${view} report differed from recorded history`);
          reportChecks++;
        }
      }
      // A nonexistent identity must not inherit somebody else's records.
      for (const view of ["assigned", "submitted", "engineering", "production", "art"] as PersonalView[]) {
        const unknown = await tx.select({ id: etoRequestsTable.id }).from(etoRequestsTable)
          .where(personalRequestPredicate(view, -1));
        if (unknown.length) throw new Error("Unknown identity matched a personal report");
      }
      return { requests: requests.length, users: users.length, reportChecks, unknownIdentityChecks: 5, readOnly: true };
    });
    process.stdout.write(`${JSON.stringify(result)}\n`);
  } finally { await pool.end(); }
}
verify().catch(error => { process.stderr.write(`${error.message}\n`); process.exitCode = 1; });
