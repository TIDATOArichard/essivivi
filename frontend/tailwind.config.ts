import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: "class",
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        brand: {
          50: "#ecfdf5",
          100: "#d1fae5",
          200: "#a7f3d0",
          300: "#6ee7b7",
          400: "#34d399",
          500: "#10b981",
          600: "#067a46",
          700: "#046338",
          800: "#064e3b",
          900: "#022c22",
        },
        malt: {
          50: "#fffbeb",
          100: "#fef3c7",
          300: "#fcd34d",
          400: "#fbbf24",
          500: "#f59e0b",
          600: "#d97706",
          700: "#b45309",
        },
      },
      boxShadow: {
        commercial: "0 4px 24px -2px rgba(15, 23, 42, 0.06)",
        "commercial-lg": "0 14px 40px -6px rgba(15, 23, 42, 0.10)",
      },
      animation: {
        "float-slow": "floatSlow 6s ease-in-out infinite",
        "bubble-rise": "bubbleRise 8s linear infinite",
      },
      keyframes: {
        floatSlow: {
          "0%, 100%": { transform: "translateY(0px)" },
          "50%": { transform: "translateY(-10px)" },
        },
        bubbleRise: {
          "0%": { transform: "translateY(100%) scale(0.6)", opacity: "0" },
          "25%": { opacity: "0.7" },
          "85%": { opacity: "0.5" },
          "100%": { transform: "translateY(-120%) scale(1.2)", opacity: "0" },
        },
      },
    },
  },
  plugins: [],
};

export default config;
