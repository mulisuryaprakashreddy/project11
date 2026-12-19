import type { Session } from "./types";
export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}
export const API_URL =
  process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3020/api/v1";
export function session(): Session | null {
  try {
    const value = JSON.parse(
      sessionStorage.getItem("answergrade.session") ?? "null",
    );
    return value?.accessToken &&
      ["ADMIN", "TEACHER"].includes(value?.user?.role)
      ? value
      : null;
  } catch {
    return null;
  }
}
export function clearSession() {
  sessionStorage.removeItem("answergrade.session");
  window.dispatchEvent(new Event("answergrade.session"));
}
export async function api<T>(
  path: string,
  method = "GET",
  body?: unknown,
): Promise<T> {
  let response: Response;
  const token = session()?.accessToken;
  try {
    response = await fetch(`${API_URL}${path}`, {
      method,
      headers: {
        ...(body && !(body instanceof FormData)
          ? { "Content-Type": "application/json" }
          : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      ...(body
        ? { body: body instanceof FormData ? body : JSON.stringify(body) }
        : {}),
      signal: AbortSignal.timeout(body instanceof FormData ? 120000 : 20000),
    });
  } catch {
    throw new Error(
      "Cannot reach the server. Check that the backend is running and try again.",
    );
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    // Only the sign-in this request was sent with is ended: an answer that comes late, after somebody
    // else signed in, must not sign them out.
    if (
      response.status === 401 &&
      path !== "/auth/login" &&
      session()?.accessToken === token
    ) {
      clearSession();
    }
    throw new ApiError(
      Array.isArray(data?.message)
        ? data.message.join(", ")
        : (data?.message ?? `Request failed (${response.status})`),
      response.status,
    );
  }
  return data as T;
}
