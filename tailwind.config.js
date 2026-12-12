// BRIN reds and the navy/blue controls from the reference dashboard.
const brinRed = {
  50: '#fff3f3',
  100: '#ffe4e5',
  200: '#f6c8cb',
  300: '#eaa1a7',
  400: '#d66b75',
  500: '#c64552',
  600: '#be1420',
  700: '#aa0f16',
  800: '#920b12',
  900: '#79090f',
  950: '#490609',
};

export default {
  content: [
    "./src/kwitanku/**/*.{js,jsx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Andika', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'Roboto', 'sans-serif'],
        serif: ['Trirong', 'Georgia', 'serif'],
        mono: ['"Source Code Pro Variable"', 'monospace'],
        heading: ['Trirong', 'serif'],
        body: ['Andika', 'sans-serif'],
        code: ['"Source Code Pro Variable"', 'monospace'],
      },
      colors: {
        // Low-glare workspace surfaces; white text and export styling stay unchanged.
        canvas: '#f4f5f7',
        surface: '#fff',
        field: '#f8f9fc',
        paper: '#f3f2ee',
        line: '#dce3ed',
        red: brinRed,
        rose: brinRed,
        blue: {
          50: '#f1f5ff',
          100: '#e3ecfc',
          200: '#c9d9fa',
          300: '#a9c3f2',
          400: '#6f98d7',
          500: '#4471b7',
          600: '#2b57a4',
          700: '#1e3a7b',
          800: '#192f65',
          900: '#19365f',
          950: '#132b4b',
        },
      },
      boxShadow: {
        'glow-red': '0 0 25px -3px rgba(170, 15, 22, 0.12)',
        'glow-blue': '0 0 25px -3px rgba(43, 87, 164, 0.12)',
      }
    },
  },
  plugins: [],
}
