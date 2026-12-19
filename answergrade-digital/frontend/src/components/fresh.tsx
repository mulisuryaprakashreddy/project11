"use client";
import { useRouter } from "next/navigation";
import { Fragment, type ReactNode } from "react";

/**
 * Starts a screen afresh every time the teacher goes to it.
 *
 * Next.js keeps the last few screens alive while they are hidden and shows them again as they were left:
 * a form that was sent stays "Saving…", the wizard still holds the subject created before, a dialog is
 * still open. This app is written the other way round: every screen loads what it shows when it opens.
 * Keying the screen on `bfcacheId` gives that: a new screen for every link, button or redirect that leads
 * to it, and the old one only for the browser's Back and Forward.
 *
 * It has to sit in the page itself: the id belongs to the route segment, and a layout is not made anew
 * when the teacher moves between its pages.
 */
export function Fresh({ children }: { children: ReactNode }) {
  const { bfcacheId } = useRouter();
  return <Fragment key={bfcacheId}>{children}</Fragment>;
}
