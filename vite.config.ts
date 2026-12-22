/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { vaultPlugin } from './server/vaultPlugin.ts'

const API = 'http://127.0.0.1:8000'

export default defineConfig({
  plugins: [react(), vaultPlugin()],
  server: {
    host: '127.0.0.1',
    port: 5199,
    strictPort: true,
    proxy: {
      // Must come before '/v1' so the WebSocket feed is proxied as a socket.
      '/v1/agents/events': { target: 'ws://127.0.0.1:8000', ws: true },
      '/v1': API,
      '/api': API,
      '/health': API,
      // Ollama itself: model load status, and releasing the graphics card for games.
      '/ollama': { target: 'http://127.0.0.1:11434', rewrite: (path) => path.replace(/^\/ollama/, '') },
    },
  },
  build: { rollupOptions: { input: { main: 'index.html', overlay: 'overlay.html' } } },
  test: {
    environment: 'jsdom',
    setupFiles: './src/test/setup.ts',
  },
})
