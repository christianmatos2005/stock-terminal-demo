import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

// Behind a sign-in, such as a private Codespaces port, iPads cannot fetch the home
// screen icon and show a letter instead. Inside the page, it needs no fetching.
const homeScreenIcon = {
  name: 'home-screen-icon',
  transformIndexHtml: () => [{
    tag: 'link',
    attrs: {
      rel: 'apple-touch-icon',
      href: `data:image/png;base64,${readFileSync(new URL('public/icon-180.png', import.meta.url), 'base64')}`,
    },
    injectTo: 'head',
  }],
};

export default defineConfig(({ mode }) => {
  // PORT only: nothing else in .env is read here, so no key can reach the browser.
  const { PORT = '3001' } = loadEnv(mode, '..', 'PORT');
  const standalone = { 'web-demo': './src/api.demo.js', 'web-snapshot': './src/api.snapshot.js' }[mode];
  return {
    plugins: [react(), !standalone && homeScreenIcon],
    // These builds run without a server: swap the API for simulated or saved data.
    ...(standalone && {
      resolve: { alias: [{ find: /^\.\/api\.js$|^\.\.\/api\.js$/, replacement: fileURLToPath(new URL(standalone, import.meta.url)) }] },
      build: { outDir: `dist-${mode}`, assetsInlineLimit: 1e6 },
      publicDir: false,
    }),
    server: { proxy: { '/api': `http://127.0.0.1:${PORT || 3001}` } },
  };
});
