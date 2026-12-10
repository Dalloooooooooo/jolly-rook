import { Chess, type Move } from 'chess.js';
import { db, getSettings, type Color, type GameAnalysis, type GameRec, type MoveAnalysis, type Score } from './db';
import { getEngine, type Engine, type Line } from './engine';
import {
  classify, detectOpening, explain, gameAccuracy, hangingPieces, inBook, isSerious, mateFor, moveAccuracy, moveUci,
  phaseOf, sanOf, VAL, winFor, START_FEN,
} from './chessutil';

/** carica un PGN e restituisce mosse (con FEN prima/dopo) e orologi */
export function parseGame(pgn: string) {
  const ch = new Chess();
  ch.loadPgn(pgn, { strict: false });
  const moves = ch.history({ verbose: true }) as Move[];
  const clocks = new Map<string, number>();
  for (const c of ch.getComments()) {
    const m = c.comment.match(/\[%clk\s+(\d+):(\d+):(\d+(?:\.\d+)?)\]/);
    if (m) clocks.set(c.fen, +m[1] * 3600 + +m[2] * 60 + +m[3]);
  }
  const headers = ch.getHeaders();
  const startFen = headers.FEN || START_FEN;
  return { moves, clocks, headers, startFen };
}

function terminalScore(fen: string): Score | null {
  const c = new Chess(fen);
  if (c.isCheckmate()) return { cp: c.turn() === 'w' ? -10000 : 10000 };
  if (c.isStalemate() || c.isInsufficientMaterial() || c.isThreefoldRepetition()) return { cp: 0 };
  return null;
}

export interface Progress { done: number; total: number }

export async function analyzeMoves(
  moves: Move[],
  clocks: Map<string, number>,
  engine: Engine,
  depth: number,
  onProgress?: (p: Progress) => void,
  timeBase?: number,
): Promise<GameAnalysis> {
  const fens = [moves[0]?.before ?? START_FEN, ...moves.map((m) => m.after)];
  const lines: Line[][] = [];
  for (let i = 0; i < fens.length; i++) {
    const term = terminalScore(fens[i]);
    if (term) lines.push([{ multipv: 1, depth: 0, score: term, pv: [] }]);
    else lines.push(await engine.analyse(fens[i], { depth, multipv: 2 }));
    onProgress?.({ done: i + 1, total: fens.length });
  }

  const sans = moves.map((m) => m.san);
  const opening = detectOpening(sans);
  const out: MoveAnalysis[] = [];
  for (let i = 0; i < moves.length; i++) {
    const m = moves[i];
    const color = m.color as Color;
    const before = lines[i];
    const after = lines[i + 1];
    const evalBefore = before[0]?.score ?? { cp: 0 };
    const evalAfter = after[0]?.score ?? { cp: 0 };
    const best = before[0]?.pv[0] ?? moveUci(m);
    const uci = moveUci(m);
    const isBest = best === uci;
    const winBefore = winFor(evalBefore, color);
    const winAfter = winFor(evalAfter, color);
    let loss = Math.max(0, winBefore - winAfter);
    if (isBest) loss = Math.min(loss, 1);
    const sec = before[1];
    const secondWin = sec && sec.pv[0] ? winFor(sec.score, color) : undefined;

    // sacrificio: dopo la mossa resta in presa un pezzo che prima non lo era
    const chB = new Chess(m.before);
    const chA = new Chess(m.after);
    const hb = hangingPieces(chB, color).reduce((a, h) => a + VAL[h.piece], 0);
    const ha = hangingPieces(chA, color);
    const haVal = ha.reduce((a, h) => a + VAL[h.piece], 0);
    const gained = m.captured ? VAL[m.captured] : 0;
    const maxHang = Math.max(0, ...ha.map((h) => VAL[h.piece]));
    const sacrifice = haVal - hb >= 2 && maxHang - gained >= 2 && !m.promotion;
    const sacPiece = sacrifice ? ha.sort((a, b) => VAL[b.piece] - VAL[a.piece])[0]?.piece : undefined;
    const prev = i > 0 ? moves[i - 1] : null;
    const recapture = !!(prev?.captured && m.captured && prev.to === m.to);
    const prevLoss = i > 0 ? out[i - 1].loss : undefined;
    const missedMate = !!mateFor(evalBefore, color) && (mateFor(evalBefore, color) ?? 99) <= 3 && !mateFor(evalAfter, color);

    const cls = classify({
      isBest, loss, winBefore, winAfter, secondWin, prevLoss,
      book: i < 24 && inBook(sans.slice(0, i + 1)),
      sacrifice, recapture, missedMate,
    });
    const phase = phaseOf(m.before, i + 1);
    const ex = explain({
      san: m.san, color, cls, fenBefore: m.before, fenAfter: m.after,
      bestSan: sanOf(m.before, best), pv: before[0]?.pv ?? [], replyPv: after[0]?.pv ?? [],
      evalBefore, evalAfter, opening: opening?.name, sacPiece,
    });
    const clock = clocks.get(m.after);
    const tags = [...ex.tags];
    if (isSerious(cls)) {
      tags.push(phase);
      if (clock !== undefined && timeBase && clock < Math.max(15, timeBase * 0.1)) tags.push('tempo');
    }
    out.push({
      ply: i + 1, san: m.san, uci, color, fenBefore: m.before, fenAfter: m.after,
      evalBefore, evalAfter, best, bestSan: sanOf(m.before, best),
      pv: (before[0]?.pv ?? []).slice(0, 12), replyPv: (after[0]?.pv ?? []).slice(0, 12),
      second: sec && sec.pv[0] ? { uci: sec.pv[0], san: sanOf(m.before, sec.pv[0]), score: sec.score } : undefined,
      winBefore, winAfter, loss, accuracy: moveAccuracy(loss), cls, phase, clock,
      explain: ex.text, tags,
    });
  }
  const acc = (c: Color) => gameAccuracy(out.filter((x) => x.color === c).map((x) => x.accuracy));
  return { moves: out, accuracy: { w: acc('w'), b: acc('b') }, depth, opening: opening?.name };
}

