"use client";
import { Fragment, useEffect, useRef } from "react";
import { scrollInDoc } from "@/lib/dom";
import { sharedOf } from "@/lib/paper";
import type { Paper, Question, Section, Shared } from "@/lib/structure";
import { Blocks } from "../blocks";
import { KeyView, QBody } from "../question-view";

type Row = { q: Question; sec?: Section; shared?: Shared };

/** Which questions sit on which page, with the section heading and shared passage printed before them. */
function layout(paper: Paper, doc: "qp" | "key", pages: number): Row[][] {
  const out: Row[][] = Array.from({ length: pages }, () => []);
  const seen = new Set<string>();
  let last: string | null = null;
  for (const q of paper.questions) {
    const page = (doc === "qp" ? q.src : q.keySrc)[0]?.page ?? 1;
    const sec =
      q.section !== last
        ? paper.sections.find((x) => x.id === q.section)
        : undefined;
    last = q.section;
    const shared = doc === "qp" ? sharedOf(paper, q) : undefined;
    const first = shared && !seen.has(shared.id);
    if (shared) seen.add(shared.id);
    out[Math.min(pages, Math.max(1, page)) - 1].push({
      q,
      sec,
      shared: first ? shared : undefined,
    });
  }
  return out;
}

/**
 * Stand-in for the uploaded document when it has no page image (DOCX):
 * the document is redrawn from the structure, page by page.
 */
export function PrintedDoc({
  paper,
  doc,
  selected,
}: {
  paper: Paper;
  doc: "qp" | "key";
  selected: string | null;
}) {
  const pages = Math.max(1, paper.documents[doc].pages);
  const current = useRef<HTMLDivElement>(null);
  // bring the chosen question into view, once per choice
  useEffect(() => {
    scrollInDoc(current.current);
  }, [selected, doc]);
  const rows = layout(paper, doc, pages);
  return (
    <>
      {rows.map((list, i) => (
        <div className="pp" key={i}>
          <div className="pphead">
            <b>
              {paper.title} ({paper.code})
            </b>
            <span>
              {doc === "qp" ? "Question paper" : "Marking scheme"} · page{" "}
              {i + 1} of {pages}
            </span>
          </div>
          {list.map(({ q, sec, shared }) => (
            <Fragment key={q.id}>
              {sec && (
                <div className="ppsec">
                  Section {sec.id}: {sec.title}
                  {sec.printedTotal != null && (
                    <span>{sec.printedTotal} marks</span>
                  )}
                </div>
              )}
              {shared && (
                <div className="ppshared">
                  <Blocks blocks={shared.content} doc="qp" />
                </div>
              )}
              <div
                className={"pwrap" + (selected === q.id ? " hl" : "")}
                ref={selected === q.id ? current : undefined}
              >
                <div className="pq">
                  <b>{q.number}.</b>
                  <div>
                    {doc === "qp" ? (
                      <>
                        <QBody x={q} />
                        {q.or && (
                          <>
                            <div className="por">OR</div>
                            <QBody x={q.or} />
                          </>
                        )}
                      </>
                    ) : (
                      <>
                        <KeyView paper={paper} q={q} />
                        {q.or && (
                          <>
                            <div className="por">OR</div>
                            <KeyView paper={paper} q={q} a={{ alt: 1 }} />
                          </>
                        )}
                      </>
                    )}
                  </div>
                  <span className="pm">[{q.marks}]</span>
                </div>
              </div>
            </Fragment>
          ))}
        </div>
      ))}
    </>
  );
}
