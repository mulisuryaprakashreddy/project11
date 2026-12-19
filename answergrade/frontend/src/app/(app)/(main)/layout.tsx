import type { ReactNode } from "react";
import { TopBar } from "@/components/top-bar";

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <>
      <TopBar />
      <main>{children}</main>
    </>
  );
}
