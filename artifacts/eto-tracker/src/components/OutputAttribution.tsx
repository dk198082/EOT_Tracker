import { formatOutputTimestamp } from "@/lib/output-timestamp";

export function OutputAttribution({ name, enteredAt, label = "Output entered by" }: {
  name?: string | null;
  enteredAt?: string | null;
  label?: string;
}) {
  const timestamp = formatOutputTimestamp(enteredAt);
  return (
    <div className="mt-1 space-y-0.5 text-xs font-normal text-slate-500">
      <p>{label}: <span className="font-medium text-slate-700">{name?.trim() || "Not recorded"}</span></p>
      <p>Date and time: {timestamp
        ? <time dateTime={enteredAt!} className="text-slate-700">{timestamp}</time>
        : <span>Not recorded</span>}</p>
    </div>
  );
}
