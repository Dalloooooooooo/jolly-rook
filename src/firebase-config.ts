// Configurazione del progetto Firebase (accesso con Google e salvataggio delle impostazioni).
// Questi valori NON sono segreti: identificano il progetto. Chi può leggere e scrivere
// lo decidono le regole di Firestore (ogni utente vede solo il proprio documento).
// Finché è null, il pulsante "Accedi con Google" non compare.
import type { FirebaseOptions } from 'firebase/app';

export const FIREBASE_CONFIG: FirebaseOptions | null = null;
