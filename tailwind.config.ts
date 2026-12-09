import type { Config } from 'tailwindcss';

export default {
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        // "Mavericks Utsav 2026" retro synthwave palette
        night: { 950: '#0b0220', 900: '#140433', 800: '#22074f', 700: '#33106e' },
        neon: { pink: '#ff2a6d', orange: '#ff8a00', yellow: '#ffd319', cyan: '#05d9e8', purple: '#a239ff' },
        paper: { DEFAULT: '#fff4e0', dark: '#f3dfbd' },
        brand: { 50: '#fff4e0', 100: '#ffe3b8', 500: '#ff8a00', 600: '#ff2a6d', 700: '#e0115f', 800: '#9d0b4a', 900: '#140433' },
      },
      fontFamily: {
        display: ['Monoton', 'Bungee', 'system-ui', 'sans-serif'],
        head: ['Bungee', 'system-ui', 'sans-serif'],
        mono: ['"Space Mono"', 'ui-monospace', 'Menlo', 'monospace'],
      },
    },
  },
  plugins: [],
} satisfies Config;
