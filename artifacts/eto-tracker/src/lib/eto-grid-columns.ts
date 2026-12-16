export const ETO_GRID_COLUMNS = [
  { id: "etoNumber", label: "ETO #", width: 210, visible: true, filter: "etoNumber" },
  { id: "customerName", label: "Customer", width: 220, visible: true, filter: "customerName" },
  { id: "machineType", label: "System Type", width: 170, visible: true, filter: "machineType" },
  { id: "stage", label: "Stage", width: 200, visible: true, filter: "stage" },
  { id: "assigneeName", label: "Assignee", width: 190, visible: true, filter: "assignee" },
  { id: "createdAt", label: "Created", width: 170, visible: true, filter: "createdOn", date: true },
  { id: "dueDate", label: "Due Date", width: 170, visible: true, filter: "dueOn", date: true },
  { id: "quoteNumber", label: "Quote #", width: 170, visible: false, filter: "quoteNumber" },
  { id: "submittedByName", label: "Sales", width: 190, visible: false, filter: "submittedById" },
  { id: "artReviewEnteredByName", label: "ART Review", width: 190, visible: false, filter: "artReviewEnteredById" },
  { id: "engineeringEnteredByName", label: "Engineering", width: 190, visible: false, filter: "engineeringEnteredById" },
  { id: "productionEnteredByName", label: "Production", width: 190, visible: false, filter: "productionEnteredById" },
  { id: "artFinalEnteredByName", label: "ART Final", width: 190, visible: false, filter: "artFinalEnteredById" },
  { id: "entity", label: "Entity", width: 140, visible: false, filter: "entity" },
  { id: "updatedAt", label: "Updated", width: 190, visible: false, filter: "updatedOn", date: true },
  { id: "requestType", label: "Request Type", width: 170, visible: false, filter: "requestType" },
  { id: "distributor", label: "Distributor", width: 170, visible: false, filter: "distributor" },
  { id: "artReviewEnteredAt", label: "ART Review Entered", width: 210, visible: false, filter: "artReviewEnteredOn", date: true },
  { id: "engineeringEnteredAt", label: "Engineering Entered", width: 210, visible: false, filter: "engineeringEnteredOn", date: true },
  { id: "productionEnteredAt", label: "Production Entered", width: 210, visible: false, filter: "productionEnteredOn", date: true },
  { id: "artFinalEnteredAt", label: "ART Final Entered", width: 210, visible: false, filter: "artFinalEnteredOn", date: true },
] as const;

export type GridColumnId = typeof ETO_GRID_COLUMNS[number]["id"];
export type GridColumn = typeof ETO_GRID_COLUMNS[number];
export interface GridPreferences {
  order: GridColumnId[];
  hidden: GridColumnId[];
  widths: Partial<Record<GridColumnId, number>>;
  sort?: { column: GridColumnId; direction: "asc" | "desc" };
}
export const MIN_COLUMN_WIDTH = 110;
export const MAX_COLUMN_WIDTH = 640;
const ids = new Set<string>(ETO_GRID_COLUMNS.map(column => column.id));
export const isGridColumn = (value: unknown): value is GridColumnId => typeof value === "string" && ids.has(value);
export const gridStorageKey = (userId: number) => `eto.grid-layout.v2.user-${userId}`;

export function defaultGridPreferences(): GridPreferences {
  return { order: ETO_GRID_COLUMNS.map(column => column.id), hidden: ETO_GRID_COLUMNS.filter(column => !column.visible).map(column => column.id), widths: {} };
}

export function normalizeGridPreferences(value: unknown): GridPreferences {
  const defaults = defaultGridPreferences();
  if (!value || typeof value !== "object" || Array.isArray(value)) return defaults;
  const input = value as Record<string, unknown>;
  const order = Array.isArray(input.order) ? [...new Set(input.order.filter(isGridColumn))] : [];
  defaults.order = [...order, ...defaults.order.filter(id => !order.includes(id))];
  if (Array.isArray(input.hidden)) {
    defaults.hidden = [...new Set([...input.hidden.filter(isGridColumn), ...defaults.hidden.filter(id => !order.includes(id))])];
  }
  if (defaults.hidden.length === ETO_GRID_COLUMNS.length) defaults.hidden = defaults.hidden.filter(id => id !== "etoNumber");
  if (input.widths && typeof input.widths === "object" && !Array.isArray(input.widths)) {
    for (const [id, width] of Object.entries(input.widths)) {
      if (isGridColumn(id) && typeof width === "number" && Number.isFinite(width)) {
        defaults.widths[id] = Math.max(MIN_COLUMN_WIDTH, Math.min(MAX_COLUMN_WIDTH, Math.round(width)));
      }
    }
  }
  const sort = input.sort as Record<string, unknown> | undefined;
  if (sort && isGridColumn(sort.column) && (sort.direction === "asc" || sort.direction === "desc")) {
    defaults.sort = { column: sort.column, direction: sort.direction };
  }
  return defaults;
}

export function parseGridPreferences(raw: string | null): GridPreferences {
  try { return normalizeGridPreferences(JSON.parse(raw ?? "null")); }
  catch { return defaultGridPreferences(); }
}

export function moveGridColumn(preferences: GridPreferences, from: GridColumnId, to: GridColumnId): GridPreferences {
  const order = [...preferences.order];
  const start = order.indexOf(from), end = order.indexOf(to);
  if (start < 0 || end < 0 || start === end) return preferences;
  order.splice(start, 1);
  order.splice(end, 0, from);
  return { ...preferences, order };
}
