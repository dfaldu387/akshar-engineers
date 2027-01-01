import { fileURLToPath, URL } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

const API_TARGET = process.env.VITE_API_PROXY ?? 'http://localhost:4000';

// https://vite.dev/config/  (defineConfig from vitest/config also accepts the `test` block)
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  server: {
    // `npm run dev` picks a free port and passes it on; see scripts/dev.mjs.
    port: Number(process.env.WEB_PORT) || 5173,
    strictPort: true,
    // Same-origin in development: cookies (SameSite=Strict) work without CORS.
    proxy: {
      '/api': { target: API_TARGET, changeOrigin: false },
      '/uploads': { target: API_TARGET, changeOrigin: false },
    },
  },
  build: {
    sourcemap: false,
    // Browsers built into televisions are years behind, and /tv has to run there.
    target: ['es2019', 'chrome76', 'safari13.1', 'firefox78'],
    rollupOptions: {
      output: {
        // Split heavy, rarely-changing vendors so they cache independently of app code.
        manualChunks(id: string) {
          if (!id.includes('node_modules')) return undefined;
          if (/[\\/](recharts|d3-|victory-vendor|internmap|decimal\.js-light)/.test(id)) return 'charts';
          if (/[\\/](react-dom|react|react-router|react-router-dom|scheduler|@tanstack)[\\/]/.test(id))
            return 'react-vendor';
          if (/[\\/]@radix-ui[\\/]/.test(id)) return 'radix';
          return undefined;
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['src/test/setup.ts'],
    css: false,
  },
});
