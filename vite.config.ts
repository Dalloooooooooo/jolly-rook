import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// COOP/COEP servono a Stockfish multi-thread (SharedArrayBuffer)
const isolamento = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
};

export default defineConfig({
  base: './',
  plugins: [react()],
  server: { port: 5180, strictPort: true, host: '127.0.0.1', headers: isolamento },
  preview: { port: 5181, strictPort: true, host: '127.0.0.1', headers: isolamento },
});
