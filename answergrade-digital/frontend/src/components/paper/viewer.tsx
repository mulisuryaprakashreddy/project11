"use client";
import { hasBox, pagePath } from "@/lib/paper";
import type { Box, Paper, Question, Src } from "@/lib/structure";
import { usePages } from "../crop";
import { PageView } from "../page-view";
import { PrintedDoc } from "./printed-doc";

export type PaperView = { doc: "qp" | "key"; page: number };
const DOCS = ["qp", "key"] as const;

/** The left pane: the uploaded question paper or answer key, page by page. */
export function Viewer({
  paper,
  view,
  onView,
  question,
  cropping,
  onCrop,
  onCancelCrop,
}: {
  paper: Paper;
  view: PaperView;
  onView: (view: PaperView) => void;
  question?: Question;
  /** the teacher is choosing the rectangle of a figure */
  cropping: boolean;
  onCrop: (src: Src) => void;
  onCancelCrop: () => void;
}) {
  const ref = usePages();
  const document = paper.documents[view.doc];
  const pages = Math.max(1, document.pages);
  const page = Math.min(pages, Math.max(1, view.page));
  const regions = question
    ? view.doc === "qp"
      ? question.src
      : question.keySrc
    : [];
  const boxes: Box[] = regions
    .filter((r) => r.page === page && hasBox(r))
    .map((r) => r.box);
  return (
    <>
      <div className="phead">
        <div className="seg">
          {DOCS.map((k) => (
            <button
              key={k}
              className={view.doc === k ? "on" : ""}
              onClick={() => onView({ doc: k, page: 1 })}
            >
              {paper.documents[k].label}
            </button>
          ))}
        </div>
        <span className="grow" />
        {document.sim ? (
          <span className="muted small">
            Word file · shown as it was read
          </span>
        ) : (
          <>
            <button
              disabled={page <= 1}
              aria-label="Previous page"
              onClick={() => onView({ ...view, page: page - 1 })}
            >
              ‹
            </button>
            <span className="muted small">
              Page {page} of {pages}
            </span>
            <button
              disabled={page >= pages}
              aria-label="Next page"
              onClick={() => onView({ ...view, page: page + 1 })}
            >
              ›
            </button>
          </>
        )}
      </div>
      {cropping && (
        <div className="note" style={{ margin: 8 }}>
          {document.sim
            ? "This document has no page image to cut from. Switch to the other document, or cancel."
            : "Draw a rectangle on the page to choose what this figure shows."}{" "}
          <button className="link" onClick={onCancelCrop}>
            Cancel
          </button>
        </div>
      )}
      <div className="doc">
        {document.sim ? (
          <PrintedDoc
            paper={paper}
            doc={view.doc}
            selected={question?.id ?? null}
          />
        ) : (
          <PageView
            path={pagePath(ref, view.doc, page)}
            boxes={boxes}
            focus={`${question?.id}/${view.doc}/${page}`}
            onCrop={
              cropping
                ? (box) => onCrop({ doc: view.doc, page, box })
                : undefined
            }
          />
        )}
      </div>
    </>
  );
}
