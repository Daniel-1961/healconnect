// HealConnect Tailwind preset (Prompt 0 design rules, Prompt 3 tokens).
// Colors come from CSS variables in src/styles.css so dark mode is one class switch.
/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: "class",
  theme: {
    extend: {
      colors: {
        navy: { DEFAULT: "rgb(var(--hc-navy) / <alpha-value>)" },
        teal: {
          DEFAULT: "rgb(var(--hc-teal) / <alpha-value>)",
          dark: "rgb(var(--hc-teal-dark) / <alpha-value>)",
          soft: "rgb(var(--hc-teal-soft) / <alpha-value>)",
        },
        surface: "rgb(var(--hc-surface) / <alpha-value>)",
        page: "rgb(var(--hc-page) / <alpha-value>)",
        ink: {
          DEFAULT: "rgb(var(--hc-ink) / <alpha-value>)",
          muted: "rgb(var(--hc-ink-muted) / <alpha-value>)",
        },
        line: {
          DEFAULT: "rgb(var(--hc-line) / <alpha-value>)",
          strong: "rgb(var(--hc-line-strong) / <alpha-value>)",
        },
        danger: {
          DEFAULT: "rgb(var(--hc-danger) / <alpha-value>)",
          soft: "rgb(var(--hc-danger-soft) / <alpha-value>)",
        },
        success: "rgb(var(--hc-success) / <alpha-value>)",
        warning: "rgb(var(--hc-warning) / <alpha-value>)",
        rating: "rgb(var(--hc-rating) / <alpha-value>)",
        "on-teal": "rgb(var(--hc-on-teal) / <alpha-value>)",
        "on-danger": "rgb(var(--hc-on-danger) / <alpha-value>)",
        inverse: {
          DEFAULT: "rgb(var(--hc-inverse) / <alpha-value>)",
          fg: "rgb(var(--hc-on-inverse) / <alpha-value>)",
        },
        scrim: "rgb(var(--hc-scrim) / <alpha-value>)",
      },
      fontFamily: {
        sans: ["Inter", "Noto Sans Ethiopic", "system-ui", "-apple-system", "Segoe UI", "Roboto", "sans-serif"],
      },
      fontSize: {
        base: ["1rem", { lineHeight: "1.5" }],
      },
      borderRadius: {
        card: "12px",
        control: "10px", // buttons, inputs, selects
      },
      opacity: {
        disabled: "0.5", // one disabled look for every control
      },
      boxShadow: {
        soft: "0 1px 2px rgb(15 42 68 / 0.04), 0 4px 16px rgb(15 42 68 / 0.06)",
        lift: "0 2px 4px rgb(15 42 68 / 0.06), 0 12px 32px rgb(15 42 68 / 0.10)",
      },
      minHeight: { touch: "44px" },
      minWidth: { touch: "44px" },
      keyframes: {
        breathe: { "0%, 100%": { transform: "scale(0.8)" }, "50%": { transform: "scale(1.15)" } },
        "fade-in": { from: { opacity: "0", transform: "translateY(4px)" }, to: { opacity: "1", transform: "none" } },
      },
      animation: {
        breathe: "breathe 8s ease-in-out infinite",
        "fade-in": "fade-in 200ms ease-out",
      },
    },
  },
  plugins: [],
};
