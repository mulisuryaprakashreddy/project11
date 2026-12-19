"use client";
import { Modal } from "./modal";
import { RecordActions } from "./record-actions";
import { useState } from "react";
import { useResource } from "@/hooks/use-resource";
import { Heading, Empty, ResourceState } from "./ui";
import { RecordForm, type Field } from "./record-form";
import { useUser } from "./app-shell";
export function Directory({
  title,
  description,
  path,
  columns,
  fields,
  adminOnly = false,
}: {
  title: string;
  description: string;
  path: string;
  columns: { key: string; label: string }[];
  fields: Field[];
  adminOnly?: boolean;
}) {
  const { data, error, loading, reload } =
    useResource<Record<string, string>[]>(path);
  const [search, setSearch] = useState("");
  const [adding, setAdding] = useState(false);
  const [saved, setSaved] = useState(false);
  const user = useUser();
  const allowed = !adminOnly || user?.role === "ADMIN";
  const rows = (data ?? []).filter((row) =>
    columns.some((c) =>
      String(row[c.key] ?? "")
        .toLowerCase()
        .includes(search.toLowerCase()),
    ),
  );
  return (
    <>
      <Heading
        title={title}
        description={description}
        action={
          allowed && (
            <button className="go" onClick={() => setAdding(!adding)}>
              {adding
                ? "Close form"
                : "+ Add " + title.slice(0, -1).toLowerCase()}
            </button>
          )
        }
      />
      <ResourceState loading={loading} error={error} retry={reload} />
      {saved && (
        <p className="note ok" role="status">
          Record saved successfully.
        </p>
      )}
      {adding && (
        <Modal
          title={"Create " + title.slice(0, -1).toLowerCase()}
          onClose={() => setAdding(false)}
        >
          <RecordForm
            fields={fields}
            path={path}
            onSaved={() => {
              setAdding(false);
              setSaved(true);
              reload();
            }}
          />
        </Modal>
      )}
      <section className="card pad">
        <div className="shead">
          <h2>
            All {title.toLowerCase()}{" "}
            <span className="pill">{data?.length ?? "—"}</span>
          </h2>
          <input
            aria-label={"Search " + title}
            placeholder={"Search " + title.toLowerCase() + "…"}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        {rows.length ? (
          <div className="tablewrap">
            <table className="t">
              <thead>
                <tr>
                  {columns.map((c) => (
                    <th key={c.key}>{c.label}</th>
                  ))}
                  {allowed && <th className="actions-column">Actions</th>}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    {columns.map((c) => (
                      <td key={c.key}>{row[c.key] || "—"}</td>
                    ))}
                    {allowed && (
                      <td>
                        <RecordActions
                          entity={path
                            .replace(/^\/management\//, "")
                            .replace(/^\//, "")}
                          id={row.id}
                          name={row.name}
                          fields={fields.filter((f) => f.type !== "password")}
                          initial={row}
                          onSaved={reload}
                        />
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          !loading &&
          !error && (
            <Empty
              title={
                search ? "No matching records" : "Your directory starts here"
              }
              description={
                search
                  ? "Try a different search."
                  : "Add your first record to get started."
              }
            />
          )
        )}
      </section>
    </>
  );
}
