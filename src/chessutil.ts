import { Chess, type Move, type Square } from 'chess.js';
import type { Cls, Color, Phase, Score } from './db';

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
export const VAL: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
export const NOME: Record<string, string> = { p: 'pedone', n: 'cavallo', b: 'alfiere', r: 'torre', q: 'donna', k: 're' };
const ART: Record<string, string> = { p: 'il pedone', n: 'il cavallo', b: "l'alfiere", r: 'la torre', q: 'la donna', k: 'il re' };
export const conArticolo = (p: string) => ART[p] ?? p;

export const other = (c: Color): Color => (c === 'w' ? 'b' : 'w');
export const turnOf = (fen: string): Color => fen.split(' ')[1] as Color;
export const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));

// ---------- valutazioni ----------
export function winPct(s: Score): number {
  if (s.mate !== undefined) return s.mate > 0 ? 100 : 0;
  const cp = clamp(s.cp ?? 0, -1000, 1000);
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
}
export const winFor = (s: Score, c: Color) => (c === 'w' ? winPct(s) : 100 - winPct(s));
/** matto a favore di c (numero di mosse) oppure null */
export function mateFor(s: Score, c: Color): number | null {
  if (s.mate === undefined) return null;
  const m = c === 'w' ? s.mate : -s.mate;
  return m > 0 ? m : null;
}
export function moveAccuracy(loss: number) {
  return clamp(103.1668 * Math.exp(-0.04354 * loss) - 3.1669 + 1, 0, 100);
}
export function gameAccuracy(accs: number[]) {
  if (!accs.length) return 0;
  const mean = accs.reduce((a, b) => a + b, 0) / accs.length;
  const harm = accs.length / accs.reduce((a, b) => a + 1 / Math.max(b, 5), 0);
  return (mean + harm) / 2;
}
export function scoreText(s: Score): string {
  if (s.mate !== undefined) return (s.mate > 0 ? '#' : '#-') + Math.abs(s.mate);
  const cp = s.cp ?? 0;
  if (Math.abs(cp) >= 10000) return cp > 0 ? '1-0' : '0-1';
  const v = cp / 100;
  return (v > 0 ? '+' : '') + v.toFixed(Math.abs(v) >= 10 ? 0 : 1);
}
/** barra di valutazione: frazione 0..1 per il Bianco */
export function evalBarFraction(s: Score) {
  if (s.mate !== undefined) return s.mate > 0 ? 1 : 0;
  if ((s.cp ?? 0) >= 10000) return 1;
  if ((s.cp ?? 0) <= -10000) return 0;
  return clamp(winPct(s) / 100, 0.03, 0.97);
}

// ---------- mosse ----------
export function parseUci(uci: string) {
  return { from: uci.slice(0, 2) as Square, to: uci.slice(2, 4) as Square, promotion: uci.length > 4 ? uci[4] : undefined };
}
export const moveUci = (m: Move) => m.from + m.to + (m.promotion ?? '');
export function tryMove(chess: Chess, uci: string): Move | null {
  try {
    return chess.move(parseUci(uci));
  } catch {
    return null;
  }
}
export function uciLineToSan(fen: string, ucis: string[], max = 99): string[] {
  const c = new Chess(fen);
  const out: string[] = [];
  for (const u of ucis.slice(0, max)) {
    const m = tryMove(c, u);
    if (!m) break;
    out.push(m.san);
  }
  return out;
}
export function sanOf(fen: string, uci: string) {
  return uciLineToSan(fen, [uci], 1)[0] ?? uci;
}
const FIG: Record<string, string> = { K: '♚\uFE0E', Q: '♛\uFE0E', R: '♜\uFE0E', B: '♝\uFE0E', N: '♞\uFE0E' };
export const figurine = (san: string) => san.replace(/^[KQRBN]|=[QRBN]/g, (x) => (x[0] === '=' ? '=' + FIG[x[1]] : FIG[x]));

