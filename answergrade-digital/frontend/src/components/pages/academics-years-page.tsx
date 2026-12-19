"use client";
import { Modal } from "@/components/modal";
import { RecordActions } from "@/components/record-actions";
import { useState } from "react";
import { useResource } from "@/hooks/use-resource";
import { useUser } from "@/components/app-shell";
import { RecordForm } from "@/components/record-form";
import { Heading, Back, ResourceState, Empty, Badge } from "@/components/ui";
import type { AcademicYear } from "@/lib/academics";
export default function Page() {
  const { data, loading, error, reload } =
    useResource<AcademicYear[]>("/academics/years");
  const [adding, setAdding] = useState(false);
  const admin = useUser()?.role === "ADMIN";
  return (
    <>
      <Back href="/academics">Academic structure</Back>
      <Heading
        title="Academic years"
        description="Define the teaching period used by your classes and semesters."
        action={
          admin && (
            <button className="go" onClick={() => setAdding(!adding)}>
              {adding ? "Cancel" : "+ Add academic year"}
            </button>
          )
        }
      />
      <ResourceState loading={loading} error={error} retry={reload} />
      {adding && (
        <Modal title="Create academic year" onClose={() => setAdding(false)}>
          <RecordForm
            path="/academics/years"
            fields={[
              { name: "name", label: "Academic year name" },
              { name: "startsOn", label: "Start date", type: "date" },
              { name: "endsOn", label: "End date", type: "date" },
            ]}
            onSaved={() => {
              setAdding(false);
              reload();
            }}
          />
        </Modal>
      )}
      <section className="card pad">
        {data?.length ? (
          <div className="tablewrap">
            <table className="t">
              <thead>
                <tr>
                  <th>Academic year</th>
                  <th>Start date</th>
                  <th>End date</th>
                  <th>Status</th>
                  {admin && <th className="actions-column">Actions</th>}
                </tr>
              </thead>
              <tbody>
                {data.map((y) => (
                  <tr key={y.id}>
                    <td>{y.name}</td>
                    <td>{y.startsOn.slice(0, 10)}</td>
                    <td>{y.endsOn.slice(0, 10)}</td>
                    <td>
                      <Badge>{y.active ? "Active" : "Inactive"}</Badge>
                    </td>
                    {admin && (
                      <td>
                        <RecordActions
                          entity="academic-years"
                          id={y.id}
                          name={y.name}
                          fields={[
                            { name: "name", label: "Academic year" },
                            {
                              name: "startsOn",
                              label: "Start date",
                              type: "date",
                            },
                            { name: "endsOn", label: "End date", type: "date" },
                          ]}
                          initial={{
                            name: y.name,
                            startsOn: y.startsOn.slice(0, 10),
                            endsOn: y.endsOn.slice(0, 10),
                          }}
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
              title="Set up your first academic year"
              description="Add the year and its dates before creating classes."
            />
          )
        )}
      </section>
    </>
  );
}
