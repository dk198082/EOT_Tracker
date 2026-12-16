---
name: Correlated SQL qualification
description: Drizzle can remove outer column qualifiers inside scalar subqueries in single-table SELECTs.
---

Keep outer references in correlated SQL explicitly qualified using a table
interpolation plus an identifier, rather than interpolating a Column directly.

**Why:** Drizzle's single-table SELECT builder strips qualifiers from Column
interpolations even inside nested SQL fragments. An intended outer request ID
can become bare `id`, bind to an inner activity's ID, and silently return the
wrong actor or null. The same fragment may appear correct in a joined query.

**How to apply:** Inspect the complete generated SELECT, not only the fragment.
Use `sql\`${table}.${sql.identifier(column.name)}\`` for an outer reference that
must remain qualified, and check both joined and single-table query forms.