/** "12. ♞f3 ♝e7 13. …" a partire dal FEN */
export function formatLine(fen: string, sans: string[]): string {
  const parts = fen.split(' ');
  let n = parseInt(parts[5] || '1', 10);
  let white = parts[1] === 'w';
  const out: string[] = [];
  sans.forEach((s, i) => {
    if (white) out.push(`${n}.`);
    else if (i === 0) out.push(`${n}…`);
    out.push(figurine(s));
    if (!white) n++;
    white = !white;
  });
  return out.join(' ');
}
export function moveLabel(ply: number, san: string) {
  const n = Math.ceil(ply / 2);
  return ply % 2 === 1 ? `${n}. ${figurine(san)}` : `${n}… ${figurine(san)}`;
}

// ---------- materiale e fasi ----------
export function material(fen: string) {
  const res = { w: 0, b: 0 };
  for (const ch of fen.split(' ')[0]) {
    const l = ch.toLowerCase();
    if (VAL[l] === undefined) continue;
    if (ch === l) res.b += VAL[l];
    else res.w += VAL[l];
  }
  return res;
}
export const materialDiff = (fen: string, c: Color) => {
  const m = material(fen);
  return c === 'w' ? m.w - m.b : m.b - m.w;
};
export function nonPawnMaterial(fen: string) {
  let t = 0;
  for (const ch of fen.split(' ')[0]) {
    const l = ch.toLowerCase();
    if ('nbrq'.includes(l) && /[a-z]/i.test(ch)) t += VAL[l];
  }
  return t;
}
export function phaseOf(fen: string, ply: number): Phase {
  const np = nonPawnMaterial(fen);
  if (np <= 26) return 'finale';
  if (ply <= 20) return 'apertura';
  return 'mediogioco';
}
export const FASE_NOME: Record<Phase, string> = { apertura: 'Apertura', mediogioco: 'Mediogioco', finale: 'Finale' };

/** cambio di materiale per `c` seguendo la linea, con un minimo di "quiescenza" */
export function lineSwing(fen: string, ucis: string[], c: Color) {
  const ch = new Chess(fen);
  const start = materialDiff(fen, c);
  const captured: { piece: string; color: Color; square: string; ply: number }[] = [];
  let i = 0;
  for (; i < ucis.length && i < 8; i++) {
    if (i >= 4) {
      const p = parseUci(ucis[i]);
      if (!ch.get(p.to)) break;
    }
    const m = tryMove(ch, ucis[i]);
    if (!m) break;
    if (m.captured) captured.push({ piece: m.captured, color: other(m.color), square: m.to, ply: i });
  }
  return { delta: materialDiff(ch.fen(), c) - start, captured, plies: i };
}

/** pezzi di `c` (valore ≥ 3) attaccati e non sufficientemente difesi */
export function hangingPieces(ch: Chess, c: Color): { sq: Square; piece: string }[] {
  const out: { sq: Square; piece: string }[] = [];
  const board = ch.board();
  for (const row of board)
    for (const p of row) {
      if (!p || p.color !== c || p.type === 'k' || p.type === 'p') continue;
      const att = ch.attackers(p.square, other(c));
      if (!att.length) continue;
      const def = ch.attackers(p.square, c);
      const vals = att.map((s) => ch.get(s)!.type).map((t) => (t === 'k' ? (def.length ? 99 : 0) : VAL[t]));
      const minAtt = Math.min(...vals);
      if (minAtt === 99) continue;
      if (!def.length || minAtt < VAL[p.type]) out.push({ sq: p.square, piece: p.type });
    }
  return out;
}

/** pezzi avversari attaccati dal pezzo su sq che valgono più di lui o sono indifesi (+ il re) */
export function forkTargets(ch: Chess, sq: Square): string[] {
  const p = ch.get(sq);
  if (!p) return [];
  const opp = other(p.color);
  const out: string[] = [];
  for (const row of ch.board())
    for (const t of row) {
      if (!t || t.color !== opp || t.type === 'p') continue;
      if (!ch.attackers(t.square, p.color).includes(sq)) continue;
      const defended = ch.attackers(t.square, opp).length > 0;
      if (t.type === 'k' || VAL[t.type] > VAL[p.type] || !defended) out.push(t.type);
    }
  return out;
}

