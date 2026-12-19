"use client";
import katex from "katex";
import { Fragment, useMemo } from "react";
import { hasBox } from "@/lib/paper";
import { richParts } from "@/lib/rich";
import type { Block, Src } from "@/lib/structure";
import { Crop } from "./crop";

export function Tex({ s, display = false }: { s: string; display?: boolean }) {
  const html = useMemo(() => {
    try {
      return katex.renderToString(s, {
        displayMode: display,
        throwOnError: false,
      });
    } catch {
      return null;
    }
  }, [s, display]);
  if (html == null) return <code className="tex">{s}</code>;
  // KaTeX returns markup; there is no React renderer for it
  return <span dangerouslySetInnerHTML={{ __html: html }} />;
}

/** Text with formulas between $ signs. Line breaks are kept. */
export function Rich({ s }: { s: string }) {
  const parts = useMemo(() => richParts(s ?? ""), [s]);
  return (
    <>
      {parts.map((p, i) =>
        p.tex ? (
          <Tex key={i} s={p.s} />
        ) : (
          <Fragment key={i}>
            {p.s.split("\n").map((line, k) => (
              <Fragment key={k}>
                {k > 0 && <br />}
                {line}
              </Fragment>
            ))}
          </Fragment>
        ),
      )}
    </>
  );
}

export function TableView({ b }: { b: Extract<Block, { type: "table" }> }) {
  return (
    <table className="b-table">
      <tbody>
        {b.rows.map((r, i) => (
          <tr key={i}>
            {r.map((c, k) =>
              i === 0 && b.header ? (
                <th key={k}>
                  <Rich s={c} />
                </th>
              ) : (
                <td key={k}>
                  <Rich s={c} />
                </td>
              ),
            )}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** One block. `doc` is the document its page belongs to when the block does not say. */
export function BlockView({ b, doc }: { b: Block; doc?: Src["doc"] }) {
  if (b.crop)
    return (
      <div className="cropimg">
        <span className="croptag">image cut from the page</span>
        {b.src && hasBox(b.src) ? (
          <Crop src={b.src} doc={doc} />
        ) : (
          <BlockView b={{ ...b, crop: false }} doc={doc} />
        )}
      </div>
    );
  if (b.type === "text")
    return (
      <div className="b-text">
        <Rich s={b.text} />
      </div>
    );
  if (b.type === "formula")
    return (
      <div className="b-formula">
        <Tex s={b.latex} display />
      </div>
    );
  if (b.type === "table") return <TableView b={b} />;
  return (
    <figure className="b-fig">
      {b.src && hasBox(b.src) ? (
        <Crop src={b.src} doc={doc} />
      ) : (
        <div className="nofig">
          No image yet. Draw a rectangle on the page to cut one out.
        </div>
      )}
      {b.caption && <figcaption>{b.caption}</figcaption>}
    </figure>
  );
}

export function Blocks({
  blocks,
  doc,
}: {
  blocks?: Block[];
  doc?: Src["doc"];
}) {
  return (
    <>
      {(blocks ?? []).map((b, i) => (
        <BlockView key={i} b={b} doc={doc} />
      ))}
    </>
  );
}

export function JsonBox({ value }: { value: unknown }) {
  return <pre className="json">{JSON.stringify(value, null, 2)}</pre>;
}
