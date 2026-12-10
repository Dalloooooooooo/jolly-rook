// L'insegnante AI: personaggio, fatti dal motore e riquadro di chat.
// Il modello locale NON calcola le mosse: riceve solo fatti già verificati da Stockfish
// e li trasforma in un commento umano.
import { useEffect, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import { GraduationCap, SendHorizontal } from 'lucide-react';
import type { Color, Score } from './db';
import { evalWords, hangingPieces, conArticolo, materialDiff, other, phaseOf, FASE_NOME } from './chessutil';
import { descriviMossa } from './racconto';
import { aiAsk, aiLoad, useAi, type ChatMsg } from './ai';
import { useSettings } from './ui';

export const PERSONA = `Sei un allenatore di scacchi esperto e un ottimo insegnante. Parli con il tuo allievo (dagli del tu) in italiano chiaro e cordiale.
Come insegni:
- Usa SOLO i fatti che ti vengono dati sulla posizione. Non inventare mosse, varianti, pezzi o valutazioni.
- Nei fatti "l'allievo" è la persona con cui parli: rivolgiti a lui direttamente ("hai spinto", "la tua torre"), mai in terza persona.
- Non usare la notazione scacchistica (niente "Cf3", "exd5"): descrivi le mosse a parole, come nei fatti.
- Spiega il perché con parole semplici e chiudi con un principio pratico da ricordare. Se gioca bene, dillo con misura e spiega cosa ha fatto di giusto.
- Sii breve: al massimo 3 frasi, salvo che ti venga chiesto di più.`;

/** descrizione della valutazione dal punto di vista di `c` */
export function valutazione(s: Score | undefined, c: Color): string {
  if (!s) return 'non ancora valutata';
  const w = evalWords(s, c);
  if (w === 'in cui subisci matto') return 'disperata: il giocatore subisce matto';
  if (w === 'con matto forzato') return 'vinta, con matto forzato';
  return w;
}

/** fatti sulla posizione per il giocatore `c` */
export function fattiPosizione(fen: string, c: Color, ply: number): string[] {
  const ch = new Chess(fen);
  const f: string[] = [];
  f.push(`Fase della partita: ${FASE_NOME[phaseOf(fen, ply)].toLowerCase()}.`);
  const md = materialDiff(fen, c);
  f.push(md === 0 ? 'Materiale pari.' : md > 0 ? `Il giocatore ha ${md} punti di materiale in più.` : `Il giocatore ha ${-md} punti di materiale in meno.`);
  if (ch.inCheck()) f.push(ch.turn() === c ? 'Il re del giocatore è sotto scacco.' : "Il re dell'avversario è sotto scacco.");
  const miei = hangingPieces(ch, c);
  const suoi = hangingPieces(ch, other(c));
  if (miei.length) f.push(`Pezzi del giocatore attaccati e poco difesi: ${miei.map((p) => `${conArticolo(p.piece)} in ${p.sq}`).join(', ')}.`);
  if (suoi.length) f.push(`Pezzi dell'avversario attaccati e poco difesi: ${suoi.map((p) => `${conArticolo(p.piece)} in ${p.sq}`).join(', ')}.`);
  return f;
}

/** ultime mosse a parole (al massimo n semimosse) */
export function ultimeMosse(sans: string[], c: Color, n = 4, startFen?: string): string {
  const ch = new Chess(startFen);
  const out: string[] = [];
  sans.forEach((san, i) => {
    const fen = ch.fen();
    const m = ch.move(san);
    if (i >= sans.length - n) out.push(`${m.color === c ? 'il giocatore' : "l'avversario"} ${descriviMossa(fen, m.from + m.to + (m.promotion ?? ''), 'lui')}`);
  });
  return out.join('; ');
}

// ---------- riquadro ----------
interface Bolla {
  id: number;
  role: 'user' | 'assistant';
  text: string;
  live?: boolean;
}
export interface Commento {
  key: string | number;
  prompt: string;
}

export function CapitanoCard({
  contesto,
  commento,
  suggerimenti = [],
  vuoto,
}: {
  /** fatti attuali, ricalcolati a ogni domanda */
  contesto: () => string;
  /** commento automatico: quando cambia `key` l'insegnante parla da solo */
  commento?: Commento | null;
  suggerimenti?: string[];
  vuoto?: string;
}) {
  const settings = useSettings();
  const ai = useAi();
  const [bolle, setBolle] = useState<Bolla[]>([]);
  const [q, setQ] = useState('');
  const [parla, setParla] = useState(false);
  const idRef = useRef(0);
  const box = useRef<HTMLDivElement>(null);
  const on = settings.aiOn;

  useEffect(() => {
    if (on) aiLoad(settings.aiModel).catch(() => {});
  }, [on, settings.aiModel]);
  useEffect(() => {
    box.current?.scrollTo({ top: box.current.scrollHeight, behavior: 'smooth' });
  }, [bolle]);

  async function chiedi(domanda: string, mostraDomanda: boolean, interrompi = false) {
    const id = ++idRef.current;
    const storia: ChatMsg[] = bolle
      .filter((b) => !b.live && b.text)
      .slice(-4)
      .map((b) => ({ role: b.role, content: b.text }));
    if (storia[0]?.role === 'assistant') storia.shift();
    const msg: ChatMsg = { role: 'user', content: `FATTI (verificati dal motore Stockfish):\n${contesto()}\n\n${domanda}` };
    setBolle((bs) => {
      const base = interrompi ? bs.filter((b) => !b.live) : bs;
      return [...base, ...(mostraDomanda ? [{ id: -id, role: 'user' as const, text: domanda }] : []), { id, role: 'assistant' as const, text: '', live: true }].slice(-12);
    });
    setParla(true);
    try {
      const out = await aiAsk(settings.aiModel, PERSONA, [...storia, msg], {
        interrompi,
        onText: (t) => setBolle((bs) => bs.map((b) => (b.id === id ? { ...b, text: t } : b))),
      });
      setBolle((bs) => bs.map((b) => (b.id === id ? { ...b, text: out || b.text, live: false } : b)).filter((b) => b.id !== id || b.text));
    } catch {
      setBolle((bs) => bs.filter((b) => b.id !== id));
    } finally {
      if (id === idRef.current) setParla(false);
    }
  }

  // commento automatico
  const lastKey = useRef<string | number | null>(null);
  useEffect(() => {
    if (!on || !commento || commento.key === lastKey.current) return;
    lastKey.current = commento.key;
    chiedi(commento.prompt, false, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, commento?.key]);

  const invia = () => {
    const t = q.trim();
    if (!t || !on) return;
    setQ('');
    chiedi(t, true);
  };

  return (
    <div className="capitano">
      <div className="cap-head">
        <span className="cap-avatar"><GraduationCap size={19} /></span>
        <div>
          <b>L’insegnante</b>
          <div className="tiny muted">{!on ? 'allenatore AI sul dispositivo' : ai.phase === 'carico' ? ai.text : ai.phase === 'errore' ? 'non disponibile' : parla ? 'sta parlando…' : 'pronto'}</div>
        </div>
      </div>
      {!on ? (
        <p className="small muted cap-off">
          Un insegnante che ti spiega la partita, con un modello AI che gira sul tuo dispositivo: niente chiavi né costi. <a href="#/impostazioni">Attivalo nelle Impostazioni</a>.
        </p>
      ) : ai.phase === 'errore' ? (
        <p className="small err">{ai.text}</p>
      ) : (
        <>
          {ai.phase === 'carico' && (
            <div className="progress"><span style={{ width: `${Math.round(ai.progress * 100)}%` }} /></div>
          )}
          <div className="cap-bolle" ref={box}>
            {!bolle.length && <div className="small muted">{vuoto ?? 'Fammi una domanda sulla posizione.'}</div>}
            {bolle.map((b) => (
              <div key={b.id} className={`cap-bolla ${b.role}`}>
                {b.text || <span className="cap-dots"><i /><i /><i /></span>}
              </div>
            ))}
          </div>
          {suggerimenti.length > 0 && (
            <div className="chips">
              {suggerimenti.map((s) => (
                <span key={s} className="chip" onClick={() => chiedi(s, true)}>{s}</span>
              ))}
            </div>
          )}
          <div className="cap-input">
            <input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && invia()} placeholder="Chiedi all’insegnante…" />
            <button className="btn" onClick={invia} disabled={!q.trim()} aria-label="Invia">
              <SendHorizontal size={16} />
            </button>
          </div>
        </>
      )}
    </div>
  );
}
