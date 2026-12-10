import { useEffect, useState } from 'react';
import { Lightbulb, PartyPopper } from 'lucide-react';
import { ClsIcon } from '../icons';
import { Chess } from 'chess.js';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, scheduleNext, type MistakeRec } from '../db';
import { getEngine } from '../engine';
import { CLS_INFO, figurine, formatLine, scoreText, TAG_NOME, tryMove, uciLineToSan, winFor } from '../chessutil';
import { arrow, Bars, Board, go, playSound, soundFor, useSettings, type DrawShape } from '../ui';

type St = 'try' | 'checking' | 'ok' | 'alt' | 'ko' | 'fail';

export default function Training() {
  const settings = useSettings();
  const now = Date.now();
  const due = useLiveQuery(() => db.mistakes.where('due').belowOrEqual(Date.now()).sortBy('due'), [], []);
  const all = useLiveQuery(() => db.mistakes.toArray(), [], []);
  const [cur, setCur] = useState<MistakeRec | null>(null);
  const [fen, setFen] = useState('');
  const [st, setSt] = useState<St>('try');
  const [msg, setMsg] = useState('');
  const [tries, setTries] = useState(0);
  const [shapes, setShapes] = useState<DrawShape[]>([]);
  const [lastMove, setLastMove] = useState<[string, string] | null>(null);
  const [extra, setExtra] = useState(false);

  useEffect(() => {
    if (!cur && due && due.length) load(due[0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [due?.length]);

  function load(m: MistakeRec) {
    setCur(m);
    setFen(m.fen);
    setSt('try');
    setTries(0);
    setShapes([]);
    setLastMove(null);
    setMsg(`Contro ${m.opponent} qui hai giocato ${figurine(m.played)} (${CLS_INFO[m.cls].nome.toLowerCase()}). Trova la mossa migliore.`);
  }

  async function finishCard(ok: boolean) {
    if (!cur) return;
    await db.mistakes.update(cur.id!, scheduleNext(cur, ok));
  }

  async function onMove(uci: string) {
    if (!cur || (st !== 'try' && st !== 'ko')) return;
    const c = new Chess(cur.fen);
    const mv = tryMove(c, uci);
    if (!mv) return;
    setFen(c.fen());
    setLastMove([mv.from, mv.to]);
    playSound(soundFor(mv.san) as 'move', settings.sound);
    if (uci === cur.best) {
      setSt('ok');
      playSound('ok', settings.sound);
      setMsg(`Esatto! ${figurine(mv.san)}.`);
      if (tries === 0) await finishCard(true);
      else await finishCard(false);
      return;
    }
    setSt('checking');
    setMsg('Controllo la tua mossa…');
    const eng = getEngine('analisi');
    const [before, after] = [await eng.analyse(cur.fen, { depth: 13 }), await eng.analyse(c.fen(), { depth: 13 })];
    const wb = before[0] ? winFor(before[0].score, cur.color) : 50;
    const wa = after[0] ? winFor(after[0].score, cur.color) : 0;
    if (wb - wa < 4) {
      setSt('alt');
      playSound('ok', settings.sound);
      setMsg(`Buona anche ${figurine(mv.san)}: tiene la posizione (${after[0] ? scoreText(after[0].score) : ''}). Il motore preferiva ${figurine(cur.bestSan)}.`);
      await finishCard(tries === 0);
      return;
    }
    const t = tries + 1;
    setTries(t);
    playSound('ko', settings.sound);
    if (t >= 2) {
      setSt('fail');
      setShapes([arrow(cur.best, 'green')]);
      setFen(cur.fen);
      setLastMove(null);
      setMsg(`${figurine(mv.san)} non va (${after[0] ? scoreText(after[0].score) : ''}). La soluzione è ${figurine(cur.bestSan)}.`);
      await finishCard(false);
    } else {
      setSt('ko');
      setTimeout(() => {
        setFen(cur.fen);
        setLastMove(null);
      }, 700);
      setMsg(`${figurine(mv.san)} non basta (${after[0] ? scoreText(after[0].score) : ''}). Hai un altro tentativo.`);
    }
  }

  function nextCard() {
    const rest = (due ?? []).filter((m) => m.id !== cur?.id);
    if (rest.length) load(rest[0]);
    else setCur(null);
  }
  async function practiceAhead() {
    const m = await db.mistakes.orderBy('due').first();
    if (m) {
      setExtra(true);
      load(m);
    }
  }

  const tagCount: Record<string, number> = {};
  for (const m of all ?? []) for (const t of m.tags) tagCount[t] = (tagCount[t] || 0) + 1;
  const mastered = (all ?? []).filter((m) => m.interval >= 16).length;
  const orientation = cur?.color === 'b' ? 'black' : 'white';
  const done = st === 'ok' || st === 'alt' || st === 'fail';

  return (
    <div className="play-layout">
      <div className="board-col">
        <div className="board-row">
          <Board fen={fen || '8/8/8/8/8/8/8/8 w - - 0 1'} orientation={orientation} movable={cur && (st === 'try' || st === 'ko') ? orientation : null} lastMove={lastMove} shapes={shapes} onMove={onMove} />
        </div>
      </div>
      <aside className="panel">
        <div className="panel-head">
          <div>
            <b>Impara dai tuoi errori</b>
            <div className="muted small">
              {due?.length ?? 0} da ripassare oggi · {all?.length ?? 0} in totale · {mastered} imparati
            </div>
          </div>
        </div>
        <p className="muted small">
          Ogni errore grave delle tue partite analizzate diventa un esercizio. Se lo risolvi torna fra 1, 3, 7, 16… giorni; se sbagli ritorna presto.
        </p>

        {cur ? (
          <div className={`movecard retry ${st}`}>
            <div className="mc-title">
              <ClsIcon cls={cur.cls} />
              Gioca il {cur.color === 'w' ? 'Bianco' : 'Nero'}
            </div>
            <p>{msg}</p>
            {done && (
              <>
                <p className="muted small">{cur.explain}</p>
                <p className="muted small">Linea: {formatLine(cur.fen, uciLineToSan(cur.fen, cur.pv, 6))}</p>
                <div className="row gap">
                  <button className="btn primary" onClick={nextCard}>Prossimo ▶</button>
                  <button className="btn" onClick={() => go(`#/revisione/${cur.gameId}?ply=${cur.ply}`)}>Vedi nella partita</button>
                </div>
              </>
            )}
            {st === 'ko' && (
              <button className="btn ghost" onClick={() => (setShapes([{ orig: cur.best.slice(0, 2) as never, brush: 'green' }]))}><Lightbulb size={16} /> Indizio</button>
            )}
          </div>
        ) : (
          <div className="card center">
            <div className="big-icon"><PartyPopper size={44} strokeWidth={1.6} /></div>
            <b>{all?.length ? 'Nessun errore da ripassare adesso' : 'Ancora nessun errore salvato'}</b>
            <p className="muted small">
              {all?.length
                ? `Prossimo ripasso: ${new Date(Math.min(...(all ?? []).map((m) => m.due))).toLocaleString('it-IT', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}.`
                : 'Gioca contro il computer o importa le tue partite da chess.com: dopo l’analisi i tuoi errori finiscono qui.'}
            </p>
            <div className="row gap center">
              {(all?.length ?? 0) > 0 && <button className="btn" onClick={practiceAhead}>Ripassa in anticipo</button>}
              <button className="btn primary" onClick={() => go('#/partite')}>Le mie partite</button>
            </div>
          </div>
        )}
        {extra && !cur && <div className="muted small">Ripasso extra completato.</div>}

        {Object.keys(tagCount).length > 0 && (
          <div className="card">
            <b>Che tipo di errori sono</b>
            <Bars
              items={Object.entries(tagCount)
                .filter(([t]) => TAG_NOME[t])
                .sort((a, b) => b[1] - a[1])
                .map(([t, n]) => ({ label: TAG_NOME[t], value: n, max: Math.max(...Object.values(tagCount)), color: '#ffa459', text: String(n) }))}
            />
          </div>
        )}
        <div className="muted tiny">Aggiornato alle {new Date(now).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}</div>
      </aside>
    </div>
  );
}
