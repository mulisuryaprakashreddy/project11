"use client";
import { side } from "@/lib/marks";
import { paren, rom, tfWord } from "@/lib/paper";
import type { Answer, Paper, Question, QuestionBody } from "@/lib/structure";
import { Blocks } from "./blocks";

/** A question (or its OR alternative) as printed. */
export function QBody({ x }: { x: QuestionBody }) {
  return (
    <>
      <Blocks blocks={x.content} doc="qp" />
      {x.options && (
        <div className="optgrid">
          {x.options.map((o, i) => (
            <div className="opt" key={i}>
              <b>({o.label})</b>
              <div>
                <Blocks blocks={o.content} doc="qp" />
              </div>
            </div>
          ))}
        </div>
      )}
      {x.statements?.map((st, i) => (
        <div className="opt" key={i}>
          <b>{paren(st.label)}</b>
          <div>
            <Blocks blocks={st.content} doc="qp" />
          </div>
        </div>
      ))}
      {x.pairs && (
        <table className="b-table">
          <tbody>
            {x.pairs.map((p, i) => (
              <tr key={i}>
                <td>({rom(i)})</td>
                <td>
                  <Blocks blocks={p.left} doc="qp" />
                </td>
                <td>
                  <Blocks blocks={p.printed ?? p.right} doc="qp" />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}

/** The answer key of a question. With an answer, the key of the alternative the student chose. */
export function KeyView({
  paper,
  q,
  a,
}: {
  paper: Paper;
  q: Question;
  a?: Pick<Answer, "alt" | "picks">;
}) {
  const x = a ? side(q, a) : q;
  if (q.type === "mcq")
    return (
      <>
        {(x.correct ?? []).map((i) => {
          const o = x.options?.[i];
          return o ? (
            <div className="opt" key={i}>
              <b>({o.label})</b>
              <div>
                <Blocks blocks={o.content} doc="qp" />
              </div>
            </div>
          ) : null;
        })}
      </>
    );
  if (q.type === "truefalse") {
    const all = x.statements ?? [];
    const picks = a?.picks ?? all.map((_, i) => i);
    return (
      <>
        {picks.map((i) =>
          all[i] ? (
            <div key={i}>
              {paren(all[i].label)} {tfWord(paper, all[i].answer)}
            </div>
          ) : null,
        )}
      </>
    );
  }
  if (q.type === "match")
    return (
      <>
        {(x.pairs ?? []).map((p, i) => (
          <div className="opt" key={i}>
            <b>({rom(i)})</b>
            <div>
              <Blocks blocks={p.left} doc="qp" />
            </div>
            <span>–</span>
            <div>
              <Blocks blocks={p.right} doc="key" />
            </div>
          </div>
        ))}
      </>
    );
  return (
    <>
      {(x.points ?? []).map((p, i) => (
        <div className="kp" key={i}>
          <div>
            <Blocks blocks={p.content} doc="key" />
          </div>
          <span className="pm">[{p.marks}]</span>
        </div>
      ))}
    </>
  );
}
