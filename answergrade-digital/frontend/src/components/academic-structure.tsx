"use client";
import { Modal } from "./modal";
import Link from "next/link";
import { useState } from "react";
import { useResource } from "@/hooks/use-resource";
import { api } from "@/lib/api";
import { labels, type AcademicUnit, type AcademicYear } from "@/lib/academics";
import { useUser } from "./app-shell";
import { Heading, Badge, Empty, ResourceState } from "./ui";
import { RecordForm } from "./record-form";
import { AcademicTree } from "./academic-tree";
export function AcademicStructure({ id }: { id?: string }) {
  const units = useResource<AcademicUnit[]>("/academics/units");
  const years = useResource<AcademicYear[]>("/academics/years");
  const admin = useUser()?.role === "ADMIN";
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const current = units.data?.find((u) => u.id === id);
  const all = units.data ?? [];
  const ancestors: AcademicUnit[] = [];
  let ancestor = current;
  const seen = new Set<string>();
  while (ancestor && !seen.has(ancestor.id)) {
    seen.add(ancestor.id);
    ancestors.unshift(ancestor);
    ancestor = all.find((u) => u.id === ancestor?.parentId);
  }
  const saved = () => {
    setEditing(false);
    setNotice("Academic structure saved.");
    units.reload();
  };
  async function toggle() {
    if (!current) return;
    setBusy(true);
    setError("");
    try {
      await api("/academics/units/" + current.id, "PATCH", {
        active: !current.active,
      });
      saved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Heading
        title="Academic structure"
        description="Universities, campuses and colleges, departments, programmes, classes and sections in one directory."
        action={
          // academic years are the admin's; a class added by a teacher gets the current year
          admin && (
            <Link className="btn go" href="/academics/years">
              Academic years →
            </Link>
          )
        }
      />
      <nav className="crumbs" aria-label="Academic hierarchy">
        <Link href="/academics">All universities, campuses &amp; colleges</Link>
        {ancestors.map((u) => (
          <span key={u.id}>
            {" "}
            / <Link href={"/academics/" + u.id}>{u.name}</Link>
          </span>
        ))}
      </nav>
      <ResourceState
        loading={units.loading}
        error={units.error}
        retry={units.reload}
      />
      <ResourceState
        loading={years.loading}
        error={years.error}
        retry={years.reload}
      />
      {notice && (
        <p className="note ok" role="status">
          {notice}
        </p>
      )}
      {error && (
        <p className="note bad" role="alert">
          {error}
        </p>
      )}
      {id && !current && !units.loading && !units.error ? (
        <Empty
          title="Academic unit not found"
          description="Return to the academic directory to choose an existing branch."
        />
      ) : (
        <>
          {current && (
            <section className="card pad shead">
              <div>
                <p className="cap">
                  {labels[current.kind]} · {current.code}
                </p>
                <h2>{current.name}</h2>
                <p className="muted">
                  {current.academicYear?.name}
                  {current.semesterNumber
                    ? " · Semester " + current.semesterNumber
                    : ""}
                </p>
                <Badge>{current.active ? "Active" : "Inactive"}</Badge>
              </div>
              {admin && (
                <div className="row">
                  <button onClick={() => setEditing(!editing)}>
                    {editing ? "Cancel" : "Rename"}
                  </button>
                  <button disabled={busy} onClick={toggle}>
                    {current.active ? "Deactivate" : "Activate"}
                  </button>
                </div>
              )}
            </section>
          )}
          {editing && current && (
            <Modal title="Edit academic unit" onClose={() => setEditing(false)}>
              <RecordForm
                path={"/academics/units/" + current.id}
                method="PATCH"
                initial={{ name: current.name }}
                fields={[{ name: "name", label: "Name" }]}
                onSaved={saved}
              />
            </Modal>
          )}
          {!units.loading && !units.error && (
            <AcademicTree
              units={all}
              years={years.data ?? []}
              admin={admin}
              rootId={id}
              onSaved={saved}
            />
          )}
          {(current?.kind === "CLASS" || current?.kind === "SECTION") && (
            <section className="card pad">
              <div className="shead">
                <div>
                  <h2>Connected subjects</h2>
                  <p className="muted">
                    {current.kind === "SECTION"
                      ? "View the subjects connected to this section’s class."
                      : "Connect subjects and open their workspace inside this class."}
                  </p>
                </div>
                <Link
                  className="btn go"
                  href={"/academics/" + current.id + "/subjects"}
                >
                  Open subjects →
                </Link>
              </div>
            </section>
          )}
        </>
      )}
    </>
  );
}
