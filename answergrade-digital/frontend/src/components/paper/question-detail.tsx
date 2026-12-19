"use client";
import { BY, paren, rom, sharedOf, text, tfWord, TYPE } from "@/lib/paper";
import type {
  Judge,
  Option,
  Pair,
  Statement,
  ValuePoint,
  Paper,
  Question,
  QuestionBody,
  Shared,
} from "@/lib/structure";
import { at, sub, without, type Up } from "@/lib/update";
import { BlocksEditor } from "../block-editor";
import { Blocks, JsonBox } from "../blocks";
import { NumInput } from "../num-input";
import { KeyView } from "../question-view";

/** The question side of one alternative: text, then options, statements or pairs. */
function AltQ({ x, up, adv }: { x: QuestionBody; up: Up<QuestionBody>; adv: boolean }) {
  const correct = x.correct ?? [];
  return (
    <>
      <BlocksEditor blocks={x.content} up={sub(up, "content")} doc="qp" />
      {x.options && (
        <>
          <div className="optlist">
            {x.options.map((o, i) => (
              <div
                className={"optrow" + (correct.includes(i) ? " right" : "")}
                key={i}
              >
                <button
                  className="pick"
                  title="Click to mark as a correct answer"
                  onClick={() =>
                    up((p) => {
                      const c = p.correct ?? [];
                      return {
                        ...p,
                        correct: c.includes(i)
                          ? c.filter((k) => k !== i)
                          : [...c, i].sort((a, b) => a - b),
                      };
                    })
                  }
                >
                  {o.label}
                </button>
                <div>
                  <BlocksEditor
                    blocks={o.content}
                    up={sub(at<Option>(sub(up, "options"), i), "content")}
                    doc="qp"
                  />
                </div>
                {adv && (
                  <button
                    className="link bad small"
                    onClick={() =>
                      up((p) => ({
                        ...p,
                        options: without(p.options ?? [], i),
                        // the correct answers are stored by position
                        correct: (p.correct ?? [])
                          .filter((k) => k !== i)
                          .map((k) => (k > i ? k - 1 : k)),
                      }))
                    }
                  >
                    remove
                  </button>
                )}
              </div>
            ))}
          </div>
          {adv && (
            <div className="addb">
              <button
                onClick={() =>
                  sub(up, "options")((list) => [
                    ...list,
                    { label: "abcdefgh"[list.length] ?? "?", content: [text("")] },
                  ])
                }
              >
                + option
              </button>
            </div>
          )}
        </>
      )}
      {x.statements && (
        <div className="optlist">
          {x.statements.map((st, i) => (
            <div className="optrow" key={i}>
              <b>{paren(st.label)}</b>
              <div>
                <BlocksEditor
                  blocks={st.content}
                  up={sub(at<Statement>(sub(up, "statements"), i), "content")}
                  doc="qp"
                />
              </div>
            </div>
          ))}
        </div>
      )}
      {x.pairs?.map((pr, i) => (
        <div className="pairrow" key={i}>
          <b>({rom(i)})</b>
          <div>
            <BlocksEditor
              blocks={pr.left}
              up={sub(at<Pair>(sub(up, "pairs"), i), "left")}
              doc="qp"
            />
          </div>
          <div>
            {pr.printed && (
              <BlocksEditor
                blocks={pr.printed}
                up={sub(at<Pair>(sub(up, "pairs"), i), "printed")}
                doc="qp"
              />
            )}
          </div>
        </div>
      ))}
    </>
  );
}

