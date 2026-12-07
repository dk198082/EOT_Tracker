import { sql } from "drizzle-orm";
import { detailChangesTable, etoRequestsTable, stageTransitionsTable, usersTable } from "@workspace/db/schema";

/** Use recorded actors, never current assignees or a user's current department. */
function latestActivity(section: string | null, decision: string) {
  // A single-table Drizzle SELECT strips qualifiers from Column interpolations,
  // including ones nested in subqueries. Keep this outer reference qualified.
  const requestId = sql`${etoRequestsTable}.${sql.identifier(etoRequestsTable.id.name)}`;
  return sql`
      SELECT activity.actor_id, activity.occurred_at FROM (
        SELECT st.actor_id, st.created_at AS occurred_at, st.id, 0 AS priority
        FROM ${stageTransitionsTable} st
        WHERE st.eto_request_id = ${requestId} AND st.decision = ${decision}
        UNION ALL
        SELECT dc.changed_by_id AS actor_id, dc.changed_at AS occurred_at, dc.id, 1 AS priority
        FROM ${detailChangesTable} dc
        WHERE dc.eto_request_id = ${requestId} AND dc.section = ${section}
      ) activity
      ORDER BY activity.occurred_at DESC, activity.priority DESC, activity.id DESC LIMIT 1
  `;
}

function author(section: string | null, decision: string) {
  return sql<string | null>`(
    SELECT author_user.name FROM ${usersTable} author_user
    WHERE author_user.id = (SELECT latest.actor_id FROM (${latestActivity(section, decision)}) latest)
  )`;
}

function enteredAt(section: string | null, decision: string) {
  return sql<Date | null>`(SELECT latest.occurred_at FROM (${latestActivity(section, decision)}) latest)`
    .mapWith((value: string | Date) => value instanceof Date ? value : new Date(value));
}

export const outputAuthorIdFilters = {
  artReviewEnteredById: sql<number | null>`(SELECT latest.actor_id FROM (${latestActivity(null, "approve-engineering")}) latest)`,
  engineeringEnteredById: sql<number | null>`(SELECT latest.actor_id FROM (${latestActivity("engineering", "engineering-quote-ready")}) latest)`,
  productionEnteredById: sql<number | null>`(SELECT latest.actor_id FROM (${latestActivity("production", "production-approve")}) latest)`,
  artFinalEnteredById: sql<number | null>`(SELECT latest.actor_id FROM (${latestActivity("art-final", "art-final-quote")}) latest)`,
};

export const outputAuthorSelections = {
  artReviewEnteredByName: author(null, "approve-engineering"),
  engineeringEnteredByName: author("engineering", "engineering-quote-ready"),
  productionEnteredByName: author("production", "production-approve"),
  artFinalEnteredByName: author("art-final", "art-final-quote"),
};

export const outputEnteredAtSelections = {
  artReviewEnteredAt: enteredAt(null, "approve-engineering"),
  engineeringEnteredAt: enteredAt("engineering", "engineering-quote-ready"),
  productionEnteredAt: enteredAt("production", "production-approve"),
  artFinalEnteredAt: enteredAt("art-final", "art-final-quote"),
};
