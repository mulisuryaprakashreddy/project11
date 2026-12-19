import { AcademicStructure } from "@/components/academic-structure";
import { Fresh } from "@/components/fresh";
// This page is gated by the browser session and does not render during prefetch.
export const instant = false;

export default function Page() {
  return (
    <Fresh>
      <AcademicStructure />
    </Fresh>
  );
}
