// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { THEME_STORAGE_KEY, readThemePreference, setThemePreference } from "./theme";

afterEach(() => {
  localStorage.clear();
  document.documentElement.classList.remove("dark");
});

describe("theme (DES-03)", () => {
  it("is light by default, whatever the device", () => {
    expect(readThemePreference()).toBe("light");
  });
  it("keeps dark and device choices, and forgets light (the default)", () => {
    setThemePreference("dark");
    expect(readThemePreference()).toBe("dark");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    setThemePreference("system");
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe("system");
    setThemePreference("light");
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBeNull();
    expect(document.documentElement.classList.contains("dark")).toBe(false);
  });
});
