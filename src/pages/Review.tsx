import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ArrowUpDown, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Cpu } from 'lucide-react';
import { ClsIcon, PieceIcon } from '../icons';
import { raccontaMossa } from '../racconto';
import { CapitanoCard, fattiPosizione, valutazione, type Commento } from '../capitano';
import { Chess } from 'chess.js';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type Color, type MoveAnalysis, type Score } from '../db';
import { getEngine, type Line } from '../engine';
import { parseGame, queue, type QueueState } from '../analysis';
import {
  CLS_INFO, CLS_ORDER, FASE_NOME, figurine, formatLine, isBad, isSerious, moveUci, scoreText, START_FEN, tryMove,
  uciLineToSan, winFor,
} from '../chessutil';
import { AccuracyBadge, arrow, Board, clsShape, EvalBar, EvalGraph, fmtDate, MoveList, playSound, soundFor, useSettings, type DrawShape } from '../ui';

interface Variation { from: number; ucis: string[]; idx: number }
interface Retry { ply: number; status: 'try' | 'ok' | 'alt' | 'ko'; msg: string; tries: number }

export function useQueue() {
  const [s, setS] = useState<QueueState>(queue.snapshot);
  useEffect(() => queue.subscribe(setS), []);
  return s;
}

export default function Review({ id, initialPly, fen: initialFen }: { id?: number; initialPly?: number; fen?: string }) {
  const settings = useSettings();
  const game = useLiveQuery(() => (id ? db.games.get(id) : undefined), [id]);
  const q = useQueue();
  const [freePgn, setFreePgn] = useState<string>('');
  const parsed = useMemo(() => {
    try {
      if (game) return parseGame(game.pgn);
      if (freePgn) return parseGame(freePgn);
    } catch {
      /* PGN non valido */
    }
    return null;
  }, [game, freePgn]);
  const [freeFen, setFreeFen] = useState(initialFen || START_FEN);
  const moves = parsed?.moves ?? [];
  const startFen = parsed ? (moves[0]?.before ?? parsed.startFen) : freeFen;
  const mainFens = useMemo(() => [startFen, ...moves.map((m) => m.after)], [startFen, moves]);
  const an = game?.analysis;
  const userColor: Color | null = game?.userColor ?? null;

  const [ply, setPly] = useState(0);
  const [variation, setVariation] = useState<Variation | null>(null);
  const [flip, setFlip] = useState(false);
  const [engineOn, setEngineOn] = useState(false);
  const [lines, setLines] = useState<Line[]>([]);
  const [retry, setRetry] = useState<Retry | null>(null);
  const [showReply, setShowReply] = useState(false);

  useEffect(() => {
    if (game && !game.analysis && settings.autoAnalyze) queue.add([game.id!], true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game?.id, !!game?.analysis]);
  useEffect(() => {
    setPly(0);
    setVariation(null);
    setRetry(null);
  }, [id, freePgn]);
  useEffect(() => {
    if (initialPly && moves.length) setPly(Math.min(initialPly, moves.length));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialPly, moves.length]);
  useEffect(() => {
    if (!id) setEngineOn(true);
  }, [id]);

  const varFens = useMemo(() => {
    if (!variation) return [];
    const c = new Chess(mainFens[variation.from]);
    const out = [c.fen()];
    for (const u of variation.ucis) {
      if (!tryMove(c, u)) break;
      out.push(c.fen());
    }
    return out;
  }, [variation, mainFens]);
  const varSans = useMemo(() => (variation ? uciLineToSan(mainFens[variation.from], variation.ucis) : []), [variation, mainFens]);

  const cur: MoveAnalysis | undefined = an && !variation && ply > 0 ? an.moves[ply - 1] : undefined;
  const retryMove = retry && an ? an.moves[retry.ply - 1] : undefined;
  const fen = retryMove ? retryMove.fenBefore : variation ? varFens[variation.idx] : mainFens[ply];

  // motore in tempo reale
  useEffect(() => {
    if (!engineOn || retry) return;
    const eng = getEngine('analisi');
    eng.cancelAll();
    setLines([]);
    let alive = true;
    eng.analyse(fen, { depth: 22, multipv: 3, onUpdate: (l) => alive && setLines(l) }).then((l) => alive && l.length && setLines(l));
    return () => {
      alive = false;
      eng.cancelAll();
    };
  }, [fen, engineOn, retry]);

  // tastiera
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'TEXTAREA' || (e.target as HTMLElement)?.tagName === 'INPUT') return;
      if (e.key === 'ArrowRight') step(1);
      else if (e.key === 'ArrowLeft') step(-1);
      else if (e.key === 'ArrowUp') jump(0);
      else if (e.key === 'ArrowDown') jump(moves.length);
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  });

  function step(d: number) {
    setRetry(null);
    setShowReply(false);
    if (variation) {
      const idx = variation.idx + d;
      if (idx < 0) return;
      if (idx === 0) return setVariation(null), setPly(variation.from);
      if (idx > variation.ucis.length) return;
      setVariation({ ...variation, idx });
      return;
    }
    const p = Math.max(0, Math.min(moves.length, ply + d));
    if (d > 0 && p !== ply) playSound(soundFor(moves[p - 1].san) as 'move', settings.sound);
    setPly(p);
  }
  function jump(p: number) {
    setRetry(null);
    setVariation(null);
    setShowReply(false);
    setPly(Math.max(0, Math.min(moves.length, p)));
  }

  async function onMove(uci: string) {
    if (retry && retryMove) return checkRetry(uci);
    const c = new Chess(fen);
    const m = tryMove(c, uci);
    if (!m) return;
    playSound(soundFor(m.san) as 'move', settings.sound);
    if (!variation && moves[ply] && moveUci(moves[ply]) === moveUci(m)) return setPly(ply + 1);
    if (variation) {
      const ucis = [...variation.ucis.slice(0, variation.idx), moveUci(m)];
      setVariation({ ...variation, ucis, idx: ucis.length });
    } else setVariation({ from: ply, ucis: [moveUci(m)], idx: 1 });
  }

  async function checkRetry(uci: string) {
    const m = retryMove!;
    if (uci === m.best) {
      playSound('ok', settings.sound);
      return setRetry({ ...retry!, status: 'ok', msg: `Esatto! ${figurine(m.bestSan)} era la mossa giusta.` });
    }
    if (uci === m.uci) {
      playSound('ko', settings.sound);
      return setRetry({ ...retry!, status: 'ko', tries: retry!.tries + 1, msg: 'È la stessa mossa della partita: cerca qualcosa di meglio.' });
    }
    setRetry({ ...retry!, msg: 'Controllo la tua mossa…' });
    const c = new Chess(m.fenBefore);
    const mv = tryMove(c, uci);
    if (!mv) return;
    const eng = getEngine('analisi');
    eng.cancelAll();
    const l = await eng.analyse(c.fen(), { depth: 14 });
    const after = l[0]?.score ?? { cp: 0 };
    const loss = m.winBefore - winFor(after, m.color);
    if (loss < 4) {
      playSound('ok', settings.sound);
      setRetry({ ...retry!, status: 'alt', msg: `Buona anche ${figurine(mv.san)}! Il motore preferiva ${figurine(m.bestSan)}, ma la tua mantiene la posizione.` });
    } else {
      playSound('ko', settings.sound);
      setRetry({ ...retry!, status: 'ko', tries: retry!.tries + 1, msg: `${figurine(mv.san)} non basta (${scoreText(after)}). Riprova.` });
    }
  }

  // ---------- frecce e simboli ----------
  const shapes: DrawShape[] = [];
  if (retryMove) {
    if (retry!.status === 'ko' && retry!.tries >= 2) shapes.push({ orig: retryMove.best.slice(0, 2) as never, brush: 'green' });
  } else if (cur) {
    shapes.push(clsShape(cur.uci.slice(2, 4), cur.cls));
    if (cur.best !== cur.uci && cur.cls !== 'libro') shapes.push(arrow(cur.best, 'green'));
    if (showReply && cur.replyPv[0]) shapes.push(arrow(cur.replyPv[0], 'red'));
  } else if (engineOn && lines[0]?.pv[0]) {
    shapes.push(arrow(lines[0].pv[0], 'blue'));
  }
  const lastMove: [string, string] | null = retryMove
    ? null
    : variation && variation.idx > 0
      ? [variation.ucis[variation.idx - 1].slice(0, 2), variation.ucis[variation.idx - 1].slice(2, 4)]
      : ply > 0 && moves[ply - 1]
        ? [moves[ply - 1].from, moves[ply - 1].to]
        : null;

  const orientation = (userColor === 'b') !== flip ? 'black' : 'white';
  const evalScore: Score = engineOn && lines[0] && (variation || !an) ? lines[0].score : cur ? cur.evalAfter : ply === 0 && an?.moves[0] ? an.moves[0].evalBefore : lines[0]?.score ?? { cp: 0 };
  const turnColor = new Chess(fen).turn();

  // ---------- pannelli ----------
  const analyzing = game && !an && (q.current === game.id || q.pending.includes(game.id!));
  const prog = analyzing && q.current === game!.id && q.progress ? Math.round((100 * q.progress.done) / q.progress.total) : 0;
  const counts = useMemo(() => {
    const c: Record<string, { w: number; b: number }> = {};
    for (const k of CLS_ORDER) c[k] = { w: 0, b: 0 };
    an?.moves.forEach((m) => c[m.cls][m.color]++);
    return c;
  }, [an]);
  const keyMoments = (an?.moves ?? []).filter((m) => (isSerious(m.cls) || m.cls === 'brillante' || m.cls === 'grande') && (!userColor || m.color === userColor));
  const io: Color = userColor ?? cur?.color ?? 'w';
  const nomeMossa = (m: MoveAnalysis) => `${Math.ceil(m.ply / 2)}ª mossa del ${m.color === 'w' ? 'Bianco' : 'Nero'}`;
  const contestoRevisione = () => {
    if (!an) return '';
    const g = game ?? null;
    const righe = [
      g ? `Partita: ${g.white} (Bianco) contro ${g.black} (Nero), risultato ${g.result}${g.opening ? `, apertura ${g.opening}` : ''}.` : '',
      userColor ? `L'allievo giocava col ${userColor === 'w' ? 'Bianco' : 'Nero'}; precisione ${Math.round(an.accuracy[userColor])}%, avversario ${Math.round(an.accuracy[userColor === 'w' ? 'b' : 'w'])}%.` : '',
      keyMoments.length ? `Momenti chiave:\n${keyMoments.slice(0, 5).map((m) => `- ${nomeMossa(m)} (${CLS_INFO[m.cls].nome.toLowerCase()}): ${raccontaMossa(m, userColor)}`).join('\n')}` : "Nessun errore grave dell'allievo in questa partita.",
    ];
    if (cur) {
      righe.push(
        `Mossa che l'allievo sta guardando ora: ${nomeMossa(cur)}, giudicata "${CLS_INFO[cur.cls].nome.toLowerCase()}". ${raccontaMossa(cur, userColor)}`,
        `Dopo questa mossa la posizione ${userColor ? "dell'allievo" : 'del Bianco'} è ${valutazione(cur.evalAfter, userColor ?? 'w')}.`,
        ...fattiPosizione(cur.fenAfter, io, cur.ply),
      );
    }
    return righe.filter(Boolean).join('\n');
  };
  const commentoRevisione: Commento | null =
    cur && keyMoments.includes(cur)
      ? { key: `${game?.id}-${cur.ply}`, prompt: `Spiega all'allievo, in due o tre frasi, cosa è successo in questa mossa (${nomeMossa(cur)}) e quale principio ricordare.` }
      : null;

  const strip = (c: Color) => {
    const name = c === 'w' ? game?.white ?? 'Bianco' : game?.black ?? 'Nero';
    const elo = c === 'w' ? game?.whiteElo : game?.blackElo;
    return (
      <div className="player">
        <div className="avatar"><PieceIcon piece="k" color={c} size={26} /></div>
        <div className="pname">
          {name} {elo ? <span className="muted">({elo})</span> : null}
          {userColor === c && <span className="tag">tu</span>}
        </div>
        {an && <AccuracyBadge value={an.accuracy[c]} />}
      </div>
    );
  };
  const topColor: Color = orientation === 'white' ? 'b' : 'w';

  return (
    <div className="play-layout">
      <div className="board-col">
        {strip(topColor)}
        <div className="board-row">
          <EvalBar score={evalScore} orientation={orientation} />
          <Board
            fen={fen}
            orientation={orientation}
            movable={retryMove ? (retry!.status === 'ok' || retry!.status === 'alt' ? null : retryMove.color === 'w' ? 'white' : 'black') : 'both'}
            lastMove={lastMove}
            shapes={shapes}
            onMove={onMove}
          />
        </div>
        {strip(topColor === 'w' ? 'b' : 'w')}
        <div className="navbar">
          <button className="btn" onClick={() => jump(0)} aria-label="Inizio"><ChevronsLeft size={20} /></button>
          <button className="btn" onClick={() => step(-1)} aria-label="Indietro"><ChevronLeft size={20} /></button>
          <button className="btn" onClick={() => step(1)} aria-label="Avanti"><ChevronRight size={20} /></button>
          <button className="btn" onClick={() => jump(moves.length)} aria-label="Fine"><ChevronsRight size={20} /></button>
          <button className="btn" onClick={() => setFlip(!flip)} title="Gira la scacchiera" aria-label="Gira la scacchiera"><ArrowUpDown size={18} /></button>
          <button className={`btn ${engineOn ? 'on' : ''}`} onClick={() => setEngineOn(!engineOn)}><Cpu size={17} /> Motore</button>
        </div>
      </div>

      <aside className="panel">
        {game ? (
          <div className="panel-head">
            <div>
              <b>{game.white} – {game.black}</b> <span className="muted">{game.result}</span>
              <div className="muted small">
                {fmtDate(game.date)} · {game.opening || an?.opening || 'apertura sconosciuta'}
                {game.url && (
                  <>
                    {' · '}
                    <a href={game.url} target="_blank" rel="noreferrer">originale</a>
                  </>
                )}
              </div>
            </div>
          </div>
        ) : (
          <FreeInput onPgn={setFreePgn} onFen={(f) => (setFreePgn(''), setFreeFen(f))} />
        )}

        {game && !an && (
          <div className="card">
            {analyzing ? (
              <>
                <b>Analisi in corso… {prog}%</b>
                <div className="progress"><span style={{ width: `${prog}%` }} /></div>
                <p className="muted small">Stockfish controlla ogni mossa. Puoi intanto scorrere la partita.</p>
              </>
            ) : (
              <button className="btn primary" onClick={() => queue.add([game.id!], true)}>Analizza la partita</button>
            )}
          </div>
        )}

        {an && (
          <>
            <EvalGraph moves={an.moves} ply={variation ? variation.from : ply} onSelect={jump} />
            {retryMove ? (
              <div className={`movecard retry ${retry!.status}`}>
                <div className="mc-title">Riprova: {Math.ceil(retryMove.ply / 2)}{retryMove.color === 'w' ? '.' : '…'} trova la mossa migliore per il {retryMove.color === 'w' ? 'Bianco' : 'Nero'}</div>
                <p>{retry!.msg}</p>
                <div className="row gap">
                  {(retry!.status === 'ko' || retry!.status === 'try') && <button className="btn" onClick={() => setRetry({ ...retry!, status: 'ko', tries: 9, msg: `La soluzione: ${formatLine(retryMove.fenBefore, uciLineToSan(retryMove.fenBefore, retryMove.pv, 5))}` })}>Mostra soluzione</button>}
                  <button className="btn ghost" onClick={() => setRetry(null)}>Torna alla partita</button>
                </div>
              </div>
            ) : cur ? (
              <div className="movecard" style={{ borderColor: CLS_INFO[cur.cls].colore }}>
                <div className="mc-title">
                  <ClsIcon cls={cur.cls} />
                  {Math.ceil(cur.ply / 2)}{cur.color === 'w' ? '.' : '…'} {figurine(cur.san)} · {CLS_INFO[cur.cls].nome}
                  <span className="muted small right">{scoreText(cur.evalBefore)} → {scoreText(cur.evalAfter)}</span>
                </div>
                <p>{cur.explain}</p>
                {cur.best !== cur.uci && cur.cls !== 'libro' && (
                  <p className="muted small">
                    Linea migliore: {formatLine(cur.fenBefore, uciLineToSan(cur.fenBefore, cur.pv, 6))}
                  </p>
                )}
                <div className="muted small">
                  {FASE_NOME[cur.phase]} · precisione {Math.round(cur.accuracy)}%{cur.clock !== undefined ? ` · orologio ${Math.floor(cur.clock / 60)}:${String(Math.floor(cur.clock % 60)).padStart(2, '0')}` : ''}
                </div>
                <div className="row gap">
                  {isBad(cur.cls) && <button className="btn primary" onClick={() => (setVariation(null), setRetry({ ply: cur.ply, status: 'try', msg: 'Trova la mossa migliore in questa posizione.', tries: 0 }))}>↻ Riprova la mossa</button>}
                  {cur.best !== cur.uci && <button className="btn" onClick={() => setVariation({ from: ply - 1, ucis: cur.pv.slice(0, 10), idx: 1 })}>Segui la linea migliore</button>}
                  {isBad(cur.cls) && cur.replyPv[0] && <button className="btn ghost" onClick={() => setShowReply(!showReply)}>{showReply ? 'Nascondi' : 'Mostra'} la risposta</button>}
                </div>
              </div>
            ) : variation ? null : (
              <Summary counts={counts} acc={an.accuracy} userColor={userColor} />
            )}
          </>
        )}

        {variation && (
          <div className="card variation">
            <div className="row between">
              <b>Variante</b>
              <button className="btn small ghost" onClick={() => (setVariation(null), setPly(variation.from))}><ArrowLeft size={15} /> Torna alla partita</button>
            </div>
            <div className="varline">
              {varSans.map((s, i) => (
                <span key={i} className={`mv ${i + 1 === variation.idx ? 'cur' : ''}`} onClick={() => setVariation({ ...variation, idx: i + 1 })}>
                  {figurine(s)}
                </span>
              ))}
            </div>
          </div>
        )}

        {engineOn && !retryMove && (
          <div className="engine-lines">
            {lines.length === 0 && <div className="muted small">Il motore sta pensando…</div>}
            {lines.map((l) => (
              <div key={l.multipv} className="eline" onClick={() => !variation ? setVariation({ from: ply, ucis: l.pv.slice(0, 12), idx: 1 }) : setVariation({ ...variation, ucis: [...variation.ucis.slice(0, variation.idx), ...l.pv.slice(0, 12)], idx: variation.idx + 1 })}>
                <span className={`escore ${winFor(l.score, 'w') >= 50 ? 'w' : 'b'}`}>{scoreText(l.score)}</span>
                <span className="epv">{formatLine(fen, uciLineToSan(fen, l.pv, 8))}</span>
              </div>
            ))}
            {lines[0] && <div className="muted tiny">profondità {lines[0].depth} · tocca a {turnColor === 'w' ? 'Bianco' : 'Nero'}</div>}
          </div>
        )}

        {moves.length > 0 && <MoveList moves={moves.map((m, i) => ({ san: m.san, cls: an?.moves[i]?.cls }))} ply={variation ? variation.from : ply} onSelect={jump} />}

        {an && !retryMove && (
          <CapitanoCard
            key={game?.id ?? 'pgn'}
            contesto={contestoRevisione}
            commento={commentoRevisione}
            suggerimenti={cur ? ['Raccontami la partita', 'Perché questa mossa?', 'Cosa devo imparare qui?'] : ['Raccontami la partita', 'Qual è stato il mio errore più grave?']}
            vuoto="Chiedimi della partita: l’insegnante ti spiega cosa è successo e perché."
          />
        )}

        {keyMoments.length > 0 && !retryMove && (
          <div className="card">
            <b>Momenti chiave{userColor ? ' (tue mosse)' : ''}</b>
            <ul className="moments">
              {keyMoments.map((m) => (
                <li key={m.ply} onClick={() => jump(m.ply)}>
                  <ClsIcon cls={m.cls} />
                  <span>
                    <b>{Math.ceil(m.ply / 2)}ª mossa · {CLS_INFO[m.cls].nome}</b>
                    <span className="moment-text">{raccontaMossa(m, userColor)}</span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </aside>
    </div>
  );
}

function Summary({ counts, acc, userColor }: { counts: Record<string, { w: number; b: number }>; acc: { w: number; b: number }; userColor: Color | null }) {
  return (
    <div className="card summary">
      <div className="acc-row">
        <div>
          <div className="muted small">Precisione Bianco{userColor === 'w' ? ' (tu)' : ''}</div>
          <AccuracyBadge value={acc.w} />
        </div>
        <div>
          <div className="muted small">Precisione Nero{userColor === 'b' ? ' (tu)' : ''}</div>
          <AccuracyBadge value={acc.b} />
        </div>
      </div>
      <table className="clstable">
        <tbody>
          {CLS_ORDER.map((k) => (
            <tr key={k}>
              <td className="num">{counts[k].w}</td>
              <td>
                <ClsIcon cls={k} /> {CLS_INFO[k].nome}
              </td>
              <td className="num">{counts[k].b}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="muted small">Usa ◀ ▶ (o le frecce della tastiera) per scorrere: ogni mossa ha la sua spiegazione.</p>
    </div>
  );
}

function FreeInput({ onPgn, onFen }: { onPgn: (p: string) => void; onFen: (f: string) => void }) {
  const [txt, setTxt] = useState('');
  const [err, setErr] = useState('');
  const load = () => {
    const t = txt.trim();
    setErr('');
    if (!t) return onFen(START_FEN);
    try {
      new Chess(t);
      return onFen(t);
    } catch {
      /* non è un FEN */
    }
    try {
      const c = new Chess();
      c.loadPgn(t, { strict: false });
      if (!c.history().length) throw new Error();
      onPgn(t);
    } catch {
      setErr('Non riconosco né un FEN né un PGN valido.');
    }
  };
  return (
    <div className="card">
      <b>Analisi libera</b>
      <p className="muted small">Muovi i pezzi sulla scacchiera: il motore analizza ogni posizione. Oppure incolla un FEN o un PGN.</p>
      <textarea rows={3} value={txt} onChange={(e) => setTxt(e.target.value)} placeholder="FEN o PGN…" />
      {err && <div className="err">{err}</div>}
      <div className="row gap">
        <button className="btn" onClick={load}>Carica</button>
        <button className="btn ghost" onClick={() => (setTxt(''), onFen(START_FEN))}>Posizione iniziale</button>
      </div>
    </div>
  );
}

