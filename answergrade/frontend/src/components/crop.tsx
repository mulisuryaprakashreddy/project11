"use client";
import { createContext, useContext } from "react";
import { usePageImage } from "@/hooks/use-page-image";
import { hasBox, pagePath, type PageRef } from "@/lib/paper";
import type { Src } from "@/lib/structure";

/** Which exam (and which student sheet) the page images on screen belong to. */
export const PagesContext = createContext<PageRef>({ examId: "" });
export const usePages = () => useContext(PagesContext);

/**
 * A rectangle of a page image. A figure has no image file of its own:
 * the picture is the `src` box of the page, drawn by scaling and shifting the page inside a window.
 * An empty box shows the whole page.
 */
export function Crop({
  src,
  doc,
  className = "",
}: {
  src: Src;
  /** the document to use when `src.doc` is not given */
  doc?: Src["doc"];
  className?: string;
}) {
  const path = pagePath(usePages(), src.doc ?? doc, src.page);
  const { page, error } = usePageImage(path);
  if (!page)
    return (
      <span className="croploading">
        {error ?? (path ? "Loading the page image…" : "No page image.")}
      </span>
    );
  const [l, t, w, h] = hasBox(src) ? src.box : [0, 0, 1, 1];
  const pw = w * page.width;
  const ph = h * page.height;
  return (
    <span
      className={"crop " + className}
      style={{ aspectRatio: `${pw} / ${ph}`, maxWidth: Math.round(pw) }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- an object URL of a protected image */}
      <img
        src={page.url}
        alt=""
        draggable={false}
        style={{
          width: `${100 / w}%`,
          left: `${(-l / w) * 100}%`,
          top: `${(-t / h) * 100}%`,
        }}
      />
    </span>
  );
}