/** valutazione a parole dal punto di vista di c */
export function evalWords(s: Score, c: Color): string {
  const mine = mateFor(s, c), theirs = mateFor(s, other(c));
  if (mine) return 'con matto forzato';
  if (theirs) return 'in cui subisci matto';
  const cp = (s.cp ?? 0) * (c === 'w' ? 1 : -1);
  if (cp >= 300) return 'vinta';
  if (cp >= 150) return 'nettamente migliore';
  if (cp >= 50) return 'leggermente migliore';
  if (cp > -50) return 'pari';
  if (cp > -150) return 'leggermente peggiore';
  if (cp > -300) return 'nettamente peggiore';
  return 'persa';
}

const lista = (xs: string[]) => (xs.length <= 1 ? xs.join('') : xs.slice(0, -1).join(', ') + ' e ' + xs[xs.length - 1]);
const punti = (n: number) => `${n} punt${n === 1 ? 'o' : 'i'} di materiale`;

// ---------- classificazione ----------
export interface ClassifyIn {
  isBest: boolean;
  loss: number;
  winBefore: number;
  winAfter: number;
  secondWin?: number;
  prevLoss?: number;
  book: boolean;
  sacrifice: boolean;
  recapture: boolean;
  missedMate: boolean;
}
export function classify(x: ClassifyIn): Cls {
  if (x.book && x.loss < 5) return 'libro';
  if (x.sacrifice && (x.isBest || x.loss < 2) && x.winAfter >= 45 && x.winBefore < 96) return 'brillante';
  if (x.isBest && x.secondWin !== undefined && !x.recapture && x.winBefore - x.secondWin >= 15 && x.winBefore < 96 && x.winAfter > 30)
    return 'grande';
  if (x.isBest) return 'migliore';
  const missed = (x.prevLoss ?? 0) >= 10 && x.loss >= 8 && x.winBefore >= 60;
  if ((missed || x.missedMate) && x.winAfter >= 40) return 'mancata';
  if (x.loss >= 20) return 'svarione';
  if (x.loss >= 10) return 'errore';
  if (x.loss >= 5) return 'imprecisione';
  if (x.loss >= 2) return 'buona';
  return 'ottima';
}

export const CLS_INFO: Record<Cls, { nome: string; colore: string; simbolo: string }> = {
  brillante: { nome: 'Brillante', colore: '#26c2a3', simbolo: '!!' },
  grande: { nome: 'Grande mossa', colore: '#5c8bb0', simbolo: '!' },
  migliore: { nome: 'Migliore', colore: '#81b64c', simbolo: '' },
  ottima: { nome: 'Ottima', colore: '#96bc4b', simbolo: '' },
  buona: { nome: 'Buona', colore: '#95af8a', simbolo: '' },
  libro: { nome: 'Teoria', colore: '#a88865', simbolo: '' },
  imprecisione: { nome: 'Imprecisione', colore: '#f7c631', simbolo: '?!' },
  errore: { nome: 'Errore', colore: '#ffa459', simbolo: '?' },
  mancata: { nome: 'Occasione mancata', colore: '#ff7769', simbolo: '' },
  svarione: { nome: 'Svarione', colore: '#fa412d', simbolo: '??' },
};
export const CLS_ORDER: Cls[] = ['brillante', 'grande', 'migliore', 'ottima', 'buona', 'libro', 'imprecisione', 'errore', 'mancata', 'svarione'];
export const isBad = (c: Cls) => c === 'imprecisione' || c === 'errore' || c === 'mancata' || c === 'svarione';
export const isSerious = (c: Cls) => c === 'errore' || c === 'mancata' || c === 'svarione';

export const TAG_NOME: Record<string, string> = {
  pezzo_in_presa: 'Pezzi lasciati in presa',
  tattica_subita: 'Tattiche subite',
  forchetta: 'Forchette subite',
  tattica_mancata: 'Tattiche non viste',
  matto_mancato: 'Matti non visti',
  matto_subito: 'Matti concessi',
  tempo: 'Errori in zeitnot',
  apertura: 'Errori in apertura',
  mediogioco: 'Errori nel mediogioco',
  finale: 'Errori nel finale',
};

