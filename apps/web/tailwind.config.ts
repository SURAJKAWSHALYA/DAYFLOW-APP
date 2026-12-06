import type { Config } from 'tailwindcss';

const config: Config = {
  darkMode: 'class',
  content: [
    './src/pages/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      colors: {
        df: {
          bg: 'var(--df-bg)',
          sidebar: 'var(--df-sidebar)',
          card: 'var(--df-card)',
          primary: 'var(--df-primary)',
          secondary: 'var(--df-secondary)',
          text: 'var(--df-text)',
          muted: 'var(--df-muted)',
          warning: 'var(--df-warning)',
          error: 'var(--df-error)',
          border: 'var(--df-border)',
        },
      },
    },
  },
  plugins: [],
};

export default config;
