import { describe, expect, it } from "vitest";
import { ETO_GRID_COLUMNS, defaultGridPreferences, gridStorageKey, moveGridColumn, normalizeGridPreferences, parseGridPreferences } from "../eto-grid-columns";

describe("User-specific ETO grid preferences", () => {
  it("defaults to the 7 requested columns in order and offers 14 additional fields", () => {
    const defaults = defaultGridPreferences();
    const visible = defaults.order.filter(id => !defaults.hidden.includes(id));
    expect(visible).toEqual(["etoNumber", "customerName", "machineType", "stage", "assigneeName", "createdAt", "dueDate"]);
    expect(defaults.hidden).toHaveLength(14);
    expect(ETO_GRID_COLUMNS).toHaveLength(21);
  });
  it("round-trips custom visibility, order, widths and sorting", () => {
    const value = { ...defaultGridPreferences(), widths: { customerName: 320 }, sort: { column: "customerName", direction: "asc" } };
    value.hidden = value.hidden.filter(id => id !== "entity");
    const moved = moveGridColumn(normalizeGridPreferences(value), "entity", "etoNumber");
    expect(parseGridPreferences(JSON.stringify(moved))).toEqual(moved);
    expect(moved.order[0]).toBe("entity");
  });
  it.each([null, "", "bad JSON", "null", "[]", "42"])("recovers safely from missing or corrupted preferences %j", value => {
    expect(parseGridPreferences(value)).toEqual(defaultGridPreferences());
  });
  it("drops removed columns and duplicates and appends newly available fields", () => {
    const saved = normalizeGridPreferences({ order: ["customerName", "removedField", "customerName"], hidden: [], widths: { removedField: 300 } });
    expect(saved.order[0]).toBe("customerName");
    expect(new Set(saved.order).size).toBe(21);
    expect(saved.hidden).toContain("entity");
    expect(saved.widths).toEqual({});
  });
  it("prevents hiding every column", () => {
    const saved = normalizeGridPreferences({ order: ETO_GRID_COLUMNS.map(column => column.id), hidden: ETO_GRID_COLUMNS.map(column => column.id) });
    expect(saved.hidden).not.toContain("etoNumber");
    expect(saved.hidden).toHaveLength(20);
  });
  it("bounds and rounds widths, rejecting nonnumeric values", () => {
    const saved = normalizeGridPreferences({ widths: { customerName: 2000, etoNumber: -7, machineType: 231.6, stage: "300", quoteNumber: Infinity } });
    expect(saved.widths).toEqual({ customerName: 640, etoNumber: 110, machineType: 232 });
  });
  it("ignores unsupported sort values instead of sending them to the server", () => {
    expect(normalizeGridPreferences({ sort: { column: "password", direction: "asc" } }).sort).toBeUndefined();
    expect(normalizeGridPreferences({ sort: { column: "stage", direction: "DROP TABLE" } }).sort).toBeUndefined();
  });
  it("uses a separate storage key for each authenticated user", () => {
    const storage = new Map<string, string>();
    storage.set(gridStorageKey(11), JSON.stringify({ ...defaultGridPreferences(), widths: { etoNumber: 400 } }));
    expect(parseGridPreferences(storage.get(gridStorageKey(11)) ?? null).widths.etoNumber).toBe(400);
    expect(parseGridPreferences(storage.get(gridStorageKey(12)) ?? null).widths.etoNumber).toBeUndefined();
  });
  it("moves columns in both directions without mutating saved state", () => {
    const original = defaultGridPreferences();
    const moved = moveGridColumn(original, "customerName", "stage");
    expect(original.order[1]).toBe("customerName");
    expect(moved.order.indexOf("customerName")).toBe(3);
    expect(moveGridColumn(moved, "customerName", "etoNumber").order[0]).toBe("customerName");
  });
});
