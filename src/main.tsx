import { createRoot } from 'react-dom/client';
import App from './App';
import '@fontsource-variable/inter';
import '@fontsource-variable/fraunces';
import './styles.css';
import { cloudStart } from './cloud';

// Versione pubblicata (GitHub Pages): il service worker rende l'app installabile, offline
// e "isolata" (serve a Stockfish multi-thread). Al primo avvio ricarica una volta la pagina.
if (import.meta.env.PROD && 'serviceWorker' in navigator && window.isSecureContext) {
  navigator.serviceWorker.register(import.meta.env.BASE_URL + 'sw.js').then(() => {
    if (!window.crossOriginIsolated && !sessionStorage.getItem('sw-reload')) {
      sessionStorage.setItem('sw-reload', '1');
      navigator.serviceWorker.ready.then(() => window.location.reload());
    }
  });
}

cloudStart();

createRoot(document.getElementById('root')!).render(<App />);
