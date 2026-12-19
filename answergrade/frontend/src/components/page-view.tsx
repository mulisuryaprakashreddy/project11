"use client";
import { useEffect, useRef, useState, type PointerEvent } from "react";
import { usePageImage } from "@/hooks/use-page-image";
import { scrollInDoc } from "@/lib/dom";
import type { Box } from "@/lib/structure";

type Drag = { x0: number; y0: number; x1: number; y1: number };
const clamp = (v: number) => Math.min(1, Math.max(0, v));
const round = (v: number) => Math.round(v * 10000) / 10000;

/**
 * One page image with highlight rectangles on top.
 * With `onCrop`, the teacher drags a rectangle and gets its box (fractions of the page) on release.
 */
export function PageView({
  path,
  boxes = [],
  focus,
  onCrop,
}: {
  path: string | null;
  /** left, top, width, height as fractions of the page */
  boxes?: Box[];
  /** changes when the first rectangle should be scrolled into view; leave out to never scroll */
  focus?: string;
  onCrop?: (box: Box) => void;
}) {
  const { page, error } = usePageImage(path);
  const [drag, setDrag] = useState<Drag | null>(null);
  const first = useRef<HTMLElement>(null);
  const loaded = !!page;
  useEffect(() => {
    if (loaded && focus !== undefined) scrollInDoc(first.current);
  }, [focus, loaded]);

  if (!page)
    return (
      <div className={"pageimg wait" + (error ? " bad" : "")}>
        {error ?? "Loading the page…"}
      </div>
    );

  const point = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return {
      x: clamp((e.clientX - r.left) / r.width),
      y: clamp((e.clientY - r.top) / r.height),
    };
  };
  const rect = drag && {
    l: Math.min(drag.x0, drag.x1),
    t: Math.min(drag.y0, drag.y1),
    w: Math.abs(drag.x1 - drag.x0),
    h: Math.abs(drag.y1 - drag.y0),
  };
  const pct = (v: number) => `${v * 100}%`;
  return (
    <div
      className={"pageimg" + (onCrop ? " cropping" : "")}
      onPointerDown={
        onCrop &&
        ((e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          const { x, y } = point(e);
          setDrag({ x0: x, y0: y, x1: x, y1: y });
        })
      }
      onPointerMove={
        onCrop &&
        ((e) => {
          if (!drag) return;
          const { x, y } = point(e);
          setDrag({ ...drag, x1: x, y1: y });
        })
      }
      onPointerUp={
        onCrop &&
        (() => {
          setDrag(null);
          if (rect && rect.w > 0.01 && rect.h > 0.01)
            onCrop([rect.l, rect.t, rect.w, rect.h].map(round));
        })
      }
      onPointerCancel={() => setDrag(null)}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- an object URL of a protected image */}
      <img src={page.url} alt="" draggable={false} />
      {boxes.map((b, i) => (
        <i
          key={i}
          ref={i === 0 ? first : undefined}
          className="hlbox"
          style={{
            left: pct(b[0]),
            top: pct(b[1]),
            width: pct(b[2]),
            height: pct(b[3]),
          }}
        />
      ))}
      {rect && (
        <i
          className="cropbox"
          style={{
            left: pct(rect.l),
            top: pct(rect.t),
            width: pct(rect.w),
            height: pct(rect.h),
          }}
        />
      )}
    </div>
  );
}
