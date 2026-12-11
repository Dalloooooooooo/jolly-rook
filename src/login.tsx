// Pagina di accesso con Google. È separata dall'app perché l'app è "isolata" (COOP/COEP,
// serve a Stockfish multi-thread) e una pagina isolata non può ricevere la risposta del popup di Google.
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ArrowLeft, LoaderCircle } from 'lucide-react';
import '@fontsource-variable/inter';
import '@fontsource-variable/fraunces';
import './styles.css';
import { FIREBASE_CONFIG } from './firebase-config';
import { LOGIN_FLAG } from './cloud';
import { Logo } from './icons';

const BACK = './#/impostazioni';

function GoogleG() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}

function Login() {
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [auth, setAuth] = useState<import('firebase/auth').Auth | null>(null);
  const [authM, setAuthM] = useState<typeof import('firebase/auth') | null>(null);

  useEffect(() => {
    if (!FIREBASE_CONFIG) return;
    (async () => {
      const [{ initializeApp }, m] = await Promise.all([import('firebase/app'), import('firebase/auth')]);
      const a = m.getAuth(initializeApp(FIREBASE_CONFIG!));
      setAuth(a);
      setAuthM(m);
      // ritorno da un accesso fatto con il reindirizzamento (se il popup era bloccato)
      try {
        const r = await m.getRedirectResult(a);
        if (r?.user) done();
      } catch (e) {
        setMsg(errore(e));
      }
    })();
  }, []);

  function done() {
    localStorage.setItem(LOGIN_FLAG, '1');
    window.location.replace(BACK);
  }
  function errore(e: unknown) {
    const code = (e as { code?: string }).code ?? '';
    if (code.includes('popup-closed') || code.includes('cancelled')) return 'Accesso annullato.';
    if (code.includes('unauthorized-domain')) return 'Questo indirizzo non è autorizzato nel progetto Firebase (Authentication → Impostazioni → Domini autorizzati).';
    if (code.includes('network')) return 'Nessuna connessione: riprova quando sei online.';
    return `Accesso non riuscito (${code || (e as Error).message}).`;
  }
  async function accedi() {
    if (!auth || !authM) return;
    setBusy(true);
    setMsg('');
    const provider = new authM.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    try {
      await authM.signInWithPopup(auth, provider);
      done();
    } catch (e) {
      const code = (e as { code?: string }).code ?? '';
      if (code.includes('popup-blocked') || code.includes('operation-not-supported')) {
        await authM.signInWithRedirect(auth, provider);
        return;
      }
      setMsg(errore(e));
      setBusy(false);
    }
  }

  return (
    <div className="login-page">
      <div className="card login-card">
        <Logo big />
        <h2>Accedi</h2>
        <p className="muted small">
          Con l'account Google ritrovi impostazioni e nomi utente di chess.com e lichess su tutti i tuoi dispositivi.
        </p>
        {!FIREBASE_CONFIG ? (
          <p className="small err">L'accesso non è ancora configurato.</p>
        ) : (
          <button className="btn google" onClick={accedi} disabled={busy || !auth}>
            {busy || !auth ? <LoaderCircle size={18} className="spin" /> : <GoogleG />} Continua con Google
          </button>
        )}
        {msg && <p className="small err">{msg}</p>}
        <a className="small login-back" href={BACK}><ArrowLeft size={14} /> Torna all'app</a>
      </div>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<Login />);
