// Small fetch-based API client used by web, admin and mobile.
// Access token lives in memory; refresh token is an httpOnly cookie (web) or secure storage (mobile).
import type { ApiErrorBody } from "./types";

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

export interface ApiClientOptions {
  baseUrl: string;
  getAccessToken: () => string | null;
  setAccessToken: (token: string | null) => void;
  onUnauthorized?: () => void;
  getLanguage?: () => string;
  /** Mobile: send the refresh token in the body because there are no cookies. */
  getRefreshToken?: () => Promise<string | null>;
  /** Mobile: refresh tokens rotate; save the new one in secure storage. */
  setRefreshToken?: (token: string | null) => Promise<void>;
  /** Mobile: "mobile" makes the API return refresh tokens in the body. */
  client?: "web" | "mobile";
}

/** Ordinary requests give up after this long (not uploads). */
export const REQUEST_TIMEOUT_MS = 30_000;

export type RestoreResult = "ok" | "signed-out" | "unreachable";

type Query = Record<string, string | number | boolean | undefined | null | string[]>;

export function createApiClient(opts: ApiClientOptions) {
  let refreshing: Promise<RestoreResult> | null = null;

  /** Boolean form, for retrying a request after a 401. */
  async function refresh(): Promise<boolean> {
    return (await restore()) === "ok";
  }

  /**
   * Get a new access token from the refresh token. "signed-out" when the server says no; "unreachable" for
   * a network failure, a timeout or a server error, so a screen can offer Try again instead of the login
   * page (WEB-20).
   */
  async function restore(): Promise<RestoreResult> {
    if (!refreshing) {
      refreshing = (async () => {
        try {
          const refreshToken = opts.getRefreshToken ? await opts.getRefreshToken() : null;
          const res = await fetch(`${opts.baseUrl}/auth/refresh`, {
            method: "POST",
            credentials: "include",
            headers: {
              "Content-Type": "application/json",
              ...(opts.client === "mobile" ? { "X-Client": "mobile" } : {}),
            },
            body: JSON.stringify(refreshToken ? { refreshToken } : {}),
          });
          if (!res.ok) return res.status >= 500 || res.status === 429 ? "unreachable" : "signed-out";
          const data = (await res.json()) as { accessToken: string; refreshToken?: string };
          opts.setAccessToken(data.accessToken);
          if (data.refreshToken && opts.setRefreshToken) await opts.setRefreshToken(data.refreshToken);
          return "ok";
        } catch {
          return "unreachable";
        } finally {
          setTimeout(() => (refreshing = null), 0);
        }
      })();
    }
    return refreshing;
  }

  function buildUrl(path: string, query?: Query): string {
    const url = `${opts.baseUrl}${path}`;
    if (!query) return url;
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(query)) {
      if (v === undefined || v === null || v === "") continue;
      params.set(k, Array.isArray(v) ? v.join(",") : String(v));
    }
    const qs = params.toString();
    return qs ? `${url}?${qs}` : url;
  }

  async function request<T>(
    method: string,
    path: string,
    body?: unknown,
    query?: Query,
    retry = true,
    asBlob = false,
  ): Promise<T> {
    const headers: Record<string, string> = {};
    const token = opts.getAccessToken();
    if (token) headers.Authorization = `Bearer ${token}`;
    if (opts.getLanguage) headers["Accept-Language"] = opts.getLanguage();
    if (opts.client === "mobile") headers["X-Client"] = "mobile";
    const isForm = typeof FormData !== "undefined" && body instanceof FormData;
    if (body !== undefined && !isForm) headers["Content-Type"] = "application/json";

    const res = await fetch(buildUrl(path, query), {
      method,
      headers,
      credentials: "include",
      body: body === undefined ? undefined : isForm ? (body as FormData) : JSON.stringify(body),
      // A stalled request must end, so screens can show "Try again" (SAF-02). Uploads may take longer on 3G.
      signal:
        !isForm && typeof AbortSignal !== "undefined" && "timeout" in AbortSignal
          ? AbortSignal.timeout(REQUEST_TIMEOUT_MS)
          : undefined,
    });

    if (res.status === 401 && retry && !path.startsWith("/auth/")) {
      const r = await restore();
      if (r === "ok") return request<T>(method, path, body, query, false, asBlob);
      // Only a real "no" ends the session; a network hiccup during the refresh keeps it
      if (r === "signed-out") {
        opts.setAccessToken(null);
        opts.onUnauthorized?.();
      }
    }
    if (res.status === 204) return undefined as T;
    if (asBlob && res.ok) return (await res.blob()) as T;
    const text = await res.text();
    const data: unknown = text ? JSON.parse(text) : undefined;
    if (!res.ok) {
      const err = (data as ApiErrorBody | undefined)?.error;
      throw new ApiError(
        res.status,
        err?.code ?? "UNKNOWN",
        err?.message ?? "Something went wrong",
        err?.details,
      );
    }
    return data as T;
  }

  return {
    get: <T>(path: string, query?: Query) => request<T>("GET", path, undefined, query),
    post: <T>(path: string, body?: unknown) => request<T>("POST", path, body ?? {}),
    put: <T>(path: string, body?: unknown) => request<T>("PUT", path, body ?? {}),
    patch: <T>(path: string, body?: unknown) => request<T>("PATCH", path, body ?? {}),
    delete: <T>(path: string) => request<T>("DELETE", path),
    upload: <T>(path: string, form: FormData) => request<T>("POST", path, form),
    /** A file (CSV export and the like) with the same sign-in renewal and errors as other requests (ADM-14) */
    download: (path: string, query?: Query) => request<Blob>("GET", path, undefined, query, true, true),
    refresh,
    restore,
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;
