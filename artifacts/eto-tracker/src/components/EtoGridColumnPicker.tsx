import { useState } from "react";
import { ArrowDown, ArrowUp, GripVertical, RotateCcw, Settings2 } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { ETO_GRID_COLUMNS, moveGridColumn, type GridColumnId, type GridPreferences } from "@/lib/eto-grid-columns";

export function EtoGridColumnPicker({ preferences, onChange, onToggle, onReset }: {
  preferences: GridPreferences; onChange: (next: GridPreferences) => void;
  onToggle: (column: GridColumnId) => void; onReset: () => void;
}) {
  const [dragged, setDragged] = useState<GridColumnId | null>(null);
  const visibleCount = preferences.order.length - preferences.hidden.length;
  return <Popover>
    <PopoverTrigger asChild><Button variant="outline"><Settings2 className="mr-2 h-4 w-4" />Columns ({visibleCount})</Button></PopoverTrigger>
    <PopoverContent align="end" collisionPadding={12} className="z-50 w-96 max-w-[calc(100vw-24px)] border border-slate-200 bg-white p-4 text-slate-900 shadow-lg">
      <h2 className="font-semibold">Customize columns</h2>
      <p className="mt-1 text-xs text-slate-500">Show or hide fields. Drag the grip or use the arrows to reorder. Drag a header’s right edge to resize.</p>
      <p className="mt-1 text-xs text-slate-500">Saved for your account in this browser. Hiding a column clears its filter.</p>
      <div className="my-3 max-h-[min(55vh,420px)] overflow-y-auto">
        {preferences.order.map((id, index) => {
          const column = ETO_GRID_COLUMNS.find(item => item.id === id)!;
          const visible = !preferences.hidden.includes(id);
          return <div key={id} className={`flex items-center gap-2 rounded px-1 py-1.5 ${dragged === id ? "bg-blue-50" : ""}`}
            onDragOver={event => { event.preventDefault(); event.dataTransfer.dropEffect = "move"; }}
            onDrop={event => { event.preventDefault(); if (dragged) onChange(moveGridColumn(preferences, dragged, id)); setDragged(null); }}>
            <span draggable role="button" tabIndex={-1} aria-label={`Drag ${column.label} column`} className="cursor-grab p-1 text-slate-400"
              onDragStart={event => { setDragged(id); event.dataTransfer.setData("text/plain", id); event.dataTransfer.effectAllowed = "move"; }}
              onDragEnd={() => setDragged(null)}><GripVertical className="h-4 w-4" /></span>
            <label className="flex min-w-0 flex-1 items-center gap-2 text-sm">
              <input type="checkbox" checked={visible} disabled={visible && visibleCount === 1} onChange={() => onToggle(id)} />
              {column.label}
            </label>
            <button type="button" disabled={index === 0} aria-label={`Move ${column.label} column left`} className="rounded p-1 hover:bg-slate-100 disabled:opacity-25"
              onClick={() => onChange(moveGridColumn(preferences, id, preferences.order[index - 1]))}><ArrowUp className="h-4 w-4" /></button>
            <button type="button" disabled={index === preferences.order.length - 1} aria-label={`Move ${column.label} column right`} className="rounded p-1 hover:bg-slate-100 disabled:opacity-25"
              onClick={() => onChange(moveGridColumn(preferences, id, preferences.order[index + 1]))}><ArrowDown className="h-4 w-4" /></button>
          </div>;
        })}
      </div>
      <Button variant="outline" size="sm" onClick={onReset}><RotateCcw className="mr-2 h-3.5 w-3.5" />Reset layout and sorting</Button>
    </PopoverContent>
  </Popover>;
}
