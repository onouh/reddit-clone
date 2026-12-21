/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  darkMode: ['selector', '[data-theme="dark"]'],
  theme: {
    extend: {
      screens: {
        nav: '1200px',
      },
      colors: {
        'bg-page': 'var(--bg-page)',
        'bg-weak': 'var(--bg-weak)',
        'bg-pill': 'var(--bg-pill)',
        'bg-hover': 'var(--bg-hover)',
        'bg-selected': 'var(--bg-selected)',
        'bg-modal': 'var(--bg-modal)',
        'border-default': 'var(--border-default)',
        'border-weak': 'var(--border-weak)',
        'text-strong': 'var(--text-strong)',
        'text-default': 'var(--text-default)',
        'text-weak': 'var(--text-weak)',
        'brand-orange': 'var(--brand-orange)',
        'brand-cta': 'var(--brand-cta)',
        'brand-cta-hover': 'var(--brand-cta-hover)',
        'vote-up': 'var(--vote-up)',
        'vote-down': 'var(--vote-down)',
        'link-blue': 'var(--link-blue)',
        'btn-primary-bg': 'var(--btn-primary-bg)',
        'btn-primary-text': 'var(--btn-primary-text)',
        'mod-green': 'var(--mod-green)',
        'op-blue': 'var(--op-blue)',
      },
      fontFamily: {
        sans: [
          'Inter',
          '-apple-system',
          'BlinkMacSystemFont',
          '"Segoe UI"',
          'Roboto',
          '"Helvetica Neue"',
          'Arial',
          'sans-serif',
        ],
      },
      boxShadow: {
        popover: 'var(--shadow-popover)',
        modal: 'var(--shadow-modal)',
        drawer: 'var(--shadow-drawer)',
      },
    },
  },
  plugins: [],
};
