import { FieldHelp } from "@/components/FieldHelp";
import { detailValue } from "@/lib/detail-value";

export function DetailField({ label, value, fullWidth = false, capitalize = false, className = "" }: {
  label: string;
  value: string | null | undefined;
  fullWidth?: boolean;
  capitalize?: boolean;
  className?: string;
}) {
  return (
    <div className={`min-w-0 ${fullWidth ? "sm:col-span-2" : ""}`}>
      <div className="mb-0.5 text-xs font-medium uppercase tracking-wide text-slate-500">
        {label}<FieldHelp field={label} />
      </div>
      <p className={`whitespace-pre-wrap break-words text-slate-800 ${capitalize ? "capitalize" : ""} ${className}`}>{detailValue(value)}</p>
    </div>
  );
}
