import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath, URL } from 'node:url';

export default defineConfig({
  plugins: [vue(), tailwindcss()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) }
  },
  server: {
    host: '0.0.0.0',
    port: 5173,
    // Modules préparés au démarrage : sinon la première page attend environ 30 s sur un partage VirtualBox.
    warmup: { clientFiles: ['./src/main.ts', './src/views/**/*.vue'] },
    watch: { ignored: ['**/dist/**', '**/assets/images/**'] },
    headers: {
      'Cache-Control': 'no-store'
    },
    proxy: {
      '/api/v1': {
        target: process.env.VITE_API_PROXY_TARGET || 'http://localhost:8080',
        changeOrigin: true
      }
    }
  }
});
