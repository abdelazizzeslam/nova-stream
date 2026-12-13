/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  corePlugins: {
    backgroundOpacity: false,
    textOpacity: false,
    borderOpacity: false,
    divideOpacity: false,
    placeholderOpacity: false,
    ringOpacity: false,
  },
  theme: {
    extend: {
      colors: {
        obsidian: {
          950: '#070B14',
          900: '#0B1120',
          800: '#0F172A',
          700: '#1E293B',
        },
        cyanPulse: '#06B6D4',
        indigoPulse: '#6366F1',
      },
      fontFamily: {
        sans: ['Cairo', 'Tajawal', 'system-ui', '-apple-system', 'sans-serif'],
      },
      boxShadow: {
        glow: '0 0 0 3px rgba(6, 182, 212, 0.85), 0 0 28px rgba(6, 182, 212, 0.45)',
        glass: '0 12px 40px rgba(0, 0, 0, 0.45)',
      },
    },
  },
  plugins: [],
};
