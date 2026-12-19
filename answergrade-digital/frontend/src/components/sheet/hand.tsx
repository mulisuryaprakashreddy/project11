"use client";
import { hasBox } from "@/lib/paper";
import type { Block, Src } from "@/lib/structure";
import { BlockView, Tex } from "../blocks";
import { Crop } from "../crop";

/**
 * A student's block as it looks on the paper: the cut-out of the scanned page.
 * A block without a rectangle shows its whole page.
 */
export function Hand({ b }: { b: Block }) {
  if (!b.src) return <span className="rnote">No scan for this line.</span>;
  return (
    <div className={"hand" + (b.status ? " " + b.status : "")}>
      <Crop src={b.src} doc="sheet" />
    </div>
  );
}

/** Which blocks show their handwriting: blocks that would repeat the same whole page are shown once. */
export function handShown(blocks: Block[]): boolean[] {
  const whole = new Set<number>();
  return blocks.map((b) => {
    if (!b.src || hasBox(b.src)) return true;
    if (whole.has(b.src.page)) return false;
    whole.add(b.src.page);
    return true;
  });
}

/**
 * Where an answer is on the scan: one rectangle per page around all of its lines and drawings,
 * slightly widened, so an answer of 50 lines is one picture, not 50.
 */
export function answerRegions(blocks: Block[]): Src[] {
  const pages = new Map<number, number[]>();
  for (const b of blocks) {
    if (!b.src || !hasBox(b.src)) continue;
    const [l, t, w, h] = b.src.box;
    const cur = pages.get(b.src.page);
    pages.set(b.src.page, cur ? [Math.min(cur[0], l), Math.min(cur[1], t), Math.max(cur[2], l + w), Math.max(cur[3], t + h)] : [l, t, l + w, t + h]);
  }
  const pad = 0.006;
  return [...pages.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([page, [x0, y0, x1, y1]]) => {
      const l = Math.max(0, x0 - pad), t = Math.max(0, y0 - pad);
      return { doc: "sheet", page, box: [l, t, Math.min(1, x1 + pad) - l, Math.min(1, y1 + pad) - t] };
    });
}

/** The whole answer as one picture: its part of each page it is written on, one under the other. */
export function AnswerImage({ blocks }: { blocks: Block[] }) {
  const regions = answerRegions(blocks);
  if (!regions.length) return <HandBlocks blocks={blocks} />;
  return (
    <div className="hand answerimg">
      {regions.map((src) => (
        <Crop key={src.page} src={src} doc="sheet" />
      ))}
    </div>
  );
}

/** Everything read from one answer, in one cell: the lines in writing order, drawings and struck lines named. */
export function AnswerText({ blocks, reader, onMisread }: { blocks: Block[]; reader: string; onMisread?: () => void }) {
  if (reader === "none") return <span className="rnote">not read · mark from the handwriting</span>;
  const lines = blocks.map((b) =>
    b.type === "figure" ? `[${b.kind === "crop" ? "picture" : b.kind}]`
      : b.status ? `[${b.status === "crossed" ? "crossed out" : "rough work"}]`
        : b.misread ? "[reading rejected]"
          : b.type === "text" ? b.text : b.type === "formula" ? b.latex : b.type === "table" ? b.rows.map((r) => r.join(" | ")).join("\n") : "",
  );
  const unsure = blocks.filter((b) => b.conf === "low" && !b.misread).length;
  const rejected = blocks.some((b) => b.misread);
  return (
    <div className="rd answertext">
      <div style={{ whiteSpace: "pre-wrap" }}>
        {/* a formula is drawn as a formula; everything else is the words that were read */}
        {blocks.map((b, i) => (
          <div key={i}>{b.type === "formula" && !b.status && !b.misread ? <Tex s={b.latex} /> : lines[i]}</div>
        ))}
      </div>
      {unsure > 0 && <span className="rnote warn">{unsure === 1 ? "1 line" : `${unsure} lines`} read with doubt · check the handwriting</span>}
      {rejected && <span className="rnote warn">a reading was rejected · mark from the handwriting</span>}
      {onMisread && !rejected && (
        <button className="link small" title="The reading is wrong: mark this answer from the handwriting" onClick={(e) => { e.stopPropagation(); onMisread(); }}>
          Misread
        </button>
      )}
    </div>
  );
}

/** Every block of one answer, as handwriting. */
export function HandBlocks({ blocks }: { blocks: Block[] }) {
  const shown = handShown(blocks);
  return (
    <>
      {blocks.map((b, i) => (shown[i] ? <Hand key={i} b={b} /> : null))}
    </>
  );
}

/** What was read from one block, with the way out when the reading is wrong. */
export function ReadOf({
  b,
  reader,
  onMisread,
}: {
  b: Block;
  /** 'none' when no handwriting model was used: there is no text to show */
  reader: string;
  onMisread?: () => void;
}) {
  if (b.type === "figure")
    return (
      <span className="rnote">{b.kind} · kept as an image, not read</span>
    );
  if (b.status)
    return (
      <span className="rnote">
        {b.status === "crossed" ? "crossed out" : "rough work"} · not counted
      </span>
    );
  if (b.misread)
    return (
      <span className="rnote warn">
        Reading rejected · use the handwriting
      </span>
    );
  if (reader === "none")
    return (
      <span className="rnote">not read · mark from the handwriting</span>
    );
  return (
    <div className="rd">
      <BlockView b={b} doc="sheet" />
      {b.conf === "low" && (
        <span className="rnote warn">
          unsure reading · check the handwriting
        </span>
      )}
      {onMisread && (
        <button
          className="link small"
          title="The reading is wrong: fall back to the handwriting"
          onClick={(e) => {
            e.stopPropagation();
            onMisread();
          }}
        >
          Misread
        </button>
      )}
    </div>
  );
}
