---
name: Stable read-only details
description: Empty optional fields remain visible as N/A rather than disappearing from request and review details.
---

Keep optional fields in a consistent order in read-only details, displaying
`N/A` for null, empty, or whitespace-only values. Preserve genuine zero values.

**Why:** The user said disappearing empty fields make employees spend extra
time searching for fields across ETO requests.

**How to apply:** This is a display placeholder, not persisted form data.
Never save `N/A` into numeric fields or feed it into calculations. Keep
meaningful workflow statuses and unknown historical attribution distinct
from optional input placeholders.
