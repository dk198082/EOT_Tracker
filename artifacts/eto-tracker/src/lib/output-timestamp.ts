export function formatOutputTimestamp(value?: string | null, timeZone?: string): string | null {
  if (!value?.trim()) return null;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  return new Intl.DateTimeFormat(undefined, {
    year: "numeric", month: "short", day: "numeric",
    hour: "2-digit", minute: "2-digit", second: "2-digit", timeZoneName: "short",
    ...(timeZone ? { timeZone } : {}),
  }).format(date);
}
