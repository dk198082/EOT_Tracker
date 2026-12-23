import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { inArray } from "drizzle-orm";

const listUsers = vi.hoisted(() => vi.fn());
vi.mock("../admin-console-access", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../admin-console-access")>()),
  listAdminConsoleAppUsers: listUsers,
}));

import { db, usersTable } from "@workspace/db";
import { syncAdminConsoleUsers } from "../adminConsoleUserSync";
import { upsertLocalUser } from "../localUser";

let emails: string[] = [];
function person(label: string) {
  const id = randomUUID();
  const email = `${label}-${id}@example.test`;
  emails.push(email);
  return { entraObjectId: id as string | null, name: `${label} ${id}`, email };
}
const rowsFor = (...list: string[]) =>
  db.select().from(usersTable).where(inArray(usersTable.email, list));

beforeEach(() => { emails = []; });
afterEach(async () => {
  if (emails.length) await db.delete(usersTable).where(inArray(usersTable.email, emails));
});

describe("syncAdminConsoleUsers", () => {
  it("adds an assigned person once, with no role", async () => {
    const jane = person("jane");
    listUsers.mockResolvedValue([{ ...jane, email: jane.email.toUpperCase() }]);
    const [first, second] = await Promise.all([syncAdminConsoleUsers(), syncAdminConsoleUsers()]);
    expect([...first.added, ...second.added]).toEqual([jane.name]);
    expect((await syncAdminConsoleUsers()).added).toEqual([]);
    const rows = await rowsFor(jane.email);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ authId: jane.entraObjectId, role: "none" });
  });

  it("keeps the role given in ETO when the person signs in with a different email", async () => {
    const jane = person("jane");
    const signInEmail = person("jane-upn").email;
    listUsers.mockResolvedValue([jane]);
    await syncAdminConsoleUsers();
    const [added] = await rowsFor(jane.email);
    await db.update(usersTable).set({ role: "engineering" }).where(inArray(usersTable.id, [added.id]));
    const signedIn = await upsertLocalUser({ id: jane.entraObjectId!, name: jane.name, email: signInEmail });
    expect(signedIn).toMatchObject({ id: added.id, role: "engineering" });
  });

  it("leaves existing and pre-created users unchanged", async () => {
    const linked = person("linked");
    const pending = person("pending");
    await db.insert(usersTable).values([
      { authId: linked.entraObjectId, name: "Existing", email: linked.email, role: "superuser" },
      { name: "Pre-created", email: pending.email, role: "art" },
    ]);
    const before = await rowsFor(linked.email, pending.email);
    listUsers.mockResolvedValue([linked, pending]);
    expect((await syncAdminConsoleUsers()).added).toEqual([]);
    const after = await rowsFor(linked.email, pending.email);
    expect(after).toHaveLength(2);
    expect(after).toEqual(expect.arrayContaining(before));
  });

  it("reports people without an Entra link instead of adding them", async () => {
    const manual = { ...person("manual"), entraObjectId: null };
    listUsers.mockResolvedValue([manual]);
    await expect(syncAdminConsoleUsers()).resolves.toEqual({ added: [], notLinked: [manual.name] });
    expect(await rowsFor(manual.email)).toEqual([]);
  });
});
