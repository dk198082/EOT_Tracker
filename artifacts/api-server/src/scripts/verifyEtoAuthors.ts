/** Read-only validation against the configured app database. Does not modify requests or send notifications. */
import { db, pool } from "@workspace/db";
import { etoRequestsTable, stageTransitionsTable, detailChangesTable, usersTable } from "@workspace/db/schema";
import { desc, eq, sql } from "drizzle-orm";
import { outputAuthorSelections, outputEnteredAtSelections } from "../lib/output-authors";
import { columnFilterPredicate } from "../lib/eto-column-filters";

async function main() {
  const result = await db.transaction(async tx => {
    await tx.execute(sql`SET TRANSACTION READ ONLY`);
    const users = await tx.select({ id: usersTable.id, name: usersTable.name }).from(usersTable);
    const names = new Map(users.map(user => [user.id, user.name]));
    const sample = await tx.select({
      id: etoRequestsTable.id, customerName: etoRequestsTable.customerName,
      ...outputAuthorSelections,
      ...outputEnteredAtSelections,
    }).from(etoRequestsTable).orderBy(desc(etoRequestsTable.id)).limit(30);
    let attributionChecks = 0;
    let filterChecks = 0;
    for (const row of sample) {
      const transitions = await tx.select().from(stageTransitionsTable).where(eq(stageTransitionsTable.etoRequestId, row.id));
      const changes = await tx.select().from(detailChangesTable).where(eq(detailChangesTable.etoRequestId, row.id));
      const configurations = [
        ["artReviewEnteredByName", "artReviewEnteredAt", "artReviewEnteredById", null, "approve-engineering"],
        ["engineeringEnteredByName", "engineeringEnteredAt", "engineeringEnteredById", "engineering", "engineering-quote-ready"],
        ["productionEnteredByName", "productionEnteredAt", "productionEnteredById", "production", "production-approve"],
        ["artFinalEnteredByName", "artFinalEnteredAt", "artFinalEnteredById", "art-final", "art-final-quote"],
      ] as const;
      for (const [key, timeKey, idKey, section, decision] of configurations) {
        const activity = [
          ...transitions.filter(t => t.decision === decision).map(t => ({ at: t.createdAt, id: t.id, priority: 0, actorId: t.actorId })),
          ...changes.filter(c => section !== null && c.section === section).map(c => ({ at: c.changedAt, id: c.id, priority: 1, actorId: c.changedById })),
        ].sort((a, b) => b.at.getTime() - a.at.getTime() || b.priority - a.priority || b.id - a.id);
        if ((activity[0] ? names.get(activity[0].actorId) ?? null : null) !== row[key]) throw new Error(`Attribution mismatch in ${key}`);
        if ((activity[0]?.at.getTime() ?? null) !== (row[timeKey]?.getTime() ?? null)) throw new Error(`Timestamp mismatch in ${timeKey}`);
        attributionChecks++;
        if (activity[0]) {
          const matches = await tx.select({ id: etoRequestsTable.id }).from(etoRequestsTable)
            .where(sql`${etoRequestsTable.id} = ${row.id} AND ${columnFilterPredicate({ [idKey]: activity[0].actorId })}`);
          if (matches.length !== 1) throw new Error(`Employee dropdown filter mismatch in ${idKey}`);
          filterChecks++;
        }
        const name = row[key];
        if (name) {
          const matches = await tx.select({ id: etoRequestsTable.id }).from(etoRequestsTable)
            .where(sql`${etoRequestsTable.id} = ${row.id} AND ${columnFilterPredicate({ [key]: name })}`);
          if (matches.length !== 1) throw new Error(`Author filter mismatch in ${key}`);
          filterChecks++;
        }
      }
      if (row.customerName) {
        const matches = await tx.select({ id: etoRequestsTable.id }).from(etoRequestsTable)
          .where(sql`${etoRequestsTable.id} = ${row.id} AND ${columnFilterPredicate({ customerName: row.customerName })}`);
        if (matches.length !== 1) throw new Error("Customer filter mismatch");
        filterChecks++;
      }
    }
    return { sampledRequests: sample.length, attributionChecks, timestampChecks: attributionChecks, filterChecks, readOnly: true };
  });
  console.log(JSON.stringify(result));
}
main().catch(error => { console.error(error instanceof Error ? error.message : "Validation failed"); process.exitCode = 1; }).finally(() => pool.end());
