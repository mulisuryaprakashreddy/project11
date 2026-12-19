import { Directory } from "@/components/directory";
import { Fresh } from "@/components/fresh";
// This page is gated by the browser session and does not render during prefetch.
export const instant = false;

export default function Page() {
  return (
    <Fresh>
      <Directory
        title="Subjects"
        description="Keep your curriculum organized across examinations."
        path="/subjects"
        adminOnly
        columns={[
          { key: "name", label: "Subject" },
          { key: "code", label: "Subject code" },
        ]}
        fields={[
          { name: "name", label: "Subject name" },
          { name: "code", label: "Subject code", optional: true },
        ]}
      />
    </Fresh>
  );
}
