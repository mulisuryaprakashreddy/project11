import { ConnectedSubjects } from "@/components/connected-subjects";
import { Fresh } from "@/components/fresh";
export const instant = false;
export default function Page() {
  return (
    <Fresh>
      <ConnectedSubjects />
    </Fresh>
  );
}
