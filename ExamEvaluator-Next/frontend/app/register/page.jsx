"use client";
import { useState } from "react";
import { TeacherForm } from "../TeacherForm";
export default function Register() {
  const [teacher, setTeacher] = useState(null);
  return (
    <main className="registration">
      <div className="logo">
        <i />
        Paperbench
      </div>
      <section className="panel">
        <div className="eyebrow">Teacher registration</div>
        {teacher ? (
          <>
            <h1>Account created</h1>
            <p role="status">
              Sign in with the username <strong>{teacher.username}</strong> and
              your new password.
            </p>
          </>
        ) : (
          <>
            <h1>Create your account</h1>
            <TeacherForm onSuccess={setTeacher} />
          </>
        )}
        <a className="accountLink" href="/">
          Back to sign in
        </a>
      </section>
    </main>
  );
}
