import { PapersScreen } from "@/components/paper/papers-screen";
import { Fresh } from "@/components/fresh";

// Gated by the browser session: nothing to prerender for instant navigation.
export const instant = false;

export default function Page() {
  return (
    <Fresh>
      <PapersScreen />
    </Fresh>
  );
}
