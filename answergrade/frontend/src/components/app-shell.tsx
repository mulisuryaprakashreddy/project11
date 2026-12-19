"use client";
import { useRouter } from "next/navigation";
import {
  createContext,
  useContext,
  useEffect,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { api, session } from "@/lib/api";
import type { Session, User } from "@/lib/types";

const UserContext = createContext<User | null>(null);
export const useUser = () => useContext(UserContext);

const subscribe = (callback: () => void) => {
  window.addEventListener("answergrade.session", callback);
  return () => window.removeEventListener("answergrade.session", callback);
};
const getSnapshot = () => sessionStorage.getItem("answergrade.session");

/** Every screen behind the sign-in: without a session the browser goes to /login. */
export function AppShell({ children }: { children: ReactNode }) {
  const raw = useSyncExternalStore(subscribe, getSnapshot, () => null);
  let saved: Session | null = null;
  try {
    const value = JSON.parse(raw ?? "null");
    if (value?.accessToken && ["ADMIN", "TEACHER"].includes(value?.user?.role))
      saved = value;
  } catch {}
  const user = saved?.user ?? null;
  const token = saved?.accessToken;
  const router = useRouter();
  // Sign-in returns no name, so ask once per sign-in and keep it with the session for the top bar.
  useEffect(() => {
    if (!token) return;
    let active = true;
    api<User>("/auth/me").then(
      (me) => {
        const now = session();
        // signed out, or signed in as someone else, while the answer was on its way
        if (!active || now?.accessToken !== token || now.user.id !== me.id)
          return;
        if (now.user.name === me.name && now.user.email === me.email) return;
        sessionStorage.setItem(
          "answergrade.session",
          JSON.stringify({
            ...now,
            user: { ...now.user, name: me.name, email: me.email },
          }),
        );
        window.dispatchEvent(new Event("answergrade.session"));
      },
      // the bar shows the email instead; a 401 has already cleared the session
      () => {},
    );
    return () => {
      active = false;
    };
  }, [token]);
  // ask the browser itself: during hydration `raw` is still the empty server value
  useEffect(() => {
    if (!session()) router.replace("/login");
  }, [raw, router]);
  if (!user)
    return (
      <main className="muted" role="status">
        Opening Answer Evaluator…
      </main>
    );
  return <UserContext.Provider value={user}>{children}</UserContext.Provider>;
}
