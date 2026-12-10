import { Chess } from 'chess.js';
import type { Engine, Line } from './engine';
import type { BotStyle } from './profile';
import { bookNext, moveUci, nonPawnMaterial, materialDiff, openingFamily, START_FEN, tryMove, turnOf, winFor } from './chessutil';

export interface BotChoice {
  uci: string;
  source: 'libro' | 'motore' | 'svista';
  lines: Line[];
  opening?: string;
}

const rnd = () => Math.random();
function pickWeighted<T>(items: T[], w: number[]): T {
  const tot = w.reduce((a, b) => a + b, 0);
  let r = rnd() * tot;
  for (let i = 0; i < items.length; i++) {
    r -= w[i];
    if (r <= 0) return items[i];
  }
  return items[items.length - 1];
}

/** parametri di forza in funzione dell'Elo simulato */
export function strength(elo: number) {
  const e = Math.max(250, Math.min(3000, elo));
  return {
    depth: e < 800 ? 5 : e < 1100 ? 7 : e < 1400 ? 9 : e < 1700 ? 11 : e < 2000 ? 13 : e < 2300 ? 15 : 18,
    multipv: e >= 2400 ? 1 : 6,
    temp: Math.max(0.25, 14 * Math.exp(-(e - 400) / 420)),
    blunder: Math.max(0, Math.min(0.22, 0.22 * Math.exp(-(e - 400) / 380))),
    book: e < 700 ? 0.4 : e < 1000 ? 0.75 : 0.95,
  };
}

export async function botMove(engine: Engine, game: Chess, elo: number, style?: BotStyle | null, forcedOpening?: string | null): Promise<BotChoice> {
  const fen = game.fen();
  const c = turnOf(fen);
  const st = strength(elo);
  const hist = game.history();
  const startStd = (game.getHeaders().FEN || START_FEN) === START_FEN;

  // 1) teoria: segue le aperture, preferendo quelle in cui l'utente va peggio
  if (startStd && hist.length < 18 && (forcedOpening || rnd() < st.book)) {
    const cands = bookNext(hist).filter((b) => {
      const t = new Chess(fen);
      try {
        t.move(b.san);
        return true;
      } catch {
        return false;
      }
    });
    if (cands.length) {
      const target = forcedOpening ? [forcedOpening] : style?.aperture ?? [];
      const pref = cands.filter((b) => b.names.some((n) => target.some((t) => openingFamily(n) === t || n.startsWith(t))));
      const pool = pref.length && (forcedOpening || rnd() < 0.75) ? pref : cands;
      const choice = pool[Math.floor(rnd() * pool.length)];
      const t = new Chess(fen);
      const m = t.move(choice.san);
      return { uci: moveUci(m), source: 'libro', lines: [], opening: choice.names[0] };
    }
  }

  // 2) motore con errori "umani" calibrati sull'Elo
  const lines = (await engine.analyse(fen, { depth: st.depth, multipv: st.multipv })).filter((l) => l.pv.length);
  const legal = game.moves({ verbose: true });
  if (!lines.length) {
    const m = legal[Math.floor(rnd() * legal.length)];
    return { uci: moveUci(m), source: 'motore', lines };
  }
  if (st.blunder > 0 && rnd() < st.blunder) {
    if (elo < 900) {
      const m = legal[Math.floor(rnd() * legal.length)];
      return { uci: moveUci(m), source: 'svista', lines };
    }
    if (lines.length > 1) return { uci: lines[1 + Math.floor(rnd() * (lines.length - 1))].pv[0], source: 'svista', lines };
  }
  const best = winFor(lines[0].score, c);
  const weights = lines.map((l) => {
    let loss = best - winFor(l.score, c);
    if (style && loss <= 5) loss -= styleBonus(fen, l.pv[0], style);
    return Math.exp(-Math.max(0, loss) / st.temp);
  });
  const pick = pickWeighted(lines, weights);
  return { uci: pick.pv[0], source: 'motore', lines };
}

/** bonus per le mosse che portano l'utente sul suo terreno più debole */
function styleBonus(fen: string, uci: string, s: BotStyle) {
  const t = new Chess(fen);
  const me = turnOf(fen);
  const mv = tryMove(t, uci);
  if (!mv) return 0;
  let b = 0;
  if (s.tattica > 0) {
    const replies = t.moves({ verbose: true });
    const tension = replies.filter((r) => r.captured || r.san.includes('+')).length;
    b += s.tattica * Math.min(4, tension * 0.5);
  }
  if (s.finale > 0 && mv.captured && Math.abs(materialDiff(fen, me)) <= 1 && nonPawnMaterial(fen) > 20) b += s.finale * 3;
  return b;
}
