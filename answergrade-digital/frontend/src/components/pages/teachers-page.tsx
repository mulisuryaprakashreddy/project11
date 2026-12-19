"use client";
import { Directory } from "@/components/directory";
import { useUser } from "@/components/app-shell";
import { Empty } from "@/components/ui";
export default function Page() {
  const user = useUser();
  if (user?.role !== "ADMIN")
    return (
      <Empty
        title="Administrator access required"
        description="Teacher management is available to administrators."
      />
    );
  return (
    <Directory
      title="Teachers"
      description="Create and manage teacher accounts before assigning examinations."
      path="/management/teachers"
      adminOnly
      columns={[
        { key: "name", label: "Teacher" },
        { key: "email", label: "Email" },
        { key: "id", label: "Teacher profile ID" },
      ]}
      fields={[
        { name: "name", label: "Full name" },
        { name: "email", label: "Email address", type: "email" },
        {
          name: "password",
          label: "Initial password",
          type: "password",
          hint: "At least 8 characters. Share the credentials privately with the teacher.",
        },
      ]}
    />
  );
}