// ---------- spiegazioni ----------
export interface ExplainIn {
  san: string;
  color: Color;
  cls: Cls;
  fenBefore: string;
  fenAfter: string;
  bestSan: string;
  pv: string[];
  replyPv: string[];
  evalBefore: Score;
  evalAfter: Score;
  opening?: string;
  sacPiece?: string;
}
export function explain(m: ExplainIn): { text: string; tags: string[] } {
  const tags: string[] = [];
  const opp = other(m.color);
  const bestLine = uciLineToSan(m.fenBefore, m.pv, 6);
  const replyLine = uciLineToSan(m.fenAfter, m.replyPv, 6);
  const mateBefore = mateFor(m.evalBefore, m.color);
  const mateAfterMine = mateFor(m.evalAfter, m.color);
  const mateAgainst = mateFor(m.evalAfter, opp);

  switch (m.cls) {
    case 'brillante':
      return { text: `Brillante! Offri ${m.sacPiece ? conArticolo(m.sacPiece) : 'materiale'}, ma la posizione regge: l'avversario non può approfittarne.`, tags };
    case 'grande':
      return { text: `Grande mossa: era l'unica che teneva la posizione, le alternative peggioravano molto.`, tags };
    case 'libro':
      return { text: `Mossa di teoria${m.opening ? ` (${m.opening})` : ''}.`, tags };
    case 'migliore':
      return { text: mateAfterMine ? `La mossa migliore: matto in ${mateAfterMine}.` : 'È la mossa migliore secondo il motore.', tags };
    case 'ottima':
      return { text: `Ottima mossa. Il motore preferiva di pochissimo ${figurine(m.bestSan)}.`, tags };
    case 'buona':
      return { text: `Buona mossa, ma ${figurine(m.bestSan)} era più precisa.`, tags };
  }

  const label = { imprecisione: 'Imprecisione', errore: 'Errore', svarione: 'Svarione', mancata: 'Occasione mancata' }[m.cls as 'errore'];
  const parts: string[] = [];
  let bestMentioned = false;

  if (mateBefore && !mateAfterMine) {
    tags.push('matto_mancato');
    parts.push(`Avevi matto in ${mateBefore}: ${formatLine(m.fenBefore, bestLine)}.`);
    bestMentioned = true;
  } else if (mateAgainst && !mateFor(m.evalBefore, opp)) {
    tags.push('matto_subito');
    parts.push(`Ora l'avversario ha matto in ${mateAgainst}: ${formatLine(m.fenAfter, replyLine)}.`);
  } else {
    const sw = lineSwing(m.fenAfter, m.replyPv, m.color);
    const bestSw = lineSwing(m.fenBefore, m.pv, m.color);
    if (sw.delta <= -2) {
      const firstCap = sw.captured.find((c) => c.color === m.color);
      const reply = new Chess(m.fenAfter);
      const first = m.replyPv[0] ? tryMove(reply, m.replyPv[0]) : null;
      const fork = first ? forkTargets(reply, first.to) : [];
      if (first && fork.length >= 2) {
        tags.push('tattica_subita', 'forchetta');
        parts.push(`Permetti ${figurine(first.san)}, una forchetta che attacca ${lista(fork.map((f) => conArticolo(f)))}.`);
      } else if (first?.captured && firstCap && firstCap.ply === 0 && VAL[first.captured] >= 3) {
        tags.push('pezzo_in_presa');
        parts.push(`Lasci in presa ${conArticolo(first.captured)} in ${first.to}: dopo ${figurine(first.san)} perdi ${punti(-sw.delta)}.`);
      } else {
        tags.push('tattica_subita');
        parts.push(`Dopo ${formatLine(m.fenAfter, replyLine.slice(0, Math.max(2, sw.plies)))} perdi ${punti(-sw.delta)}.`);
      }
    }
    if (bestSw.delta >= 2 && bestSw.delta > sw.delta + 1) {
      tags.push('tattica_mancata');
      parts.push(`Con ${formatLine(m.fenBefore, bestLine.slice(0, Math.max(2, bestSw.plies)))} vincevi ${punti(bestSw.delta)}.`);
      bestMentioned = true;
    }
    if (!parts.length) {
      const w1 = evalWords(m.evalBefore, m.color), w2 = evalWords(m.evalAfter, m.color);
      const change = w1 === w2 ? `La posizione resta ${w2}, ma peggiora` : `Passi da una posizione ${w1} a una ${w2}`;
      if (m.cls === 'mancata') parts.push(`L'avversario aveva appena sbagliato e non ne approfitti. ${change} (${scoreText(m.evalBefore)} → ${scoreText(m.evalAfter)}).`);
      else parts.push(`${change} (${scoreText(m.evalBefore)} → ${scoreText(m.evalAfter)}).`);
      if (sw.delta === -1) parts.push(`Dopo ${figurine(replyLine[0] ?? '')} perdi un pedone.`);
      else if (replyLine[0]?.includes('+')) parts.push(`L'avversario risponde ${figurine(replyLine[0])} e prende l'iniziativa.`);
      if (phaseOf(m.fenBefore, 99) === 'finale' && /^K/.test(m.san)) parts.push('Nei finali ogni tempo del re conta.');
    }
  }
  if (!bestMentioned) {
    const how = m.bestSan.includes('#') ? ', che dà matto' : m.bestSan.includes('x') ? ', catturando' : m.bestSan.includes('+') ? ', con scacco' : '';
    parts.push(`Meglio era ${figurine(m.bestSan)}${how}${bestLine.length > 1 ? ` (${formatLine(m.fenBefore, bestLine.slice(0, 5))})` : ''}.`);
  }
  return { text: `${label}: ${parts.join(' ')}`, tags };
}