export function timeBaseOf(tc?: string) {
  if (!tc) return undefined;
  const b = parseInt(tc.split('+')[0], 10);
  return Number.isFinite(b) && b > 0 ? b : undefined;
}

/** analizza una partita salvata e crea gli "errori da ripassare" */
export async function analyzeGameRec(g: GameRec, engine: Engine, depth: number, onProgress?: (p: Progress) => void) {
  const { moves, clocks } = parseGame(g.pgn);
  const analysis = await analyzeMoves(moves, clocks, engine, depth, onProgress, timeBaseOf(g.timeControl));
  await db.games.update(g.id!, { analysis, analyzedAt: Date.now(), opening: g.opening || analysis.opening });
  if (g.userColor) {
    const opp = g.userColor === 'w' ? g.black : g.white;
    await db.mistakes.where('gameId').equals(g.id!).delete();
    const now = Date.now();
    const recs = analysis.moves
      .filter((m) => m.color === g.userColor && isSerious(m.cls) && m.best !== m.uci)
      .map((m) => ({
        gameId: g.id!, ply: m.ply, fen: m.fenBefore, color: m.color, played: m.san, best: m.best, bestSan: m.bestSan,
        pv: m.pv, cls: m.cls, tags: m.tags, explain: m.explain, opponent: opp, due: now, interval: 0, reps: 0, lapses: 0, created: now,
      }));
    if (recs.length) await db.mistakes.bulkAdd(recs);
  }
  return analysis;
}

// ---------- coda di analisi in background ----------
type Listener = (s: QueueState) => void;
export interface QueueState { pending: number[]; current: number | null; progress: Progress | null }
class AnalysisQueue {
  private state: QueueState = { pending: [], current: null, progress: null };
  private listeners = new Set<Listener>();
  private running = false;
  get snapshot() {
    return this.state;
  }
  subscribe(fn: Listener) {
    this.listeners.add(fn);
    fn(this.state);
    return () => void this.listeners.delete(fn);
  }
  private emit() {
    this.state = { ...this.state, pending: [...this.state.pending] };
    this.listeners.forEach((f) => f(this.state));
  }
  add(ids: number[], front = false) {
    const fresh = ids.filter((id) => id !== this.state.current && !this.state.pending.includes(id));
    this.state.pending = front ? [...fresh, ...this.state.pending] : [...this.state.pending, ...fresh];
    this.emit();
    this.run();
  }
  clear() {
    this.state.pending = [];
    this.emit();
  }
  private async run() {
    if (this.running) return;
    this.running = true;
    const engine = getEngine('coda');
    while (this.state.pending.length) {
      const id = this.state.pending.shift()!;
      this.state.current = id;
      this.state.progress = { done: 0, total: 1 };
      this.emit();
      try {
        const g = await db.games.get(id);
        if (g) {
          const { depth } = await getSettings();
          engine.newGame();
          await analyzeGameRec(g, engine, depth, (p) => {
            this.state.progress = p;
            this.emit();
          });
        }
      } catch (e) {
        console.error('analisi fallita', id, e);
      }
      this.state.current = null;
      this.state.progress = null;
      this.emit();
    }
    this.running = false;
  }
}
export const queue = new AnalysisQueue();

/** fen iniziale reale di una partita (per PGN con posizione) */
export function startFenOf(pgn: string) {
  return parseGame(pgn).startFen;
}
