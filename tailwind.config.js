/** @type {import('tailwindcss').Config} */
// Design tokens for the KARVEX Accounts Suite.
// Existing utility classes (rounded-2xl, shadow-lg, text-emerald-600 …) are remapped here so the
// whole app picks up the calmer, denser look from one place.
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    fontFamily: {
      sans: ['Inter', 'ui-sans-serif', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'sans-serif'],
    },
    // Type scale: 12 / 13 / 14 / 16 / 18 / 22
    fontSize: {
      xs: ['12px', '16px'],
      sm: ['13px', '20px'],
      base: ['14px', '20px'],
      lg: ['16px', '24px'],
      xl: ['18px', '26px'],
      '2xl': ['22px', '28px'],
      '3xl': ['26px', '32px'],
    },
    // Small, consistent corners (6–8px)
    borderRadius: {
      none: '0',
      sm: '4px',
      DEFAULT: '6px',
      md: '6px',
      lg: '6px',
      xl: '8px',
      '2xl': '8px',
      '3xl': '8px',
      full: '9999px',
    },
    // Almost no shadow: surfaces are separated by 1px borders instead
    boxShadow: {
      sm: 'none',
      DEFAULT: 'none',
      md: '0 1px 2px rgba(15, 23, 42, 0.06)',
      lg: '0 4px 12px rgba(15, 23, 42, 0.10)',
      xl: '0 8px 24px rgba(15, 23, 42, 0.12)',
      '2xl': '0 8px 24px rgba(15, 23, 42, 0.12)',
      inner: 'none',
      none: 'none',
    },
    extend: {
      colors: {
        // Single restrained brand colour: deep navy
        brand: {
          50: '#eef3f9',
          100: '#dbe5f1',
          200: '#bccfe4',
          300: '#92b0d1',
          400: '#5f88b8',
          500: '#2f5f99',
          600: '#1f4e8c',
          700: '#193f72',
          800: '#143258',
          900: '#0f2540',
        },
        // Semantic colours only: green = positive/paid, red = negative/overdue, amber = pending/low
        emerald: {
          50: '#f0f8f3',
          100: '#d9eee1',
          200: '#b4dcc3',
          300: '#82c29b',
          400: '#4fa370',
          500: '#2f8a55',
          600: '#1f7a46',
          700: '#17663a',
          800: '#145230',
          900: '#10432a',
        },
      },
    },
  },
  plugins: [],
};
