/** Exercise all supported grid sorts and pagination without modifying shared data. */
import { db, pool } from "@workspace/db";
import { sql } from "drizzle-orm";
import { etoRequestsTable, stageTransitionsTable } from "@workspace/db/schema";
import { etoRequestOrder, requestSortSchema } from "../lib/eto-request-sort";
import { columnFilterPredicate } from "../lib/eto-column-filters";

async function verify() {
  try {
    const result = await db.transaction(async tx => {
      await tx.execute(sql`SET TRANSACTION READ ONLY`);
      const stage = sql<string>`CASE
        WHEN ${etoRequestsTable.stage} = 'closed' THEN 'lost'
        WHEN ${etoRequestsTable.stage} = 'declined' AND EXISTS (
          SELECT 1 FROM ${stageTransitionsTable} legacy_loss
          WHERE legacy_loss.eto_request_id = ${etoRequestsTable}.${sql.identifier(etoRequestsTable.id.name)}
            AND legacy_loss.decision = 'mark-lost'
        ) THEN 'lost' ELSE ${etoRequestsTable.stage} END`;
      let sortChecks = 0, pageChecks = 0;
      let requestCount = 0;
      for (const sortBy of requestSortSchema.shape.sortBy.unwrap().options) {
        for (const sortDirection of ["asc", "desc"] as const) {
          const order = etoRequestOrder({ sortBy, sortDirection }, stage)!;
          const all = await tx.select({ id: etoRequestsTable.id }).from(etoRequestsTable).orderBy(...order);
          requestCount = all.length;
          sortChecks++;
          for (const offset of [0, 5]) {
            const page = await tx.select({ id: etoRequestsTable.id }).from(etoRequestsTable).orderBy(...order).limit(5).offset(offset);
            if (JSON.stringify(page) !== JSON.stringify(all.slice(offset, offset + 5))) {
              throw new Error(`Unstable pagination for ${sortBy}`);
            }
            pageChecks++;
          }
        }
      }
      const extraFilters = [
        { entity: "TOUK" }, { requestType: "Load Frame" }, { distributor: "No" },
        { updatedOn: "2026-12-01" }, { dueOn: "2026-12-01" },
        { artReviewEnteredOn: "2026-12-01" }, { engineeringEnteredOn: "2026-12-01" },
        { productionEnteredOn: "2026-12-01" }, { artFinalEnteredOn: "2026-12-01" },
      ];
      for (const filters of extraFilters) {
        await tx.select({ id: etoRequestsTable.id }).from(etoRequestsTable).where(columnFilterPredicate(filters)).limit(1);
      }
      return { requests: requestCount, sortChecks, pageChecks, extraFilterChecks: extraFilters.length, readOnly: true };
    });
    process.stdout.write(`${JSON.stringify(result)}\n`);
  } finally { await pool.end(); }
}
verify().catch(error => { process.stderr.write(`${error.message}\n`); process.exitCode = 1; });
