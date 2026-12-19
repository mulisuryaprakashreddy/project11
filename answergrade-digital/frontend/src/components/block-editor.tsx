"use client";
import { createContext, useContext, useState } from "react";
import { hasBox, newBlock } from "@/lib/paper";
import type { Block, Src } from "@/lib/structure";
import { at, without, type Up } from "@/lib/update";
import { BlockView, Rich, Tex } from "./blocks";

type EditContext = {
  /** "Edit blocks" is on: every block gets a bar to add, remove or swap it for the page image */
  adv: boolean;
  /** ask the teacher to drag a rectangle on the page viewer; `apply` receives the region */
  recrop: (apply: (src: Src) => void) => void;
};
export const EditContext = createContext<EditContext>({
  adv: false,
  recrop: () => {},
});

/**
 * Text, a formula or a table cell that is changed in place.
 * A click shows exactly what is stored; leaving the field stores exactly what was typed.
 */
export function Editable({
  value,
  kind,
  tag: Tag = "div",
  className = "",
  onChange,
}: {
  value: string;
  kind: "text" | "formula";
  tag?: "div" | "td" | "th";
  className?: string;
  onChange: (value: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const oneLine = kind === "formula" || Tag !== "div";
  if (editing)
    return (
      <Tag className={`${className} ed editing`}>
        <textarea
          autoFocus
          defaultValue={value}
          rows={Math.max(1, value.split("\n").length)}
          aria-label={kind === "formula" ? "Formula (LaTeX)" : "Text"}
          onFocus={(e) => {
            const end = e.target.value.length;
            e.target.setSelectionRange(end, end);
          }}
          onBlur={(e) => {
            const next = e.target.value.replace(/\n+$/, "");
            setEditing(false);
            if (next !== value) onChange(next);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape" || (e.key === "Enter" && oneLine)) {
              e.preventDefault();
              e.currentTarget.blur();
            }
          }}
        />
      </Tag>
    );
  return (
    <Tag
      className={`${className} ed`}
      tabIndex={0}
      onClick={() => setEditing(true)}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          setEditing(true);
        }
      }}
    >
      {value ? (
        kind === "formula" ? (
          <Tex s={value} display />
        ) : (
          <Rich s={value} />
        )
      ) : null}
    </Tag>
  );
}

function EditableBlock({
  b,
  doc,
  up,
}: {
  b: Block;
  doc?: Src["doc"];
  up: Up<Block>;
}) {
  if (b.crop || b.type === "figure") return <BlockView b={b} doc={doc} />;
  if (b.type === "text")
    return (
      <Editable
        className="b-text"
        kind="text"
        value={b.text}
        onChange={(text) => up((x) => ({ ...x, text }) as Block)}
      />
    );
  if (b.type === "formula")
    return (
      <Editable
        className="b-formula"
        kind="formula"
        value={b.latex}
        onChange={(latex) => up((x) => ({ ...x, latex }) as Block)}
      />
    );
  return (
    <table className="b-table">
      <tbody>
        {b.rows.map((r, ri) => (
          <tr key={ri}>
            {r.map((c, ci) => (
              <Editable
                key={ci}
                tag={ri === 0 && b.header ? "th" : "td"}
                kind="text"
                value={c}
                onChange={(v) =>
                  up((x) =>
                    x.type === "table"
                      ? {
                          ...x,
                          rows: x.rows.map((row, i) =>
                            i === ri
                              ? row.map((cell, k) => (k === ci ? v : cell))
                              : row,
                          ),
                        }
                      : x,
                  )
                }
              />
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** The same blocks as `Blocks`, editable in place. */
export function BlocksEditor({
  blocks,
  up,
  doc,
}: {
  blocks: Block[];
  up: Up<Block[]>;
  doc?: Src["doc"];
}) {
  const { adv, recrop } = useContext(EditContext);
  const cropTo = (i: number) =>
    recrop((src) =>
      up((list) => list.map((x, k) => (k === i ? { ...x, src } : x))),
    );
  return (
    <>
      {blocks.map((b, i) => {
        const body = <EditableBlock key={i} b={b} doc={doc} up={at(up, i)} />;
        if (!adv) return body;
        return (
          <div className="blk" key={i}>
            <div className="blkbar">
              <span>{b.crop ? "image of a " + b.type : b.type}</span>
              {b.type === "table" && !b.crop && (
                <>
                  <button
                    onClick={() =>
                      at(up, i)((x) =>
                        x.type === "table"
                          ? {
                              ...x,
                              rows: [
                                ...x.rows,
                                (x.rows[0] ?? [""]).map(() => ""),
                              ],
                            }
                          : x,
                      )
                    }
                  >
                    + row
                  </button>
                  <button
                    onClick={() =>
                      at(up, i)((x) =>
                        x.type === "table"
                          ? { ...x, rows: x.rows.map((r) => [...r, ""]) }
                          : x,
                      )
                    }
                  >
                    + column
                  </button>
                </>
              )}
              {b.type === "figure" ? (
                <button onClick={() => cropTo(i)}>re-crop on the page</button>
              ) : (
                <>
                  <button
                    onClick={() => {
                      at(up, i)((x) => ({ ...x, crop: !x.crop }));
                      if (!b.crop && !hasBox(b.src)) cropTo(i);
                    }}
                  >
                    {b.crop
                      ? "use the extracted " + b.type
                      : "wrong? use the page image"}
                  </button>
                  {b.crop && (
                    <button onClick={() => cropTo(i)}>
                      re-crop on the page
                    </button>
                  )}
                </>
              )}
              <button onClick={() => up((list) => without(list, i))}>
                remove
              </button>
            </div>
            {body}
          </div>
        );
      })}
      {adv && (
        <div className="addb">
          add
          {(["text", "formula", "table", "figure"] as const).map((t) => (
            <button
              key={t}
              onClick={() => {
                up((list) => [...list, newBlock(t)]);
                if (t === "figure") cropTo(blocks.length);
              }}
            >
              + {t}
            </button>
          ))}
        </div>
      )}
    </>
  );
}
