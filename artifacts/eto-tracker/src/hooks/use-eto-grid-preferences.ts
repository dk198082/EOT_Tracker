import { useEffect, useState } from "react";
import { defaultGridPreferences, gridStorageKey, normalizeGridPreferences, parseGridPreferences, type GridPreferences } from "@/lib/eto-grid-columns";

function load(key: string | null): GridPreferences {
  try { return key ? parseGridPreferences(localStorage.getItem(key)) : defaultGridPreferences(); }
  catch { return defaultGridPreferences(); }
}

export function useEtoGridPreferences(userId?: number) {
  const key = userId ? gridStorageKey(userId) : null;
  const [state, setState] = useState(() => ({ key, preferences: load(key) }));
  const [saveError, setSaveError] = useState(false);
  const preferences = state.key === key ? state.preferences : load(key);
  useEffect(() => { setState({ key, preferences: load(key) }); setSaveError(false); }, [key]);
  useEffect(() => {
    if (!key || state.key !== key) return;
    try { localStorage.setItem(key, JSON.stringify(state.preferences)); setSaveError(false); }
    catch { setSaveError(true); }
  }, [key, state]);
  function update(next: GridPreferences) {
    setState({ key, preferences: normalizeGridPreferences(next) });
  }
  return { preferences, update, saveError, reset: () => update(defaultGridPreferences()) };
}
