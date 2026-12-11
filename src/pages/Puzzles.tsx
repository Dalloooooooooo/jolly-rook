import { useEffect, useRef, useState } from 'react';
import { Crosshair, Flame, Heart, Lightbulb, Shuffle, X, Zap } from 'lucide-react';
import { Chess } from 'chess.js';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, getRating, updateRating } from '../db';
import { pickPuzzle, THEME_GROUPS, themeName, TAG_TO_THEMES, type Puzzle } from '../puzzles';
import { computeProfile } from '../profile';
import { figurine, tryMove } from '../chessutil';
import { Board, go, playSound, soundFor, useInterval, useRoute, useSettings, type DrawShape } from '../ui';

type Mode = 'classifica' | 'rush';
/** vite per puzzle (in Rush: per tutta la partita) */
const VITE = 3;
type Status = 'loading' | 'opp' | 'solve' | 'ko' | 'done' | 'empty';

export default function Puzzles() {
  const route = useRoute();
  const settings = useSettings();
  const rating = useLiveQuery(() => getRating('puzzle'), [], { r: 1200, n: 0 });
  const [mode, setMode] = useState<Mode>('classifica');
  const [themes, setThemes] = useState<string[]>([]);
  const [showThemes, setShowThemes] = useState(false);
  const [pz, setPz] = useState<Puzzle | null>(null);
  const [fen, setFen] = useState('8/8/8/8/8/8/8/8 w - - 0 1');
  const [lastMove, setLastMove] = useState<[string, string] | null>(null);
  const [status, setStatus] = useState<Status>('loading');
  const [msg, setMsg] = useState('');
  const [shapes, setShapes] = useState<DrawShape[]>([]);
  const [delta, setDelta] = useState<number | null>(null);
  const [streak, setStreak] = useState(0);
  const [session, setSession] = useState({ ok: 0, ko: 0 });
  const [rush, setRush] = useState<{ time: number; score: number; errors: number; level: number; over: boolean } | null>(null);
  const rushBest = useLiveQuery(async () => ((await db.kv.get('rush-best'))?.value as number) ?? 0, [], 0);

  const [vite, setVite] = useState(VITE);
  const [animMs, setAnimMs] = useState(180);
  const rowRef = useRef<HTMLDivElement>(null);
  const flashRef = useRef<HTMLDivElement>(null);
  const S = useRef({ chess: new Chess(), step: 0, failed: false, recorded: false, seen: new Set<string>(), mode: 'classifica' as Mode, ultima: null as [string, string] | null });

  useEffect(() => {
    const t = route.query.get('temi');
    if (t) setThemes(t.split(',').filter(Boolean));
    db.attempts.toArray().then((a) => {
      a.forEach((x) => S.current.seen.add(x.puzzleId));
      next(t ? t.split(',') : []);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useInterval(
    () => {
      setRush((r) => {
        if (!r || r.over) return r;
        const time = r.time - 1;
        if (time <= 0) {
          endRush(r.score);
          return { ...r, time: 0, over: true };
        }
        return { ...r, time };
      });
    },
    rush && !rush.over ? 1000 : null,
  );

  async function endRush(score: number) {
    setStatus('done');
    if (score > (rushBest ?? 0)) await db.kv.put({ key: 'rush-best', value: score });
  }

  async function next(th = themes, rushLevel?: number) {
    setStatus('loading');
    setShapes([]);
    setDelta(null);
    setMsg('');
    const target = rushLevel ?? (await getRating('puzzle')).r;
    const p = await pickPuzzle(target, { themes: th, exclude: S.current.seen, spread: rushLevel ? 40 : 75 });
    if (!p) {
      setStatus('empty');
      return;
    }
    S.current = { ...S.current, chess: new Chess(p.fen), step: 0, failed: false, recorded: false };
    if (S.current.mode !== 'rush') setVite(VITE);
    setAnimMs(180);
    setPz(p);
    setFen(p.fen);
    setLastMove(null);
    setStatus('opp');
    setTimeout(() => {
      const m = tryMove(S.current.chess, p.moves[0]);
      if (!m) return;
      S.current.step = 1;
      S.current.ultima = [m.from, m.to];
      setFen(S.current.chess.fen());
      setLastMove([m.from, m.to]);
      playSound(soundFor(m.san) as 'move', settings.sound);
      setStatus('solve');
      setMsg(`Tocca al ${S.current.chess.turn() === 'w' ? 'Bianco' : 'Nero'}: trova la mossa migliore.`);
    }, 600);
  }

  async function record(ok: boolean) {
    const p = pz!;
    if (S.current.recorded) return;
    S.current.recorded = true;
    S.current.seen.add(p.id);
    await db.attempts.add({ puzzleId: p.id, rating: p.rating, themes: p.themes, ok, date: Date.now(), mode: S.current.mode });
    if (S.current.mode === 'classifica') {
      const r = await updateRating('puzzle', p.rating, ok ? 1 : 0);
      setDelta(r.delta);
    }
    setSession((s) => (ok ? { ...s, ok: s.ok + 1 } : { ...s, ko: s.ko + 1 }));
    setStreak((s) => (ok ? s + 1 : 0));
  }

  function onMove(uci: string) {
    if (status !== 'solve' && status !== 'ko') return;
    const p = pz!;
    const ch = S.current.chess;
    const expected = p.moves[S.current.step];
    const test = new Chess(ch.fen());
    const m = tryMove(test, uci);
    if (!m) return;
    const isMate = test.isCheckmate();
    if (uci === expected || (isMate && S.current.step === p.moves.length - 1)) {
      tryMove(ch, uci);
      S.current.step++;
      setFen(ch.fen());
      setLastMove([m.from, m.to]);
      setShapes([]);
      playSound(soundFor(m.san) as 'move', settings.sound);
      if (S.current.step >= p.moves.length) return solved();
      setStatus('opp');
      setMsg('Giusto! Continua…');
      setTimeout(() => {
        const r = tryMove(ch, p.moves[S.current.step]);
        if (!r) return;
        S.current.step++;
        S.current.ultima = [r.from, r.to];
        setFen(ch.fen());
        setLastMove([r.from, r.to]);
        playSound(soundFor(r.san) as 'move', settings.sound);
        setStatus('solve');
      }, 450);
    } else {
      // mossa sbagliata: resta un attimo, la scacchiera vibra in rosso, poi il pezzo torna indietro piano
      playSound('ko', settings.sound);
      sbaglio();
      setStatus('opp');
      setFen(test.fen());
      setLastMove([m.from, m.to]);
      setShapes([]);
      const indietro = () => {
        setAnimMs(650);
        setFen(ch.fen());
        setLastMove(S.current.ultima);
        setTimeout(() => setAnimMs(180), 700);
      };
      if (S.current.mode === 'rush') {
        record(false);
        setMsg(`${figurine(m.san)} non è la soluzione.`);
        setRush((r) => {
          if (!r) return r;
          const errors = r.errors + 1;
          setTimeout(indietro, 450);
          if (errors >= VITE) {
            setTimeout(() => endRush(r.score), 1150);
            return { ...r, errors, over: true };
          }
          setTimeout(() => next(themes, r.level), 1250);
          return { ...r, errors };
        });
        return;
      }
      if (!S.current.failed) {
        S.current.failed = true;
        record(false);
      }
      const resto = vite - 1;
      setVite(resto);
      setMsg(
        resto > 0
          ? `${figurine(m.san)} non è la mossa giusta. ${resto === 1 ? 'Ti resta una vita' : `Ti restano ${resto} vite`}.`
          : `${figurine(m.san)} non è la mossa giusta. Vite finite: ecco la soluzione.`,
      );
      setTimeout(indietro, 550);
      setTimeout(() => (resto > 0 ? setStatus('ko') : showSolution()), 1300);
    }
  }

  /** vibrazione rossa della scacchiera (e del telefono, dove si può) */
  function sbaglio() {
    rowRef.current?.animate(
      [{ transform: 'translateX(0)' }, { transform: 'translateX(-9px)' }, { transform: 'translateX(8px)' }, { transform: 'translateX(-6px)' }, { transform: 'translateX(4px)' }, { transform: 'translateX(-2px)' }, { transform: 'translateX(0)' }],
      { duration: 420, easing: 'ease-out' },
    );
    flashRef.current?.animate([{ opacity: 0 }, { opacity: 1, offset: 0.15 }, { opacity: 0 }], { duration: 900, easing: 'ease-out' });
    navigator.vibrate?.([60, 40, 60]);
  }

  function solved() {
    const ok = !S.current.failed;
    playSound(ok ? 'ok' : 'move', settings.sound);
    record(ok);
    setStatus('done');
    setMsg(ok ? 'Risolto!' : 'Completato (con errori).');
    if (S.current.mode === 'rush')
      setRush((r) => {
        if (!r) return r;
        const level = r.level + 60;
        setTimeout(() => next(themes, level), 350);
        return { ...r, score: r.score + 1, level };
      });
  }

  function hint() {
    if (!pz || status === 'done') return;
    const exp = pz.moves[S.current.step];
    if (!S.current.failed) {
      S.current.failed = true;
      record(false);
    }
    setShapes([{ orig: exp.slice(0, 2) as never, brush: 'green' }]);
  }

  async function showSolution() {
    if (!pz) return;
    if (!S.current.failed) {
      S.current.failed = true;
      record(false);
    }
    setStatus('opp');
    const ch = S.current.chess;
    while (S.current.step < pz.moves.length) {
      const r = tryMove(ch, pz.moves[S.current.step]);
      if (!r) break;
      S.current.step++;
      setFen(ch.fen());
      setLastMove([r.from, r.to]);
      playSound(soundFor(r.san) as 'move', settings.sound);
      await new Promise((res) => setTimeout(res, 650));
    }
    setStatus('done');
    setMsg('Ecco la soluzione.');
  }

  function startRush() {
    S.current.mode = 'rush';
    setMode('rush');
    setVite(VITE);
    const level = Math.max(500, rating.r - 450);
    setRush({ time: 180, score: 0, errors: 0, level, over: false });
    next([], level);
  }
  function stopRush() {
    S.current.mode = 'classifica';
    setMode('classifica');
    setRush(null);
    next();
  }
  async function mirato() {
    const [games, att] = await Promise.all([db.games.toArray(), db.attempts.toArray()]);
    const p = computeProfile(games, att);
    const t = new Set<string>();
    for (const d of p.debolezze) {
      if (d.key.startsWith('tema-')) t.add(d.key.slice(5));
      else if (TAG_TO_THEMES[d.key]) TAG_TO_THEMES[d.key].forEach((x) => t.add(x));
      else if (d.key.startsWith('fase-')) TAG_TO_THEMES[d.key.slice(5)]?.forEach((x) => t.add(x));
    }
    const list = [...t].slice(0, 6);
    setThemes(list);
    setMsg(list.length ? '' : 'Non ho ancora abbastanza dati: gioca o importa qualche partita.');
    next(list);
  }

  const toggleTheme = (t: string) => {
    const n = themes.includes(t) ? themes.filter((x) => x !== t) : [...themes, t];
    setThemes(n);
  };
  const orientation = pz ? (new Chess(pz.fen).turn() === 'w' ? 'black' : 'white') : 'white';
  const movable = status === 'solve' || status === 'ko' ? orientation : null;
  const restanti = rush ? Math.max(0, VITE - rush.errors) : vite;

  return (
    <div className="play-layout">
      <div className="board-col">
        <div className="board-row puzzle-board" ref={rowRef}>
          <Board fen={fen} orientation={orientation} movable={movable} lastMove={lastMove} shapes={shapes} onMove={onMove} animMs={animMs} />
          <div className="ko-flash" ref={flashRef} />
        </div>
        {pz && (
          <div className="vite" aria-label={`Vite: ${restanti} su ${VITE}`}>
            {Array.from({ length: VITE }, (_, i) => (
              <Heart key={i} size={22} className={i < restanti ? 'viva' : 'persa'} fill={i < restanti ? 'currentColor' : 'none'} />
            ))}
          </div>
        )}
      </div>
      <aside className="panel">
        <div className="panel-head">
          <div>
            <b>{mode === 'rush' ? 'Puzzle Rush' : 'Puzzle'}</b>
            <div className="muted small">
              {mode === 'rush' ? `Record: ${rushBest}` : `La tua valutazione: ${Math.round(rating.r)}`}
              {delta !== null && mode !== 'rush' && <span className={delta >= 0 ? 'pos' : 'neg'}> ({delta >= 0 ? '+' : ''}{Math.round(delta)})</span>}
            </div>
          </div>
          <div className="streak" title="Serie di puzzle risolti"><Flame size={20} /> {streak}</div>
        </div>

        {rush && (
          <div className="card rush">
            <div className="rush-time">{Math.floor(rush.time / 60)}:{String(rush.time % 60).padStart(2, '0')}</div>
            <div className="rush-score">{rush.score}</div>
            {rush.over && (
              <div className="center">
                <b>Fine! {rush.score} puzzle risolti{rush.score > (rushBest ?? 0) ? ' — nuovo record!' : ''}</b>
                <div className="row gap center">
                  <button className="btn primary" onClick={startRush}>Ancora</button>
                  <button className="btn" onClick={stopRush}>Esci</button>
                </div>
              </div>
            )}
          </div>
        )}

        <div className={`status ${status}`}>
          {status === 'loading' && 'Carico un puzzle…'}
          {status === 'empty' && 'Nessun puzzle trovato con questi filtri.'}
          {(status === 'opp' || status === 'solve' || status === 'ko' || status === 'done') && msg}
        </div>

        {pz && status === 'done' && mode !== 'rush' && (
          <div className="card">
            <div className="muted small">Puzzle {pz.rating} · #{pz.id}</div>
            <div className="chips">
              {pz.themes.filter((t) => THEME_GROUPS.some((g) => g.temi.includes(t))).map((t) => (
                <span key={t} className="chip static">{themeName(t)}</span>
              ))}
            </div>
            <div className="row gap">
              <button className="btn primary" onClick={() => next()}>Prossimo ▶</button>
              <button className="btn" onClick={() => go(`#/analisi?fen=${encodeURIComponent(pz.fen)}`)}>Analizza</button>
            </div>
          </div>
        )}
        {(status === 'solve' || status === 'ko') && mode !== 'rush' && (
          <div className="row gap">
            <button className="btn" onClick={hint}><Lightbulb size={16} /> Indizio</button>
            <button className="btn ghost" onClick={showSolution}>Soluzione</button>
            <button className="btn ghost" onClick={() => next()}>Salta</button>
          </div>
        )}

        {mode !== 'rush' && (
          <>
            <div className="card">
              <b>Allenamento</b>
              <div className="row gap wrap">
                <button className={`btn ${!themes.length ? 'on' : ''}`} onClick={() => (setThemes([]), next([]))}><Shuffle size={16} /> Misti</button>
                <button className="btn" onClick={mirato}><Crosshair size={16} /> Sui miei punti deboli</button>
                <button className="btn" onClick={startRush}><Zap size={16} /> Rush 3 minuti</button>
                <button className="btn ghost" onClick={() => setShowThemes(!showThemes)}>Temi {themes.length ? `(${themes.length})` : ''} ▾</button>
              </div>
              {themes.length > 0 && (
                <div className="chips">
                  {themes.map((t) => (
                    <span key={t} className="chip on" onClick={() => toggleTheme(t)}>{themeName(t)} <X size={13} /></span>
                  ))}
                </div>
              )}
            </div>
            {showThemes && (
              <div className="card themes">
                {THEME_GROUPS.map((g) => (
                  <div key={g.nome}>
                    <div className="muted small">{g.nome}</div>
                    <div className="chips">
                      {g.temi.map((t) => (
                        <span key={t} className={`chip ${themes.includes(t) ? 'on' : ''}`} onClick={() => toggleTheme(t)}>{themeName(t)}</span>
                      ))}
                    </div>
                  </div>
                ))}
                <button className="btn primary" onClick={() => (setShowThemes(false), next(themes))}>Allenati su questi temi</button>
              </div>
            )}
            <div className="muted small">Oggi: {session.ok} risolti · {session.ko} sbagliati</div>
          </>
        )}
      </aside>
    </div>
  );
}
