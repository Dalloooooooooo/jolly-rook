// Account Google (Firebase): salva nel cloud impostazioni e nomi utente, così li ritrovi
// su tutti i dispositivi. L'accesso vero e proprio avviene in login.html, una pagina
// senza isolamento COOP (il popup di Google ha bisogno di parlare con la pagina che lo apre).
// Qui la sessione viene solo letta dall'IndexedDB del browser.
import { useEffect, useState } from 'react';
import { FIREBASE_CONFIG } from './firebase-config';
import { getSettings, saveSettings, type Settings } from './db';

export const cloudConfigured = !!FIREBASE_CONFIG;
export const LOGIN_FLAG = 'therooook-login';

/** impostazioni che seguono l'account (le scelte sull'AI restano del singolo dispositivo) */
const SYNC_KEYS = ['chesscomUser', 'lichessUser', 'depth', 'boardTheme', 'sound', 'coach', 'showEvalInPlay', 'autoAnalyze'] as const;
type SyncSettings = Pick<Settings, (typeof SYNC_KEYS)[number]>;

export interface CloudState {
  phase: 'off' | 'carico' | 'dentro' | 'fuori' | 'errore';
  name?: string;
  email?: string;
  photo?: string;
  syncedAt?: number;
  error?: string;
}
let state: CloudState = { phase: 'off' };
const subs = new Set<(s: CloudState) => void>();
function set(p: Partial<CloudState>) {
  state = { ...state, ...p };
  subs.forEach((f) => f(state));
}
export function useCloud(): CloudState {
  const [s, setS] = useState(state);
  useEffect(() => {
    subs.add(setS);
    setS(state);
    return () => void subs.delete(setS);
  }, []);
  return s;
}

type Mods = {
  auth: import('firebase/auth').Auth;
  authM: typeof import('firebase/auth');
  db: import('firebase/firestore').Firestore;
  fs: typeof import('firebase/firestore');
};
let mods: Mods | null = null;
let uid: string | null = null;
let applying = false;
let timer: ReturnType<typeof setTimeout> | undefined;

const pick = (s: Partial<Settings>): Partial<SyncSettings> => {
  const out: Record<string, unknown> = {};
  for (const k of SYNC_KEYS) if (s[k] !== undefined) out[k] = s[k];
  return out as Partial<SyncSettings>;
};

/** avvia il collegamento all'account (solo se in passato hai fatto l'accesso) */
export async function cloudStart(force = false) {
  if (!FIREBASE_CONFIG || mods) return;
  if (!force && !localStorage.getItem(LOGIN_FLAG)) {
    set({ phase: 'fuori' });
    return;
  }
  set({ phase: 'carico' });
  try {
    const [{ initializeApp }, authM, fs] = await Promise.all([import('firebase/app'), import('firebase/auth'), import('firebase/firestore')]);
    const app = initializeApp(FIREBASE_CONFIG);
    // niente popup/redirect qui: la pagina è isolata (COOP/COEP) e non può aprirli
    const auth = authM.initializeAuth(app, { persistence: [authM.indexedDBLocalPersistence, authM.browserLocalPersistence] });
    const db = fs.getFirestore(app);
    mods = { auth, authM, db, fs };
    authM.onAuthStateChanged(auth, async (u) => {
      if (!u) {
        uid = null;
        localStorage.removeItem(LOGIN_FLAG);
        set({ phase: 'fuori', name: undefined, email: undefined, photo: undefined });
        return;
      }
      uid = u.uid;
      set({ phase: 'dentro', name: u.displayName ?? undefined, email: u.email ?? undefined, photo: u.photoURL ?? undefined, error: undefined });
      await pull();
    });
  } catch (e) {
    console.error(e);
    set({ phase: 'errore', error: (e as Error).message });
  }
}

/** al primo accesso su un dispositivo: se l'account ha già impostazioni le usa, altrimenti carica quelle locali */
async function pull() {
  if (!mods || !uid) return;
  const { fs, db } = mods;
  try {
    const snap = await fs.getDoc(fs.doc(db, 'utenti', uid));
    const remote = snap.exists() ? (snap.data().impostazioni as Partial<SyncSettings> | undefined) : undefined;
    if (remote && Object.keys(remote).length) {
      applying = true;
      try {
        await saveSettings(pick(remote));
      } finally {
        applying = false;
      }
    } else await push();
    set({ syncedAt: Date.now(), error: undefined });
  } catch (e) {
    console.error(e);
    set({ error: 'Non riesco a leggere le impostazioni salvate. Riprovo alla prossima modifica.' });
  }
}

async function push() {
  if (!mods || !uid) return;
  const { fs, db } = mods;
  const s = await getSettings();
  await fs.setDoc(fs.doc(db, 'utenti', uid), { impostazioni: pick(s), aggiornato: fs.serverTimestamp() }, { merge: true });
  set({ syncedAt: Date.now(), error: undefined });
}

// ogni modifica alle impostazioni viene salvata anche nell'account (con un piccolo ritardo)
if (typeof window !== 'undefined')
  window.addEventListener('settings-changed', () => {
    if (applying || !uid) return;
    clearTimeout(timer);
    timer = setTimeout(() => push().catch((e) => set({ error: `Salvataggio non riuscito: ${(e as Error).message}` })), 1200);
  });

export async function cloudSignOut() {
  if (!mods) return;
  await mods.authM.signOut(mods.auth);
}

/** apre la pagina di accesso con Google */
export function cloudSignIn() {
  window.location.href = import.meta.env.BASE_URL + 'login.html';
}
