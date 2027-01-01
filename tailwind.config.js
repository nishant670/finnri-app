/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: 'class',
  // NOTE: Update this to include the paths to all files that contain Nativewind classes.
  content: [
    './App.tsx',
    './app/**/*.{js,jsx,ts,tsx}',
    './components/**/*.{js,jsx,ts,tsx}',
  ],
  presets: [require('nativewind/preset')],
  theme: {
    extend: {
      colors: {
        canvas: '#FAFAFA', // Background (Canvas White)
        charcoal: '#1A1A1A', // Primary text
        sage: '#A3B8A2', // Accent
        soft: '#D9D9D9', // Borders
      },
      borderRadius: {
        card: '16px',
        button: '24px',
      },
      spacing: {
        xs: '8px',
        sm: '12px',
        md: '16px',
        lg: '24px',
      },
      fontFamily: {
        // Bundled; see `Fonts` in constants/theme.ts.
        sans: ['Plus Jakarta Sans', 'System'],
        title: ['Plus Jakarta Sans', 'System'],
        body: ['Plus Jakarta Sans', 'System'],
      },
    },
  },
  plugins: [],
};
