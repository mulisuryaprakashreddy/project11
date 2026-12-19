"use client";
import { Modal } from "./modal";
import { RecordActions } from "./record-actions";
import Link from "next/link";
import { useState } from "react";
import { useParams } from "next/navigation";
import { useResource } from "@/hooks/use-resource";
import { useUser } from "./app-shell";
import { RecordForm } from "./record-form";
import { Heading, ResourceState, Empty, Badge } from "./ui";
import type { AcademicUnit } from "@/lib/academics";
import type { Subject } from "@/lib/types";
export function ConnectedSubjects() {
  const { id, subjectId } = useParams<{ id: string; subjectId?: string }>();
  const units = useResource<AcademicUnit[]>("/academics/units");
  const catalogue = useResource<Subject[]>("/subjects");
  const admin = useUser()?.role === "ADMIN";
  const [search, setSearch] = useState("");
  const [connect, setConnect] = useState(false);
  const [notice, setNotice] = useState("");
  const current = units.data?.find((u) => u.id === id);
  const owner =
    current?.kind === "SECTION"
      ? units.data?.find((u) => u.id === current.parentId)
      : current;
  const valid =
    owner?.kind === "CLASS" &&
    (current?.kind === "CLASS" || current?.kind === "SECTION");
  const selected = owner?.subjects.find(
    (s) => s.subject.id === subjectId,
  )?.subject;
  const parents: AcademicUnit[] = [];
  let parent = current;
  const visited = new Set<string>();
  while (parent && !visited.has(parent.id)) {
    visited.add(parent.id);
    parents.unshift(parent);
    parent = units.data?.find((u) => u.id === parent?.parentId);
  }
  const rows = (owner?.subjects ?? []).filter((s) =>
    (s.subject.name + " " + (s.subject.code ?? ""))
      .toLowerCase()
      .includes(search.toLowerCase()),
  );
  return (
    <>
      <Heading
        title={subjectId ? (selected?.name ?? "Subject") : "Connected subjects"}
        description={
          current
            ? `${current.name}${current.kind === "SECTION" ? " · Subjects inherited from " + owner?.name : ""}`
            : "Subjects within your academic structure"
        }
      />
      <nav className="crumbs" aria-label="Subject hierarchy">
        <Link href="/academics">Academic structure</Link>
        {parents.map((p) => (
          <span key={p.id}>
            {" "}
            / <Link href={"/academics/" + p.id}>{p.name}</Link>
          </span>
        ))}
        <span>
          {" "}
          / <Link href={"/academics/" + id + "/subjects"}>Subjects</Link>
        </span>
        {selected && <span> / {selected.name}</span>}
      </nav>
      <ResourceState
        loading={units.loading}
        error={units.error}
        retry={units.reload}
      />
      {!units.loading &&
        !units.error &&
        (!valid ? (
          <Empty
            title="Select a class or section"
            description="Subjects are connected to classes and shown inside their sections."
          />
        ) : subjectId ? (
          <section className="card pad">
            {selected ? (
              <>
                <div className="shead">
                  <h2>{selected.name}</h2>
                  <Badge>{selected.code || "Subject"}</Badge>
                </div>
                <dl>
                  <dt>Class</dt>
                  <dd>{owner?.name}</dd>
                  <dt>Academic year</dt>
                  <dd>{owner?.academicYear?.name ?? "—"}</dd>
                  <dt>Semester</dt>
                  <dd>{owner?.semesterNumber ?? "—"}</dd>
                  {current?.kind === "SECTION" && (
                    <>
                      <dt>Section</dt>
                      <dd>{current.name}</dd>
                    </>
                  )}
                </dl>
                <p className="muted">
                  This subject is connected to the class
                  {current?.kind === "SECTION"
                    ? " and is available in this section"
                    : ""}
                  .
                </p>
                <Link
                  className="btn go"
                  href={"/academics/" + id + "/subjects"}
                >
                  Back to connected subjects
                </Link>
              </>
            ) : (
              <Empty
                title="Subject not connected"
                description="Choose a subject connected to this class."
              />
            )}
          </section>
        ) : (
          <>
            <nav className="tabs" aria-label="Class workspace">
              <Link href={"/academics/" + id}>Structure</Link>
              <Link href={"/academics/" + id + "/subjects"} aria-current="page">
                Subjects
              </Link>
            </nav>
            {notice && (
              <p className="note ok" role="status">
                {notice}
              </p>
            )}
            <section className="card pad">
              <div className="shead">
                <h2>
                  Connected subjects{" "}
                  <span className="pill">{owner?.subjects.length}</span>
                </h2>
                {admin && owner?.active && current?.active && (
                  <button
                    className="btn go"
                    onClick={() => setConnect(!connect)}
                  >
                    {connect ? "Cancel" : "Connect subject"}
                  </button>
                )}
              </div>
              {connect && (
                <Modal
                  title="Connect subject"
                  onClose={() => setConnect(false)}
                >
                  <p className="muted">
                    Connect to {owner?.name}. All sections of this class use
                    these subjects.
                  </p>
                  <ResourceState
                    loading={catalogue.loading}
                    error={catalogue.error}
                    retry={catalogue.reload}
                  />
                  <RecordForm
                    path={"/academics/units/" + owner?.id + "/subjects"}
                    fields={[
                      {
                        name: "subjectId",
                        label: "Subject",
                        options: (catalogue.data ?? [])
                          .filter(
                            (s) =>
                              !owner?.subjects.some(
                                (a) => a.subject.id === s.id,
                              ),
                          )
                          .map((s) => ({
                            value: s.id,
                            label: s.name + (s.code ? " · " + s.code : ""),
                          })),
                      },
                    ]}
                    label="Connect subject"
                    onSaved={() => {
                      setConnect(false);
                      setNotice(
                        "Subject connected to the class and its sections.",
                      );
                      units.reload();
                    }}
                  />
                  <p className="muted small">
                    Need a new subject?{" "}
                    <Link href="/subjects">
                      Manage the subject catalogue
                    </Link>
                    , then return here to connect it.
                  </p>
                </Modal>
              )}
              <div className="shead">
                <input
                  aria-label="Search connected subjects"
                  placeholder="Search subject or code…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
                <button onClick={units.reload}>Refresh</button>
              </div>
              {rows.length ? (
                <div className="tablewrap">
                  <table className="t">
                    <thead>
                      <tr>
                        <th>Subject</th>
                        <th>Code</th>
                        <th>Status</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map(({ subject }) => (
                        <tr key={subject.id}>
                          <td>
                            <Link
                             
                              href={
                                "/academics/" + id + "/subjects/" + subject.id
                              }
                            >
                              {subject.name}
                            </Link>
                          </td>
                          <td>{subject.code ?? "—"}</td>
                          <td>
                            <Badge>Connected</Badge>
                          </td>
                          <td>
                            <Link
                              className="btn"
                              href={
                                "/academics/" + id + "/subjects/" + subject.id
                              }
                            >
                              Open subject →
                            </Link>
                            {admin && (
                              <RecordActions
                                entity="subjects"
                                id={subject.id}
                                name={subject.name}
                                fields={[
                                  { name: "name", label: "Subject name" },
                                  {
                                    name: "code",
                                    label: "Code",
                                    optional: true,
                                  },
                                ]}
                                initial={{
                                  name: subject.name,
                                  code: subject.code ?? "",
                                }}
                                onSaved={() => {
                                  units.reload();
                                  catalogue.reload();
                                }}
                                deletePath={
                                  "/management/classes/" +
                                  owner?.id +
                                  "/subjects/" +
                                  subject.id
                                }
                                deleteLabel="Disconnect"
                                description="Disconnect this subject from the class and its sections? The subject remains in the catalogue."
                              />
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <Empty
                  title={
                    search ? "No matching subjects" : "No connected subjects"
                  }
                  description="An administrator can connect subjects to this class. They will also appear in its sections."
                />
              )}
            </section>
          </>
        ))}
    </>
  );
}
