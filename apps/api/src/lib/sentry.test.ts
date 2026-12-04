import type { ErrorEvent } from "@sentry/node";
import { describe, expect, it } from "vitest";
import { scrub, scrubEvent } from "./sentry";

describe("Sentry scrubbing (Prompt 25)", () => {
  it("never sends bodies, cookies, auth headers, query strings or sensitive fields", () => {
    const ev = scrubEvent({
      type: undefined,
      request: {
        url: "https://api/bookings/1?token=abc",
        data: { clientNote: "panic attacks" },
        cookies: { hc_rt: "x" },
        query_string: "token=abc",
        headers: { authorization: "Bearer x", cookie: "hc_rt=x", "user-agent": "UA" },
      },
      user: { id: "u1", email: "a@b.et", ip_address: "1.2.3.4" },
      extra: { booking: { id: "b1", clientNote: "panic", amount: 1000 }, phone: "+2519" },
    } as ErrorEvent)!;
    const text = JSON.stringify(ev);
    for (const secret of ["panic", "Bearer", "hc_rt", "token=abc", "a@b.et", "1.2.3.4", "+2519"])
      expect(text).not.toContain(secret);
    expect(ev.request!.url).toBe("https://api/bookings/1");
    expect(ev.user).toEqual({ id: "u1" });
    expect((ev.extra!.booking as { id: string }).id).toBe("b1");
  });

  it("scrubs nested arrays too", () => {
    expect(scrub({ list: [{ items: ["drug"], ok: 1 }] })).toEqual({ list: [{ items: "[scrubbed]", ok: 1 }] });
  });
});
