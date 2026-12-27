import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => {
  // PORT only: nothing else in .env is read here, so no key can reach the browser.
  const { PORT = '3001' } = loadEnv(mode, '..', 'PORT');
  const standalone = { 'web-demo': './src/api.demo.js', 'web-snapshot': './src/api.snapshot.js' }[mode];
  return {
    plugins: [react()],
    // These builds run without a server: swap the API for simulated or saved data.
    ...(standalone && {
      resolve: { alias: [{ find: /^\.\/api\.js$|^\.\.\/api\.js$/, replacement: fileURLToPath(new URL(standalone, import.meta.url)) }] },
      build: { outDir: `dist-${mode}`, assetsInlineLimit: 1e6 },
      publicDir: false,
    }),
    server: { proxy: { '/api': `http://127.0.0.1:${PORT || 3001}` } },
  };
});
