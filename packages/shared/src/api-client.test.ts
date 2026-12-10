import { afterEach, describe, expect, it, vi } from "vitest";
import { createApiClient } from "./api-client";

const client = (onUnauthorized = vi.fn()) => {
  let token: string | null = "old";
  const api = createApiClient({
    baseUrl: "http://api.test",
    getAccessToken: () => token,
    setAccessToken: (t) => (token = t),
    onUnauthorized,
  });
  return { api, onUnauthorized, token: () => token };
};
const reply = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status });

afterEach(() => vi.unstubAllGlobals());

describe("restore (WEB-20)", () => {
  it("is ok and stores the new token when the server agrees", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply(200, { accessToken: "new" })));
    const c = client();
    expect(await c.api.restore()).toBe("ok");
    expect(c.token()).toBe("new");
  });

  it("is signed-out when the server refuses", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply(401, { error: { code: "UNAUTHORIZED" } })));
    expect(await client().api.restore()).toBe("signed-out");
  });

  it("is unreachable on a network failure or a server error, not signed out", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    expect(await client().api.restore()).toBe("unreachable");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply(503)));
    expect(await client().api.restore()).toBe("unreachable");
  });
});

describe("a 401 during a request", () => {
  it("ends the session only when the refresh is refused", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(reply(401, { error: { code: "UNAUTHORIZED" } }))
        .mockResolvedValueOnce(reply(401)),
    );
    const c = client();
    await expect(c.api.get("/me")).rejects.toMatchObject({ status: 401 });
    expect(c.onUnauthorized).toHaveBeenCalledOnce();
    expect(c.token()).toBeNull();
  });

  it("keeps the session when the refresh could not reach the server", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(reply(401, { error: { code: "UNAUTHORIZED" } }))
        .mockRejectedValueOnce(new TypeError("Failed to fetch")),
    );
    const c = client();
    await expect(c.api.get("/me")).rejects.toMatchObject({ status: 401 });
    expect(c.onUnauthorized).not.toHaveBeenCalled();
    expect(c.token()).toBe("old");
  });
});

describe("download (ADM-14)", () => {
  it("returns the file and renews the sign-in once on a 401", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(reply(401, { error: { code: "UNAUTHORIZED" } }))
        .mockResolvedValueOnce(reply(200, { accessToken: "new" }))
        .mockResolvedValueOnce(new Response("a,b\n1,2", { status: 200 })),
    );
    const c = client();
    const blob = await c.api.download("/admin/payments/export.csv", { status: "SUCCESSFUL" });
    expect(await blob.text()).toBe("a,b\n1,2");
    expect(c.token()).toBe("new");
  });

  it("throws the server's error instead of saving it as a file", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reply(403, { error: { code: "FORBIDDEN" } })));
    await expect(client().api.download("/x")).rejects.toMatchObject({ status: 403, code: "FORBIDDEN" });
  });
});
