import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

// COOP/COEP servono a Stockfish multi-thread (SharedArrayBuffer).
// La pagina di accesso (login.html) resta senza isolamento: il popup di Google deve poterle rispondere.
const isolamento: Plugin = {
  name: 'isolamento',
  configureServer(s) {
    s.middlewares.use((req, res, next) => {
      if (!req.url?.includes('login.html')) {
        res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
        res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
      }
      next();
    });
  },
  configurePreviewServer(s) {
    s.middlewares.use((req, res, next) => {
      if (!req.url?.includes('login.html')) {
        res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
        res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
      }
      next();
    });
  },
};

export default defineConfig({
  base: './',
  plugins: [react(), isolamento],
  build: { rollupOptions: { input: { main: 'index.html', login: 'login.html' } } },
  server: { port: 5180, strictPort: true, host: '127.0.0.1' },
  preview: { port: 5181, strictPort: true, host: '127.0.0.1' },
});