// ---------- aperture (nomi italiani, mosse in SAN) ----------
const RAW: [string, string, string][] = [
  ['Apertura Polacca', 'A00', 'b4'],
  ['Apertura Grob', 'A00', 'g4'],
  ['Apertura Van ’t Kruijs', 'A00', 'e3'],
  ['Apertura Larsen', 'A01', 'b3'],
  ['Apertura Bird', 'A02', 'f4'],
  ['Bird: Gambetto From', 'A02', 'f4 e5'],
  ['Apertura Réti', 'A04', 'Nf3'],
  ['Réti: Attacco Indiano di Re', 'A07', 'Nf3 d5 g3'],
  ['Apertura Réti', 'A09', 'Nf3 d5 c4'],
  ['Partita Inglese', 'A10', 'c4'],
  ['Inglese: Anglo-Indiana', 'A15', 'c4 Nf6'],
  ['Inglese: Siciliana rovesciata', 'A20', 'c4 e5'],
  ['Inglese: Quattro Cavalli', 'A28', 'c4 e5 Nc3 Nf6 Nf3 Nc6'],
  ['Inglese: Simmetrica', 'A30', 'c4 c5'],
  ['Partita di Donna', 'A40', 'd4'],
  ['Gambetto Englund', 'A40', 'd4 e5'],
  ['Difesa Indiana', 'A45', 'd4 Nf6'],
  ['Attacco Trompowsky', 'A45', 'd4 Nf6 Bg5'],
  ['Sistema Londra', 'A46', 'd4 Nf6 Bf4'],
  ['Attacco Torre', 'A46', 'd4 Nf6 Nf3 e6 Bg5'],
  ['Difesa Indiana Antica', 'A53', 'd4 Nf6 c4 d6'],
  ['Gambetto Budapest', 'A51', 'd4 Nf6 c4 e5'],
  ['Difesa Benoni', 'A56', 'd4 Nf6 c4 c5'],
  ['Gambetto Benko', 'A57', 'd4 Nf6 c4 c5 d5 b5'],
  ['Benoni Moderna', 'A60', 'd4 Nf6 c4 c5 d5 e6'],
  ['Difesa Olandese', 'A80', 'd4 f5'],
  ['Partita di Donna', 'D00', 'd4 d5'],
  ['Gambetto Blackmar-Diemer', 'D00', 'd4 d5 e4'],
  ['Sistema Jobava-Londra', 'D00', 'd4 d5 Nc3 Nf6 Bf4'],
  ['Sistema Londra', 'D02', 'd4 d5 Bf4'],
  ['Sistema Londra', 'D02', 'd4 d5 Nf3 Nf6 Bf4'],
  ['Attacco Colle', 'D05', 'd4 d5 Nf3 Nf6 e3'],
  ['Gambetto di Donna', 'D06', 'd4 d5 c4'],
  ['Difesa Čigorin', 'D07', 'd4 d5 c4 Nc6'],
  ['Controgambetto Albin', 'D08', 'd4 d5 c4 e5'],
  ['Difesa Slava', 'D10', 'd4 d5 c4 c6'],
  ['Difesa Semi-Slava', 'D43', 'd4 d5 c4 c6 Nf3 Nf6 Nc3 e6'],
  ['Gambetto di Donna Accettato', 'D20', 'd4 d5 c4 dxc4'],
  ['Gambetto di Donna Rifiutato', 'D30', 'd4 d5 c4 e6'],
  ['GDR: Difesa Tarrasch', 'D32', 'd4 d5 c4 e6 Nc3 c5'],
  ['GDR: Variante classica', 'D35', 'd4 d5 c4 e6 Nc3 Nf6'],
  ['Difesa Grünfeld', 'D80', 'd4 Nf6 c4 g6 Nc3 d5'],
  ['Apertura Catalana', 'E01', 'd4 Nf6 c4 e6 g3'],
  ['Difesa Bogo-Indiana', 'E11', 'd4 Nf6 c4 e6 Nf3 Bb4+'],
  ['Difesa Ovest-Indiana', 'E12', 'd4 Nf6 c4 e6 Nf3 b6'],
  ['Difesa Nimzo-Indiana', 'E20', 'd4 Nf6 c4 e6 Nc3 Bb4'],
  ['Difesa Est-Indiana', 'E60', 'd4 Nf6 c4 g6'],
  ['Est-Indiana: Variante classica', 'E90', 'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Nf3 O-O'],
  ['Partita di Re', 'B00', 'e4'],
  ['Difesa Nimzowitsch', 'B00', 'e4 Nc6'],
  ['Difesa Owen', 'B00', 'e4 b6'],
  ['Difesa Scandinava', 'B01', 'e4 d5'],
  ['Scandinava: 3…Da5', 'B01', 'e4 d5 exd5 Qxd5 Nc3 Qa5'],
  ['Scandinava: 3…Dd6', 'B01', 'e4 d5 exd5 Qxd5 Nc3 Qd6'],
  ['Difesa Alekhine', 'B02', 'e4 Nf6'],
  ['Difesa Moderna', 'B06', 'e4 g6'],
  ['Difesa Pirc', 'B07', 'e4 d6'],
  ['Difesa Pirc', 'B07', 'e4 d6 d4 Nf6 Nc3 g6'],
  ['Difesa Caro-Kann', 'B10', 'e4 c6'],
  ['Caro-Kann: Due Cavalli', 'B11', 'e4 c6 Nc3 d5 Nf3'],
  ['Caro-Kann: Avanzata', 'B12', 'e4 c6 d4 d5 e5'],
  ['Caro-Kann: Cambio', 'B13', 'e4 c6 d4 d5 exd5 cxd5'],
  ['Caro-Kann: Attacco Panov', 'B14', 'e4 c6 d4 d5 exd5 cxd5 c4'],
  ['Caro-Kann: Classica', 'B18', 'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5'],
  ['Difesa Siciliana', 'B20', 'e4 c5'],
  ['Siciliana: Gambetto Smith-Morra', 'B21', 'e4 c5 d4 cxd4 c3'],
  ['Siciliana: Alapin', 'B22', 'e4 c5 c3'],
  ['Siciliana: Chiusa', 'B23', 'e4 c5 Nc3'],
  ['Siciliana: Attacco Grand Prix', 'B23', 'e4 c5 Nc3 Nc6 f4'],
  ['Difesa Siciliana', 'B27', 'e4 c5 Nf3'],
  ['Siciliana: Rossolimo', 'B30', 'e4 c5 Nf3 Nc6 Bb5'],
  ['Siciliana Aperta', 'B32', 'e4 c5 Nf3 Nc6 d4'],
  ['Siciliana: Sveshnikov', 'B33', 'e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 Nf6 Nc3 e5'],
  ['Siciliana: Dragone Accelerato', 'B34', 'e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 g6'],
  ['Siciliana Aperta', 'B40', 'e4 c5 Nf3 e6 d4'],
  ['Siciliana: Kan', 'B41', 'e4 c5 Nf3 e6 d4 cxd4 Nxd4 a6'],
  ['Siciliana: Taimanov', 'B44', 'e4 c5 Nf3 e6 d4 cxd4 Nxd4 Nc6'],
  ['Siciliana: Attacco Moscow', 'B51', 'e4 c5 Nf3 d6 Bb5+'],
  ['Siciliana Aperta', 'B53', 'e4 c5 Nf3 d6 d4'],
  ['Siciliana: Classica', 'B56', 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 Nc6'],
  ['Siciliana: Dragone', 'B70', 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 g6'],
  ['Siciliana: Scheveningen', 'B80', 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 e6'],
  ['Siciliana: Najdorf', 'B90', 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6'],
  ['Difesa Francese', 'C00', 'e4 e6'],
  ['Francese: Cambio', 'C01', 'e4 e6 d4 d5 exd5'],
  ['Francese: Avanzata', 'C02', 'e4 e6 d4 d5 e5'],
  ['Francese: Tarrasch', 'C03', 'e4 e6 d4 d5 Nd2'],
  ['Francese: Rubinstein', 'C10', 'e4 e6 d4 d5 Nc3 dxe4'],
  ['Francese: Classica', 'C11', 'e4 e6 d4 d5 Nc3 Nf6'],
  ['Francese: Winawer', 'C15', 'e4 e6 d4 d5 Nc3 Bb4'],
  ['Partita Aperta', 'C20', 'e4 e5'],
  ['Gambetto Danese', 'C21', 'e4 e5 d4 exd4 c3'],
  ['Partita del Centro', 'C22', 'e4 e5 d4 exd4 Qxd4'],
  ["Partita dell'Alfiere", 'C23', 'e4 e5 Bc4'],
  ['Partita Viennese', 'C25', 'e4 e5 Nc3'],
  ['Gambetto di Re', 'C30', 'e4 e5 f4'],
  ['Gambetto di Re Accettato', 'C33', 'e4 e5 f4 exf4'],
  ['Partita Aperta: 2.Cf3', 'C40', 'e4 e5 Nf3'],
  ['Gambetto Lettone', 'C40', 'e4 e5 Nf3 f5'],
  ['Difesa Philidor', 'C41', 'e4 e5 Nf3 d6'],
  ['Difesa Petrov', 'C42', 'e4 e5 Nf3 Nf6'],
  ['Gambetto Stafford', 'C42', 'e4 e5 Nf3 Nf6 Nxe5 Nc6'],
  ['Apertura Ponziani', 'C44', 'e4 e5 Nf3 Nc6 c3'],
  ['Gambetto Scozzese', 'C44', 'e4 e5 Nf3 Nc6 d4 exd4 Bc4'],
  ['Partita Scozzese', 'C45', 'e4 e5 Nf3 Nc6 d4 exd4 Nxd4'],
  ['Partita dei Tre Cavalli', 'C46', 'e4 e5 Nf3 Nc6 Nc3'],
  ['Partita dei Quattro Cavalli', 'C47', 'e4 e5 Nf3 Nc6 Nc3 Nf6'],
  ['Partita Italiana', 'C50', 'e4 e5 Nf3 Nc6 Bc4'],
  ['Difesa Ungherese', 'C50', 'e4 e5 Nf3 Nc6 Bc4 Be7'],
  ['Gambetto Evans', 'C51', 'e4 e5 Nf3 Nc6 Bc4 Bc5 b4'],
  ['Giuoco Piano', 'C53', 'e4 e5 Nf3 Nc6 Bc4 Bc5'],
  ['Giuoco Piano: 4.c3', 'C54', 'e4 e5 Nf3 Nc6 Bc4 Bc5 c3'],
  ['Giuoco Pianissimo', 'C54', 'e4 e5 Nf3 Nc6 Bc4 Bc5 d3'],
  ['Difesa dei Due Cavalli', 'C55', 'e4 e5 Nf3 Nc6 Bc4 Nf6'],
  ['Due Cavalli: 4.Cg5', 'C57', 'e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5'],
  ['Due Cavalli: Contrattacco Traxler', 'C57', 'e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 Bc5'],
  ['Due Cavalli: Attacco Fegatello', 'C57', 'e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5 Nxd5 Nxf7'],
  ['Partita Spagnola', 'C60', 'e4 e5 Nf3 Nc6 Bb5'],
  ['Spagnola: Schliemann', 'C63', 'e4 e5 Nf3 Nc6 Bb5 f5'],
  ['Spagnola: Difesa Berlinese', 'C65', 'e4 e5 Nf3 Nc6 Bb5 Nf6'],
  ['Spagnola: Variante di cambio', 'C68', 'e4 e5 Nf3 Nc6 Bb5 a6 Bxc6'],
  ['Spagnola: Difesa Morphy', 'C70', 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4'],
  ['Spagnola Aperta', 'C80', 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Nxe4'],
  ['Spagnola Chiusa', 'C84', 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7'],
  ['Spagnola: Attacco Marshall', 'C89', 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 O-O c3 d5'],
];
export const OPENINGS = RAW.map(([name, eco, moves]) => ({ name, eco, sans: moves.split(' ') }));

const strip = (s: string) => s.replace(/[+#]/g, '');
function isPrefix(line: string[], game: string[]) {
  if (line.length > game.length) return false;
  for (let i = 0; i < line.length; i++) if (strip(line[i]) !== strip(game[i])) return false;
  return true;
}
export function detectOpening(sans: string[]): { name: string; eco: string; plies: number } | null {
  let best: (typeof OPENINGS)[number] | null = null;
  for (const o of OPENINGS) if (isPrefix(o.sans, sans) && (!best || o.sans.length > best.sans.length)) best = o;
  return best ? { name: best.name, eco: best.eco, plies: best.sans.length } : null;
}
/** la sequenza è dentro una linea teorica nota? */
export function inBook(sans: string[]): boolean {
  return OPENINGS.some((o) => o.sans.length >= sans.length && isPrefix(sans, o.sans));
}
/** mosse teoriche successive, con le aperture a cui portano */
export function bookNext(sans: string[]): { san: string; names: string[] }[] {
  const map = new Map<string, Set<string>>();
  for (const o of OPENINGS) {
    if (o.sans.length <= sans.length || !isPrefix(sans, o.sans)) continue;
    const s = o.sans[sans.length];
    if (!map.has(s)) map.set(s, new Set());
    map.get(s)!.add(o.name);
  }
  return [...map.entries()].map(([san, n]) => ({ san, names: [...n] }));
}
const FAMIGLIE: Record<string, string> = {
  Siciliana: 'Difesa Siciliana', 'Siciliana Aperta': 'Difesa Siciliana', 'Caro-Kann': 'Difesa Caro-Kann', Francese: 'Difesa Francese',
  Spagnola: 'Partita Spagnola', 'Spagnola Aperta': 'Partita Spagnola', 'Spagnola Chiusa': 'Partita Spagnola', Scandinava: 'Difesa Scandinava',
  Inglese: 'Partita Inglese', 'Due Cavalli': 'Difesa dei Due Cavalli', GDR: 'Gambetto di Donna Rifiutato', 'Est-Indiana': 'Difesa Est-Indiana',
  Réti: 'Apertura Réti', Bird: 'Apertura Bird', 'Benoni Moderna': 'Difesa Benoni', 'Giuoco Piano': 'Partita Italiana',
  'Giuoco Pianissimo': 'Partita Italiana', 'Partita Aperta': 'Partita Aperta',
};
/** raggruppa le varianti nella famiglia (es. "Siciliana: Najdorf" → "Difesa Siciliana") */
export function openingFamily(name: string) {
  const base = name.split(':')[0].trim();
  return FAMIGLIE[base] ?? base;
}
