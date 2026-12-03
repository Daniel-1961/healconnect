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
  success: "#16804A",
  warning: "#8A5300",
} as const;

export const radius = { card: 12, control: 10, pill: 999 } as const;
export const spacing = { xs: 4, sm: 8, md: 16, lg: 24, xl: 32, xxl: 48 } as const;
export const typography = {
  fontLatin: "Inter",
  fontEthiopic: "Noto Sans Ethiopic",
  baseSize: 16,
  lineHeight: 1.5,
} as const;
export const touchTarget = 44;
