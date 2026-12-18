import type { Config } from 'tailwindcss'

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}', '../Shared/ui/src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        surface: {
          DEFAULT: '#0a0a0a',
          2: '#111111',
        },
        border: {
          DEFAULT: '#1f1f1f',
          2: '#2a2a2a',
        },
      },
      fontFamily: {
        sans: ['Geist', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['Geist Mono', 'ui-monospace', 'Courier New', 'monospace'],
      },
      letterSpacing: {
        brand: '0.25em',
      },
    },
  },
} satisfies Config
