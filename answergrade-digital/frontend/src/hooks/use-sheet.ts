"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import type { SheetDetail } from "@/lib/types";

type Loaded = { id: string; detail?: SheetDetail; error?: string };

/**
 * One student sheet. Every action calls its endpoint and replaces the local sheet with what the server returns.
 * Actions run one after another, so a quick "type marks, then approve" cannot arrive out of order.
 */
export function useSheet(
  id: string,
  /** read the sheet again when this changes: the paper was corrected and the server marked it again */
  version = 0,
) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(0);
  const [actionError, setActionError] = useState("");
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  useEffect(() => {
    let active = true;
    // behind any action that is on its way, so an older reading cannot replace a newer answer
    queue.current = queue.current.then(() =>
      api<SheetDetail>(`/sheets/${id}`).then(
        // the same sheet again (a quiet look while the marking model works) changes nothing on screen
        (detail) =>
          active &&
          setLoaded((l) =>
            l?.detail && l.id === id && JSON.stringify(l.detail) === JSON.stringify(detail) ? l : { id, detail },
          ),
        // a failed re-read keeps the sheet that is on screen
        (e: Error) =>
          active &&
          setLoaded((l) =>
            l?.detail && l.id === id ? l : { id, error: e.message },
          ),
      ),
    );
    return () => {
      active = false;
    };
  }, [id, attempt, version]);

  const act = useCallback(
    <T>(
      run: () => Promise<T>,
      pick: (result: T) => SheetDetail,
      /** what the sheet looks like while the request is on its way */
      meanwhile?: (detail: SheetDetail) => SheetDetail,
    ): Promise<T | undefined> => {
      setBusy((n) => n + 1);
      setActionError("");
      if (meanwhile)
        setLoaded((l) =>
          l?.detail ? { ...l, detail: meanwhile(l.detail) } : l,
        );
      const done = queue.current.then(async () => {
        try {
          const result = await run();
          const detail = pick(result);
          setLoaded((l) => (l && l.id === detail.id ? { id: l.id, detail } : l));
          return result;
        } catch (e) {
          setActionError((e as Error).message);
          // Show what the server has: the optimistic change may be wrong, or the sheet is no longer
          // where this screen thinks it is (a corrected paper can send it back to "check").
          setAttempt((n) => n + 1);
          return undefined;
        } finally {
          setBusy((n) => n - 1);
        }
      });
      queue.current = done;
      return done;
    },
    [],
  );

  const current = loaded && loaded.id === id ? loaded : null;
  return {
    detail: current?.detail ?? null,
    error: current?.error ?? "",
    loading: !current,
    busy: busy > 0,
    actionError,
    act,
    retry: () => {
      setLoaded(null);
      setAttempt((n) => n + 1);
    },
    /** reads the sheet again without clearing the screen: the new marks simply appear */
    refresh: useCallback(() => setAttempt((n) => n + 1), []),
  };
}
