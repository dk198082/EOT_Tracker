import { db, usersTable } from "@workspace/db";
import { and, eq, isNull, or, sql } from "drizzle-orm";
import { listAdminConsoleAppUsers } from "./admin-console-access";
import { UNASSIGNED_ROLE } from "./roles";

export interface AdminConsoleUserSyncResult {
  /** Names added to ETO by this run. */
  added: string[];
  /** Assigned in the Admin Console, but without an Entra link, so they cannot sign in. */
  notLinked: string[];
}

/**
 * Add everyone assigned to ETO in the Admin Console who is not in ETO yet, so an
 * ETO admin can give them a role before their first sign-in.
 *
 * Only ever inserts, always with no ETO role. Existing rows, their roles and
 * people no longer assigned are left alone; sign-in stays the access gate.
 *
 * The Entra object ID is stored straight away because it is what sign-in matches
 * on first. Matching on email alone could miss when the Admin Console's address
 * differs from the one in the sign-in token, losing the role assigned here.
 */
export async function syncAdminConsoleUsers(): Promise<AdminConsoleUserSyncResult> {
  const assigned = await listAdminConsoleAppUsers();
  const existing = await db
    .select({ authId: usersTable.authId, email: usersTable.email })
    .from(usersTable);
  const knownAuthIds = new Set(existing.map((user) => user.authId));
  const pendingEmails = new Set(
    existing.filter((user) => user.authId === null).map((user) => user.email.trim().toLowerCase()),
  );

  const added: string[] = [];
  const notLinked: string[] = [];
  for (const person of assigned) {
    const authId = person.entraObjectId?.trim();
    const email = person.email.trim().toLowerCase();
    const name = person.name.trim() || email;
    if (!authId) {
      notLinked.push(name);
      continue;
    }
    if (knownAuthIds.has(authId) || pendingEmails.has(email)) continue;

    const inserted = await db.transaction(async (tx) => {
      // Same lock as upsertLocalUser, so this cannot race the person's first sign-in.
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`local-user-email:${email}`}, 0))`);
      const [current] = await tx
        .select({ id: usersTable.id })
        .from(usersTable)
        .where(or(
          eq(usersTable.authId, authId),
          and(isNull(usersTable.authId), sql`lower(${usersTable.email}) = ${email}`),
        ))
        .limit(1);
      if (current) return false;
      const rows = await tx
        .insert(usersTable)
        .values({ authId, name, email, role: UNASSIGNED_ROLE })
        .onConflictDoNothing({ target: usersTable.authId })
        .returning({ id: usersTable.id });
      return rows.length > 0;
    });
    if (inserted) added.push(name);
  }
  return { added, notLinked };
}
