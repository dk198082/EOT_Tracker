import { FieldHelp } from "@/components/FieldHelp";
import { detailValue } from "@/lib/detail-value";

export function DetailField({ label, value, fullWidth = false, capitalize = false, className = "" }: {
  label: string;
  value: string | null | undefined;
  fullWidth?: boolean;
  capitalize?: boolean;
  className?: string;
}) {
  const formatted = detailValue(value);
  const isEmpty = formatted === "N/A";
  return (
    <div className={`min-w-0 ${fullWidth ? "sm:col-span-2" : ""}`}>
      <div className="mb-1.5 text-xs font-medium text-[#4A5550]">
        {label}<FieldHelp field={label} />
      </div>
      <p className={`min-h-[38px] rounded-[5px] border border-[#E2E5E1] bg-[#F7F8F6] px-3 py-2 text-sm whitespace-pre-wrap break-words ${isEmpty ? "text-[#8A9490]" : "text-[#111D18]"} ${capitalize ? "capitalize" : ""} ${className}`}>{formatted}</p>
    </div>
  );
}
