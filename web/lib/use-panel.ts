"use client";
import { useCallback, useEffect, useState } from "react";
import type { List } from "@/components/panels";

export type Panel = { type: "import"; match?: boolean } | { type: "table"; list: List } | { type: "sale"; id: string } | { type: "channel"; name: string };
type Entry = { panel: Panel; depth: number };

/** Dialogs and drawers are entries in the browser history, so the back button and the back gesture close them. */
export function usePanel() {
  const [entry, setEntry] = useState<Entry>();
  useEffect(() => {
    // After a reload the state is still there, but the data behind the drawer may not be.
    if (history.state?.entry) history.replaceState({ ...history.state, entry: undefined }, "");
    const follow = (e: PopStateEvent) => setEntry(e.state?.entry);
    addEventListener("popstate", follow);
    return () => removeEventListener("popstate", follow);
  }, []);
  const open = useCallback((panel: Panel) => {
    const now = history.state?.entry as Entry | undefined;
    const next = { panel, depth: (now?.depth ?? 0) + 1 };
    history.pushState({ ...history.state, entry: next }, "");
    setEntry(next);
  }, []);
  const close = useCallback(() => {
    if (history.state?.entry) history.back();
    else setEntry(undefined);
  }, []);
  const closeAll = useCallback(() => {
    const depth = (history.state?.entry as Entry | undefined)?.depth;
    if (depth) history.go(-depth);
    setEntry(undefined);
  }, []);
  return { panel: entry?.panel, open, close, closeAll };
}
