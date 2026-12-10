// File upload with progress (fetch cannot report upload progress). Same rules as the API client: the
// access token goes in the header, a 401 renews it once, and errors come back as ApiError.
import { ApiError } from "@healconnect/shared";
import i18n from "../i18n";
import { API_URL, api, tokenStore } from "./api";

function send(path: string, form: FormData, onProgress?: (percent: number) => void) {
  return new Promise<{ status: number; body: unknown }>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${API_URL}${path}`);
    xhr.withCredentials = true;
    const token = tokenStore.get();
    if (token) xhr.setRequestHeader("Authorization", `Bearer ${token}`);
    xhr.setRequestHeader("Accept-Language", i18n.language);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => {
      let body: unknown;
      try {
        body = xhr.responseText ? JSON.parse(xhr.responseText) : undefined;
      } catch {
        body = undefined;
      }
      resolve({ status: xhr.status, body });
    };
    // Not an ApiError: no answer came back, so screens show the connection message
    xhr.onerror = () => reject(new TypeError("Network error"));
    xhr.ontimeout = () => reject(new TypeError("The upload took too long"));
    xhr.send(form);
  });
}

export async function uploadWithProgress<T>(
  path: string,
  form: FormData,
  onProgress?: (percent: number) => void,
): Promise<T> {
  let r = await send(path, form, onProgress);
  if (r.status === 401 && (await api.refresh())) {
    onProgress?.(0);
    r = await send(path, form, onProgress);
  }
  if (r.status < 200 || r.status >= 300) {
    const err = (r.body as { error?: { code?: string; message?: string; details?: unknown } } | undefined)
      ?.error;
    throw new ApiError(
      r.status,
      err?.code ?? "UNKNOWN",
      err?.message ?? "Something went wrong",
      err?.details,
    );
  }
  return r.body as T;
}
