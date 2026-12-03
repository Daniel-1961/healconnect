// Every key in English must exist in Amharic and Afaan Oromo, with the same {{placeholders}}.
import { describe, expect, it } from "vitest";
import { am, en, om, translate } from "./index";

type Tree = { [k: string]: string | string[] | Tree };
function flatten(t: Tree, prefix = ""): Record<string, string> {
  return Object.entries(t).reduce<Record<string, string>>((acc, [k, v]) => {
    const key = prefix ? `${prefix}.${k}` : k;
    if (typeof v === "string") acc[key] = v;
    else if (Array.isArray(v)) v.forEach((x, i) => (acc[`${key}.${i}`] = x));
    else Object.assign(acc, flatten(v, key));
    return acc;
  }, {});
}
const vars = (s: string) => (s.match(/\{\{\w+\}\}/g) ?? []).sort().join(",");

describe("translations (FR-17)", () => {
  const E = flatten(en as unknown as Tree);
  for (const [name, dict] of [["am", am], ["om", om]] as const) {
    const D = flatten(dict as unknown as Tree);
    it(`${name} has every key, non-empty, with the same placeholders`, () => {
      for (const k of Object.keys(E)) {
        expect(D[k], `${name}:${k}`).toBeTruthy();
        expect(vars(D[k]!), `${name}:${k}`).toBe(vars(E[k]!));
      }
    });
    it(`${name} notification texts stay discreet`, () => {
      const all = Object.entries(D).filter(([k]) => k.startsWith("notify.")).map(([, v]) => v).join(" ");
      expect(all).not.toMatch(/mental|psych|ሥነ-አእምሮ|sammuu/i);
    });
  }
  it("English notification texts stay discreet", () => {
    const all = Object.entries(E).filter(([k]) => k.startsWith("notify.")).map(([, v]) => v).join(" ");
    expect(all).not.toMatch(/mental|psych|therap|depress|anxi/i);
  });
  it("translate() fills variables and falls back to English", () => {
    expect(translate("am", "notify.reminder_1h.body", { time: "3:00" })).toContain("3:00");
    expect(translate("xx", "common.save")).toBe("Save");
  });
});
