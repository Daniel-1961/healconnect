// Prompt 23: every route is checked. Without a login, only deliberately public routes may answer.
// Client tokens must never reach admin, agent, facility, sponsor or professional routes.
import type { Express } from "express";
import { beforeAll, describe, expect, it } from "vitest";
import { app, createClient, request, resetDb } from "./helpers";

interface Route {
  method: string;
  path: string;
}

/** Walk the Express router stack and list every route. */
function listRoutes(a: Express): Route[] {
  const out: Route[] = [];
  const walk = (stack: unknown[]) => {
    for (const layer of stack as {
      route?: { path: string; methods: Record<string, boolean> };
      handle?: { stack?: unknown[] };
    }[]) {
      if (layer.route)
        for (const m of Object.keys(layer.route.methods)) out.push({ method: m, path: layer.route.path });
      else if (layer.handle?.stack) walk(layer.handle.stack);
    }
  };
  // Express 4 keeps the router on _router (app.router throws a deprecation error)
  const router = (a as unknown as { _router: { stack: unknown[] } })._router;
  walk(router.stack);
  return out;
}

// Routes that are public on purpose (FR-04 discovery, auth, webhooks with their own signature checks, health).
const PUBLIC = [
  /^\/health/,
  /^\/auth\//,
  /^\/professionals/,
  /^\/specializations/,
  /^\/languages/,
  /^\/crisis-lines$/,
  /^\/public-settings$/, // call center number, crisis settings
  /^\/photos\//, // photos of approved professionals only (public profiles)
  /^\/matching$/, // FR-15: trying the matching flow needs no account
  /^\/facilities/,
  /^\/self-help\/articles/,
  /^\/sponsored-programs$/,
  /^\/verify\/prescriptions\//,
  /^\/files\//, // signed, expiring tokens
  /^\/payments\/webhook\//, // signature checked
  /^\/payments\/chapa\/transfer-approval$/, // Chapa asks before each transfer; signature and payout checked
  /^\/payments\/mock\//, // dev mock checkout only
  /^\/voice\/webhook$/, // signature checked
  /^\/features$/,
  /^\/matching\/questions$/,
  /^\/dev\//, // development helpers, disabled in production
  /^\/org-invites\//, // manager invitation links: the token is the key
  /^\/organizations(\/[^/]+(\/(slots|reviews))?)?$/, // list, public page, free times and reviews; booking needs a client login
];
const isPublic = (r: Route) => PUBLIC.some((re) => re.test(r.path));
const fill = (p: string) =>
  p.replace(/:([a-zA-Z]+)/g, (_m, name: string) =>
    /id$/i.test(name) ? "00000000-0000-4000-8000-000000000000" : "x",
  );
const send = (r: Route, auth?: string) => {
  const req = (request() as unknown as Record<string, (u: string) => import("supertest").Test>)[r.method]!(
    fill(r.path),
  );
  if (auth) req.set("Authorization", auth);
  return ["post", "put", "patch"].includes(r.method) ? req.send({}) : req;
};

const STAFF_ONLY = [
  /^\/admin\//,
  /^\/agent\//,
  /^\/facility\//,
  /^\/sponsor\//,
  /^\/sponsorship-applications/,
];

let routes: Route[] = [];
beforeAll(async () => {
  await resetDb();
  routes = listRoutes(app);
});

describe("route permission matrix (Prompt 23)", () => {
  it("finds the routes", () => {
    expect(routes.length).toBeGreaterThan(120);
  });

  it("every non-public route refuses requests without a login", async () => {
    const leaks: string[] = [];
    for (const r of routes.filter((x) => !isPublic(x))) {
      const res = await send(r);
      if (res.status !== 401) leaks.push(`${r.method.toUpperCase()} ${r.path} -> ${res.status}`);
    }
    expect(leaks).toEqual([]);
  });

  it("client tokens never reach staff, facility or sponsor routes", async () => {
    const c = await createClient();
    const leaks: string[] = [];
    for (const r of routes.filter((x) => STAFF_ONLY.some((re) => re.test(x.path)))) {
      const res = await send(r, c.auth);
      if (res.status !== 403) leaks.push(`${r.method.toUpperCase()} ${r.path} -> ${res.status}`);
    }
    expect(leaks).toEqual([]);
  });

  it("client tokens never reach professional or organization-owner routes", async () => {
    const c = await createClient();
    const leaks: string[] = [];
    for (const r of routes.filter((x) => /^\/(pro|org)(\/|$)/.test(x.path))) {
      const res = await send(r, c.auth);
      if (![403, 404].includes(res.status))
        leaks.push(`${r.method.toUpperCase()} ${r.path} -> ${res.status}`);
    }
    expect(leaks).toEqual([]);
  });
});

describe("development helpers", () => {
  it("are not registered unless DEV_TOOLS is on (tests run with it off)", async () => {
    await request().get("/dev/sms/last").query({ to: "+251911000000" }).expect(404);
  });
});
