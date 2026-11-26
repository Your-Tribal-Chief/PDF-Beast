/** @type {import('tailwindcss').Config} */
const v = (name) => `rgb(var(--${name}) / <alpha-value>)`;
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  darkMode: ["class"],
  theme: {
    extend: {
      fontFamily: { sans: ['"IBM Plex Sans"', "system-ui", "sans-serif"] },
      colors: {
        bg: v("bg"),
        panel: v("panel"),
        sunk: v("sunk"),
        line: v("line"),
        ink: v("ink"),
        muted: v("muted"),
        accent: v("accent"),
        "accent-ink": v("accent-ink"),
        mark: v("mark"),
        danger: v("danger"),
        ok: v("ok"),
      },
      borderRadius: { card: "10px" },
    },
  },
  plugins: [],
};
