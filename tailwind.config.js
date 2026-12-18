/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{vue,js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        zinc: {
          50: "#f6f7f1",
          100: "#ebede3",
          200: "#dce0d1",
          300: "#c3c8b8",
          400: "#a5ad99",
          500: "#89937e",
          600: "#677362",
          700: "#4c5748",
          800: "#363e32",
          900: "#282e25",
          950: "#171b14",
        },
      },
    },
  },
  plugins: [],
};
