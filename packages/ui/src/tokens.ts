// Design tokens as plain values, for React Native (apps/mobile) and charts. Matches styles.css.
export const colors = {
  navy: "#0F2A44",
  teal: "#1B7F79",
  tealDark: "#14635E",
  tealSoft: "#EAF4F3",
  surface: "#FFFFFF",
  page: "#F7FAFA",
  ink: "#0F2A44",
  inkMuted: "#5B6770",
  line: "#DDE6E8",
  danger: "#BE2626",
  dangerSoft: "#FDECEC",
  success: "#127040",
  warning: "#8A5300",
  lineStrong: "#86929A",
  rating: "#F5A623",
  onTeal: "#FFFFFF",
  onDanger: "#FFFFFF",
  inverse: "#0F2A44",
  onInverse: "#FFFFFF",
  scrim: "#0F2A44",
} as const;

/** Dark theme, same keys (matches the .dark block in styles.css). */
export const darkColors: { [K in keyof typeof colors]: string } = {
  navy: "#E2ECF5",
  teal: "#4DB6AC",
  tealDark: "#80D0C8",
  tealSoft: "#142C30",
  surface: "#16212C",
  page: "#0D161F",
  ink: "#E6EEF3",
  inkMuted: "#A0AFBA",
  line: "#2D3C48",
  danger: "#F87171",
  dangerSoft: "#3C1818",
  success: "#4ADE80",
  warning: "#FBBF24",
  lineStrong: "#6B7A86",
  rating: "#FBBF24",
  onTeal: "#0D161F",
  onDanger: "#0D161F",
  inverse: "#080E14",
  onInverse: "#FFFFFF",
  scrim: "#000000",
};

export const radius = { card: 12, control: 10, pill: 999 } as const;
export const spacing = { xs: 4, sm: 8, md: 16, lg: 24, xl: 32, xxl: 48 } as const;
export const typography = {
  fontLatin: "Inter",
  fontEthiopic: "Noto Sans Ethiopic",
  baseSize: 16,
  lineHeight: 1.5,
} as const;
export const touchTarget = 44;