/** The answer side of one alternative. */
function AltA({
  paper,
  q,
  x,
  up,
  adv,
}: {
  paper: Paper;
  q: Question;
  x: QuestionBody;
  up: Up<QuestionBody>;
  adv: boolean;
}) {
  if (q.type === "mcq")
    return x.correct?.length ? (
      <KeyView paper={paper} q={q} a={x === q ? undefined : { alt: 1 }} />
    ) : (
      <span className="muted">
        No correct option chosen yet. Click an option letter above.
      </span>
    );
  if (q.type === "truefalse")
    return (
      <>
        {(x.statements ?? []).map((st, i) => (
          <div className="kpt" key={i}>
            <div>
              {paren(st.label)} <Blocks blocks={st.content} doc="qp" />
            </div>
            <div className="kside">
              <button
                title="Click to switch"
                onClick={() =>
                  at(sub(up, "statements"), i)((s) => ({
                    ...s,
                    answer: !s.answer,
                  }))
                }
              >
                {tfWord(paper, st.answer)}
              </button>
            </div>
          </div>
        ))}
        {x.attempt != null && (
          <span className="muted small">
            The student answers any {x.attempt} of these.
          </span>
        )}
      </>
    );
  if (q.type === "match")
    return (
      <>
        {(x.pairs ?? []).map((pr, i) => (
          <div className="kpt" key={i}>
            <div className="opt">
              <b>({rom(i)})</b>
              <div>
                <Blocks blocks={pr.left} doc="qp" />
              </div>
              <span>–</span>
              <div>
                <BlocksEditor
                  blocks={pr.right}
                  up={sub(at<Pair>(sub(up, "pairs"), i), "right")}
                  doc="key"
                />
              </div>
            </div>
          </div>
        ))}
      </>
    );
  const points = sub(up, "points");
  return (
    <>
      {(x.points ?? []).map((pt, i) => (
        <div className="kpt" key={i}>
          <div>
            <BlocksEditor
              blocks={pt.content}
              up={sub(at<ValuePoint>(points, i), "content")}
              doc="key"
            />
          </div>
          <div className="kside">
            <select
              title="Who judges this point"
              value={pt.by}
              onChange={(e) =>
                at(points, i)((p) => ({ ...p, by: e.target.value as Judge }))
              }
            >
              {(Object.keys(BY) as Judge[]).map((k) => (
                <option key={k} value={k}>
                  {BY[k]}
                </option>
              ))}
            </select>
            <NumInput
              value={pt.marks}
              aria-label="Marks for this point"
              onValue={(marks) => at(points, i)((p) => ({ ...p, marks }))}
            />{" "}
            m
            {adv && (
              <button
                className="link bad"
                onClick={() => points((list) => without(list, i))}
              >
                remove
              </button>
            )}
          </div>
        </div>
      ))}
      <button
        className="link small"
        onClick={() =>
          up((p) => ({
            ...p,
            points: [
              ...(p.points ?? []),
              { content: [text("")], marks: 1, by: "ai" },
            ],
          }))
        }
      >
        + Add value point
      </button>
      {q.best ? (
        <span className="muted small"> · the best {q.best} count</span>
      ) : null}
    </>
  );
}

/** The question editor under the number board. */
export function QuestionDetail({
  paper,
  q,
  checked,
  adv,
  showJson,
  prev,
  next,
  up,
  upShared,
  onAdv,
  onJson,
  onPick,
  onDelete,
  onChecked,
}: {
  paper: Paper;
  q: Question;
  checked: boolean;
  adv: boolean;
  showJson: boolean;
  prev?: string;
  next?: string;
  up: Up<Question>;
  upShared: Up<Shared>;
  onAdv: (on: boolean) => void;
  onJson: () => void;
  onPick: (id: string) => void;
  onDelete: () => void;
  onChecked: () => void;
}) {
  const shared = sharedOf(paper, q);
  // the main alternative is the question itself; its other fields are kept
  const body: Up<QuestionBody> = (fn) => up((p) => ({ ...p, ...fn(p) }));
  const or = sub(up, "or");
  return (
    <div className="detail card">
      <div className="dhead">
        <b>Question {q.number}</b>
        <span className="pill">{TYPE[q.type]}</span>
        <span className="muted">Section {q.section}</span>
        {q.or && <span className="pill q">has an OR</span>}
        <span className="grow" />
        <label className="muted small">
          Marks{" "}
          <NumInput
            value={q.marks}
            onValue={(marks) => up((p) => ({ ...p, marks }))}
          />
        </label>
        <button
          disabled={!prev}
          title="Previous question"
          onClick={() => prev && onPick(prev)}
        >
          ‹
        </button>
        <button
          disabled={!next}
          title="Next question"
          onClick={() => next && onPick(next)}
        >
          ›
        </button>
      </div>
      <div className="dbody">
        {q.flags?.map((f, i) => (
          <div className="note" key={i}>
            {f}
          </div>
        ))}
        <section className="qbox">
          <span className="cap">Question</span>
          {shared && (
            <div className="refers">
              <span className="cap">Refers to · {shared.label}</span>
              <BlocksEditor
                blocks={shared.content}
                up={sub(upShared, "content")}
                doc="qp"
              />
            </div>
          )}
          <AltQ x={q} up={body} adv={adv} />
          {q.or && (
            <>
              <div className="ordiv">OR</div>
              <AltQ x={q.or} up={or} adv={adv} />
            </>
          )}
        </section>
        <section className="abox">
          <span className="cap">Answer</span>
          <AltA paper={paper} q={q} x={q} up={body} adv={adv} />
          {q.or && (
            <>
              <div className="ordiv">OR</div>
              <AltA paper={paper} q={q} x={q.or} up={or} adv={adv} />
            </>
          )}
        </section>
        {showJson && <JsonBox value={q} />}
      </div>
      <div className="dfoot">
        <label title="Add, remove or swap blocks; use the page image when extraction got something wrong">
          <input
            type="checkbox"
            checked={adv}
            onChange={(e) => onAdv(e.target.checked)}
          />{" "}
          Edit blocks
        </label>
        <button className="link" onClick={onJson}>
          {"{ } Structure"}
        </button>
        <button className="link bad" onClick={onDelete}>
          Delete question
        </button>
        <span className="grow" />
        <span className="muted small">
          Click any text, formula or table cell to change it.
        </span>
        <button className={checked ? "done" : "go"} onClick={onChecked}>
          {checked ? "Checked ✓" : "Looks right · next"}
        </button>
      </div>
    </div>
  );
}
