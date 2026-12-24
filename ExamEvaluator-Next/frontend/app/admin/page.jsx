"use client";
import { useEffect, useRef, useState } from "react";
import { accounts, TeacherForm } from "../TeacherForm";
export default function Admin() {
  const [teachers, setTeachers] = useState(null),
    [error, setError] = useState(""),
    [message, setMessage] = useState(""),
    [target, setTarget] = useState(null),
    [busy, setBusy] = useState(false);
  const add = useRef(null),
    remove = useRef(null);
  async function refresh() {
    try {
      setTeachers(await accounts("admin/teachers"));
      setError("");
    } catch (e) {
      setError(e.message);
    }
  }
  useEffect(() => {
    refresh();
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, []);
  async function signOut() {
    try {
      await accounts("logout", "POST", {});
      sessionStorage.removeItem("classroom");
      location.replace("/");
    } catch (e) {
      setError(e.message);
    }
  }
  async function deleteTeacher() {
    setBusy(true);
    try {
      await accounts("admin/teachers/" + target.id, "DELETE");
      setMessage(target.name + " was deleted.");
      await refresh();
    } catch (e) {
      setError(e.message);
    } finally {
      remove.current.close();
      setBusy(false);
    }
  }
  return (
    <>
      <header>
        <div className="logo">
          <i />
          Paperbench
        </div>
        <div className="grow" />
        <button onClick={signOut}>Sign out</button>
      </header>
      <main className="adminPage">
        <div className="eyebrow">Administration</div>
        <div className="bar">
          <h1>Teachers {teachers && <span>{teachers.length}</span>}</h1>
          <button className="primary" onClick={() => add.current.showModal()}>
            Add teacher
          </button>
        </div>
        {error && <p role="alert">{error}</p>}
        <p role="status">{message}</p>
        {!teachers ? (
          <p>Loading teachers…</p>
        ) : teachers.length === 0 ? (
          <p className="panel">No teachers registered yet.</p>
        ) : (
          <div className="listFrame">
            <table>
              <thead>
                <tr>
                  <th>Full name</th>
                  <th>Username</th>
                  <th>Registered</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {teachers.map((t) => (
                  <tr key={t.id}>
                    <td>{t.name}</td>
                    <td>{t.username}</td>
                    <td>
                      {new Date(t.createdAt).toLocaleDateString(undefined, {
                        day: "numeric",
                        month: "short",
                        year: "numeric",
                      })}
                    </td>
                    <td>
                      <button
                        className="danger"
                        aria-label={"Delete " + t.username}
                        onClick={() => {
                          setTarget(t);
                          remove.current.showModal();
                        }}
                      >
                        Delete
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </main>
      <dialog
        className="accountDialog"
        ref={add}
        onClose={(e) => e.currentTarget.querySelector("form").reset()}
      >
        <div className="bar">
          <h2>Add teacher</h2>
          <button onClick={() => add.current.close()}>Cancel</button>
        </div>
        <TeacherForm
          admin
          onSuccess={(t) => {
            add.current.close();
            setMessage(t.name + " was added.");
            refresh();
          }}
        />
      </dialog>
      <dialog className="accountDialog" ref={remove}>
        <h2>Delete teacher?</h2>
        <p>
          <strong>
            {target?.name} ({target?.username})
          </strong>{" "}
          will immediately lose access. Their saved evaluations will remain
          unassigned. This cannot be undone.
        </p>
        <div className="bar">
          <button disabled={busy} onClick={() => remove.current.close()}>
            Cancel
          </button>
          <button disabled={busy} className="danger" onClick={deleteTeacher}>
            Delete teacher
          </button>
        </div>
      </dialog>
    </>
  );
}
