/** Shared palette + fonts; the design tokens themselves live in ./tailwind.css (@layer base). */
export default {
  content: ["./index.html", "./src/**/*.{js,jsx}"],
  theme: {
    extend: {
      colors: {
        brand: { DEFAULT: "#217346", 2: "#10b981" },
        accent: "#f59e0b", danger: "#f43f5e", info: "#2563eb", violet: "#8b5cf6",
      },
      fontFamily: {
        ar: ['"IBM Plex Sans Arabic"', '"Segoe UI Arabic"', '"Noto Kufi Arabic"', "Tahoma", "Arial", "sans-serif"],
        en: ["Inter", '"Segoe UI"', "system-ui", "sans-serif"],
        mono: ['"JetBrains Mono"', '"Cascadia Mono"', "SFMono-Regular", "Consolas", "monospace"],
      },
      borderRadius: { card: "12px", pill: "999px" },
    },
  },
  corePlugins: { preflight: true },
  plugins: [],
};
