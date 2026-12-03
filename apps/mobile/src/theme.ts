// Same calm design as the web (Prompt 0): tokens come from packages/ui.
export { colors, radius, spacing, touchTarget } from "../../../packages/ui/src/tokens";

/** Ethiopic text needs Noto Sans Ethiopic; Latin text uses Inter. */
export const fontFor = (text: string, weight: "regular" | "semibold" = "regular") => {
  const ethiopic = /[ሀ-᎟ⶀ-⷟꬀-꬯]/.test(text);
  if (ethiopic) return weight === "semibold" ? "NotoSansEthiopic_600SemiBold" : "NotoSansEthiopic_400Regular";
  return weight === "semibold" ? "Inter_600SemiBold" : "Inter_400Regular";
};
