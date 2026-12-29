import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
export default defineConfig({
  root: import.meta.dirname, plugins: [react()],
  build: { outDir: 'dist', emptyOutDir: true, assetsInlineLimit: 0 /* la CSP no admite fuentes data: */ },
  server: { port: 5173, proxy: { '/api': 'http://localhost:3000' } },
});
