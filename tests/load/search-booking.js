// k6 load test (Prompt 23): 500 concurrent users searching, opening profiles, checking slots and booking.
// Run against STAGING only, never production:
//   k6 run -e API=https://staging-api.healconnect.et -e CLIENT_EMAIL=load@example.com -e CLIENT_PASSWORD=... tests/load/search-booking.js
// Booking uses one test client; most bookings fail with 409 (slot taken) under load, which is the expected safe outcome.
import http from "k6/http";
import { check, group, sleep } from "k6";
import { Rate, Trend } from "k6/metrics";

const API = __ENV.API || "http://localhost:4000";
const slotConflicts = new Rate("slot_conflicts");
const searchTime = new Trend("search_ms", true);

export const options = {
  scenarios: {
    browse: {
      executor: "ramping-vus",
      startVUs: 0,
      stages: [
        { duration: "2m", target: 500 }, // ramp up to 500 concurrent users
        { duration: "5m", target: 500 }, // hold
        { duration: "1m", target: 0 },
      ],
    },
  },
  thresholds: {
    http_req_failed: ["rate<0.01"], // under 1% errors (409 slot conflicts are excluded below)
    "http_req_duration{name:search}": ["p(95)<800"], // search: 95% under 0.8 s
    "http_req_duration{name:slots}": ["p(95)<800"],
    "http_req_duration{name:book}": ["p(95)<1500"],
  },
};

export function setup() {
  if (!__ENV.CLIENT_EMAIL) return { token: null };
  const res = http.post(`${API}/auth/login`, JSON.stringify({ email: __ENV.CLIENT_EMAIL, password: __ENV.CLIENT_PASSWORD }), { headers: { "Content-Type": "application/json" } });
  return { token: res.json("accessToken") };
}

const QUERIES = ["", "anxiety", "depression", "stress", "trauma", "sleep"];
const TYPES = ["", "PSYCHIATRIST", "CLINICAL_PSYCHOLOGIST", "COUNSELOR"];
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const addisDate = (daysAhead) => new Date(Date.now() + 3 * 3600_000 + daysAhead * 86_400_000).toISOString().slice(0, 10);

export default function (data) {
  let pro;
  group("search", () => {
    const res = http.get(`${API}/professionals?q=${pick(QUERIES)}&type=${pick(TYPES)}&pageSize=12`, { tags: { name: "search" } });
    searchTime.add(res.timings.duration);
    check(res, { "search 200": (r) => r.status === 200 });
    const items = res.json("items") || [];
    pro = items.length ? pick(items) : null;
  });
  sleep(1 + Math.random() * 2); // users read the list
  if (!pro) return;

  group("profile and slots", () => {
    check(http.get(`${API}/professionals/${pro.slug}`, { tags: { name: "profile" } }), { "profile 200": (r) => r.status === 200 });
    const slots = http.get(`${API}/professionals/${pro.id}/slots?from=${addisDate(1)}&days=7&durationMinutes=50`, { tags: { name: "slots" } });
    check(slots, { "slots 200": (r) => r.status === 200 });
    // About 1 in 10 users try to book
    if (data.token && Math.random() < 0.1) {
      const day = (slots.json("days") || []).find((d) => d.slots.length);
      if (!day) return;
      const res = http.post(
        `${API}/bookings`,
        JSON.stringify({ professionalId: pro.id, sessionType: "VIDEO", durationMinutes: 50, startsAt: pick(day.slots).startsAt, currency: "ETB" }),
        { headers: { "Content-Type": "application/json", Authorization: `Bearer ${data.token}` }, tags: { name: "book" }, responseCallback: http.expectedStatuses(201, 400, 409) },
      );
      slotConflicts.add(res.status === 409);
      check(res, { "book 201 or safe refusal": (r) => [201, 400, 409].includes(r.status) });
    }
  });
  sleep(2 + Math.random() * 3);
}
