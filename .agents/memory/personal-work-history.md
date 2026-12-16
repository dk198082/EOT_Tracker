---
name: Personal work history
description: Identity evidence and limitations for personalized Engineering and Production involvement reports.
---

Personal involvement reports must retain earlier contributors, even after another employee edits the output or the employee changes department. Do not describe these reports as completed-review counts: recorded departmental assignments and work activity are distinct from completion.

**Why:** The personalized landing page is intended to help employees find both their current work and requests they handled previously. Latest-author fields intentionally answer a different question. Older reassignment audit entries contain display names rather than stable target-user IDs; name matching would invent identity associations when names change or collide.

**How to apply:** Use authenticated user IDs and recorded departmental review/output activity, alongside stored departmental assignment IDs. Do not infer historical involvement from a user's current role or resolve name-only legacy audit entries to a user automatically. If a complete former-assignment timeline is later required, capture stable old/new assignee IDs and explicitly address the gaps in legacy history.
