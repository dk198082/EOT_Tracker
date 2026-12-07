/** Display-only placeholder; never write it into editable fields or calculations. */
export function detailValue(value: string | number | null | undefined, format?: (value: string) => string): string {
  if (value === null || value === undefined || String(value).trim() === "") return "N/A";
  return format ? format(String(value)) : String(value);
}
