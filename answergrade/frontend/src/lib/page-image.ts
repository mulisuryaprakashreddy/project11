// Page images need the auth header, so an <img> cannot point at the API.
// Each image is fetched once with the bearer token and kept as an object URL.
import { API_URL, clearSession, session } from "./api";

export type PageImage = { url: string; width: number; height: number };

const pending = new Map<string, Promise<PageImage>>();
const ready = new Map<string, PageImage>();

async function size(blob: Blob, url: string) {
  if (typeof createImageBitmap === "function") {
    try {
      const bmp = await createImageBitmap(blob);
      const out = { width: bmp.width, height: bmp.height };
      bmp.close();
      return out;
    } catch {
      /* fall through to an <img> */
    }
  }
  return new Promise<{ width: number; height: number }>((resolve, reject) => {
    const img = new Image();
    img.onload = () =>
      resolve({ width: img.naturalWidth, height: img.naturalHeight });
    img.onerror = () => reject(new Error("The page image could not be read."));
    img.src = url;
  });
}

async function fetchPage(path: string): Promise<PageImage> {
  let response: Response;
  const token = session()?.accessToken;
  try {
    response = await fetch(API_URL + path, {
      headers: { Authorization: `Bearer ${token ?? ""}` },
    });
  } catch {
    throw new Error("Cannot reach the server to load the page image.");
  }
  // only the sign-in this request was sent with is ended (see api.ts)
  if (response.status === 401 && session()?.accessToken === token)
    clearSession();
  if (!response.ok)
    throw new Error(`The page image could not be loaded (${response.status}).`);
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  try {
    const page = { url, ...(await size(blob, url)) };
    ready.set(path, page);
    return page;
  } catch (e) {
    URL.revokeObjectURL(url);
    throw e;
  }
}

export const cachedPage = (path: string) => ready.get(path);

export function loadPage(path: string): Promise<PageImage> {
  let p = pending.get(path);
  if (!p) {
    p = fetchPage(path);
    pending.set(path, p);
    // a failed load may be tried again later
    p.catch(() => pending.delete(path));
  }
  return p;
}

/** Forget every image under a path, for example after the papers were uploaded again. */
export function forgetPages(prefix: string) {
  for (const key of [...pending.keys()]) {
    if (!key.startsWith(prefix)) continue;
    pending.delete(key);
    const page = ready.get(key);
    if (page) URL.revokeObjectURL(page.url);
    ready.delete(key);
  }
}
