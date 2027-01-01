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
    // Tunnel ngrok (profil « ngrok » de docker-compose) : Vite refuse sinon les hôtes inconnus.
    allowedHosts: ['.ngrok-free.app', '.ngrok-free.dev', '.ngrok.app'],
    // Modules préparés au démarrage : sinon la première page attend environ 30 s sur un partage VirtualBox.
    warmup: { clientFiles: ['./src/main.ts', './src/views/**/*.vue'] },
    watch: { ignored: ['**/dist/**', '**/assets/images/**'] },
    headers: {
      'Cache-Control': 'no-store'
    },
    proxy: {
      '/api/v1': {
        target: process.env.VITE_API_PROXY_TARGET || 'http://localhost:8080',
        // Host conservé : la gateway reconnaît ainsi la même origine, en local comme via ngrok.
        changeOrigin: false
      }
    }
  }
});
