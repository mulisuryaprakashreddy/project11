"use client";
import { useEffect, useState } from "react";
import { cachedPage, loadPage, type PageImage } from "@/lib/page-image";

type Loaded = { path: string; page?: PageImage; error?: string };

/** The image of one page, fetched with the session token and cached per URL. */
export function usePageImage(path: string | null) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  useEffect(() => {
    if (!path || cachedPage(path)) return;
    let active = true;
    loadPage(path).then(
      (page) => active && setLoaded({ path, page }),
      (e: Error) => active && setLoaded({ path, error: e.message }),
    );
    return () => {
      active = false;
    };
  }, [path]);
  const current = loaded && loaded.path === path ? loaded : null;
  const page = (path ? cachedPage(path) : undefined) ?? current?.page ?? null;
  return {
    page,
    error: page ? null : (current?.error ?? null),
    loading: !!path && !page && !current?.error,
  };
}
