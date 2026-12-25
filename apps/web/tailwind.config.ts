import type { Config } from 'tailwindcss';

// Akshar palette: lavender surfaces, royal purple / electric blue / teal accents.
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    container: { center: true, padding: '1.5rem', screens: { '2xl': '1440px' } },
    extend: {
      colors: {
        border: 'hsl(var(--border))',
        input: 'hsl(var(--input))',
        ring: 'hsl(var(--ring))',
        background: 'hsl(var(--background))',
        foreground: 'hsl(var(--foreground))',
        primary: {
          DEFAULT: 'hsl(var(--primary))',
          foreground: 'hsl(var(--primary-foreground))',
        },
        secondary: {
          DEFAULT: 'hsl(var(--secondary))',
          foreground: 'hsl(var(--secondary-foreground))',
        },
        muted: {
          DEFAULT: 'hsl(var(--muted))',
          foreground: 'hsl(var(--muted-foreground))',
        },
        accent: {
          DEFAULT: 'hsl(var(--accent))',
          foreground: 'hsl(var(--accent-foreground))',
        },
        destructive: {
          DEFAULT: 'hsl(var(--destructive))',
          foreground: 'hsl(var(--destructive-foreground))',
        },
        success: 'hsl(var(--success))',
        warning: 'hsl(var(--warning))',
        card: {
          DEFAULT: 'hsl(var(--card))',
          foreground: 'hsl(var(--card-foreground))',
        },
        popover: {
          DEFAULT: 'hsl(var(--popover))',
          foreground: 'hsl(var(--popover-foreground))',
        },
        sidebar: {
          DEFAULT: 'hsl(var(--sidebar))',
          foreground: 'hsl(var(--sidebar-foreground))',
          muted: 'hsl(var(--sidebar-muted))',
          accent: 'hsl(var(--sidebar-accent))',
        },
      },
      borderRadius: {
        lg: 'var(--radius)',
        md: 'calc(var(--radius) - 2px)',
        sm: 'calc(var(--radius) - 4px)',
      },
      backgroundImage: {
        'brand-gradient': 'linear-gradient(135deg, #6C4CE6 0%, #3478F6 55%, #12B8A6 100%)',
        'sidebar-gradient': 'linear-gradient(180deg, #24134D 0%, #35206B 100%)',
      },
      boxShadow: {
        card: '0 1px 2px 0 rgb(36 19 77 / 0.04), 0 4px 16px -6px rgb(36 19 77 / 0.08)',
        lift: '0 12px 32px -12px rgb(108 76 230 / 0.35)',
        popover: '0 16px 40px -12px rgb(36 19 77 / 0.25), 0 4px 12px -4px rgb(36 19 77 / 0.1)',
      },
      fontFamily: {
        sans: ['"Inter"', 'ui-sans-serif', 'system-ui', 'Segoe UI', 'Roboto', 'sans-serif'],
      },
      keyframes: {
        'fade-in': { from: { opacity: '0', transform: 'translateY(4px)' }, to: { opacity: '1', transform: 'none' } },
        float: { '0%, 100%': { transform: 'translateY(0)' }, '50%': { transform: 'translateY(-10px)' } },
        'nudge-left': { '0%, 100%': { transform: 'translateX(0)' }, '50%': { transform: 'translateX(-2px)' } },
        'nudge-right': { '0%, 100%': { transform: 'translateX(0)' }, '50%': { transform: 'translateX(2px)' } },
        // Keeps the -50% centring translate in every frame, so the dialog never jumps.
        'dialog-in': { from: { opacity: '0', transform: 'translate(-50%, -50%) scale(0.97)' }, to: { opacity: '1', transform: 'translate(-50%, -50%) scale(1)' } },
        'overlay-in': { from: { opacity: '0' }, to: { opacity: '1' } },
      },
      animation: {
        'fade-in': 'fade-in 220ms ease-out',
        float: 'float 6s ease-in-out infinite',
        'nudge-left': 'nudge-left 0.9s ease-in-out infinite',
        'nudge-right': 'nudge-right 0.9s ease-in-out infinite',
        'dialog-in': 'dialog-in 180ms cubic-bezier(0.16, 1, 0.3, 1) both',
        'overlay-in': 'overlay-in 160ms ease-out both',
      },
    },
  },
  plugins: [],
} satisfies Config;
