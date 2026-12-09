import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// У режимі розробки запити /api перенаправляються на серверну частину.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: { '/api': { target: process.env.API_URL || 'http://localhost:3000', changeOrigin: true } },
  },
});
