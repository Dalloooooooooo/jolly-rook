// Descrizioni a parole delle mosse, per i "momenti chiave" della revisione:
// invece di "5… ♞xd4" → "Alla 5ª mossa prendi il pedone in d4 con il cavallo, ma…"
import { Chess, type Move } from 'chess.js';
import type { Color, MoveAnalysis } from './db';
import { conArticolo, evalWords, forkTargets, lineSwing, mateFor, other, tryMove } from './chessutil';

type Forma = 'tu' | 'lui' | 'inf';
const VERBI = {
  prendere: { tu: 'prendi', lui: 'prende', inf: 'prendere' },
  spingere: { tu: 'spingi', lui: 'spinge', inf: 'spingere' },
  portare: { tu: 'porti', lui: 'porta', inf: 'portare' },
  arroccare: { tu: 'arrocchi', lui: 'arrocca', inf: 'arroccare' },
  promuovere: { tu: 'promuovi', lui: 'promuove', inf: 'promuovere' },
  dare: { tu: 'dai', lui: 'dà', inf: 'dare' },
};
const con = (p: string) => (p === 'b' ? "con l'alfiere" : `con ${conArticolo(p)}`);
const pronome = (p: string) => (p === 'r' || p === 'q' ? 'la' : 'lo');

/** "prendi il pedone in d4 con il cavallo, dando scacco" */
export function descriviMossa(fen: string, uci: string, forma: Forma): string {
  const ch = new Chess(fen);
  const m: Move | null = uci ? tryMove(ch, uci) : null;
  if (!m) return '';
  const v = (k: keyof typeof VERBI) => VERBI[k][forma];
  let s: string;
  if (m.flags.includes('k')) s = `${v('arroccare')} corto`;
  else if (m.flags.includes('q')) s = `${v('arroccare')} lungo`;
  else if (m.promotion) s = `${v('promuovere')} il pedone a ${m.promotion === 'q' ? 'donna' : conArticolo(m.promotion).replace(/^(il |la |l')/, '')} in ${m.to}${m.captured ? `, prendendo ${conArticolo(m.captured)}` : ''}`;
  else if (m.captured) s = `${v('prendere')} ${conArticolo(m.captured)} in ${m.to} ${con(m.piece)}`;
  else if (m.piece === 'p') s = `${v('spingere')} il pedone in ${m.to}`;
  else s = `${v('portare')} ${conArticolo(m.piece)} in ${m.to}`;
  if (m.san.includes('#')) s += ', dando scacco matto';
  else if (m.san.includes('+')) s += ', dando scacco';
  return s;
}

function materiale(n: number) {
  if (n <= 1) return 'un pedone';
  if (n === 2) return 'due pedoni';
  if (n === 3) return 'un pezzo';
  if (n === 4) return 'un pezzo e un pedone';
  if (n === 5) return "l'equivalente di una torre";
  return 'molto materiale';
}
const lista = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} e ${xs[xs.length - 1]}`);

/** Racconto in italiano di un momento chiave, senza notazione */
export function raccontaMossa(m: MoveAnalysis, userColor: Color | null): string {
  const n = Math.ceil(m.ply / 2);
  const mia = !userColor || m.color === userColor;
  const chi = mia ? '' : m.color === 'w' ? 'il Bianco ' : 'il Nero ';
  const forma: Forma = mia ? 'tu' : 'lui';
  const avv = mia ? "l'avversario" : m.color === 'w' ? 'il Nero' : 'il Bianco';
  const giocata = descriviMossa(m.fenBefore, m.uci, forma);
  const meglio = descriviMossa(m.fenBefore, m.best, 'inf');
  const apertura = `Alla ${n}ª mossa ${chi}${giocata}`;

  if (m.cls === 'brillante') return `${apertura}: un sacrificio che funziona, perché ${avv} non riesce ad approfittarne. Bellissima.`;
  if (m.cls === 'grande') return `${apertura}: era l'unica mossa che teneva la posizione, tutte le altre peggioravano molto.`;

  const parti: string[] = [];
  let migliorDetta = false;
  const opp = other(m.color);
  const mattoPrima = mateFor(m.evalBefore, m.color);
  const mattoContro = mateFor(m.evalAfter, opp);
  const io = mia ? 'ti' : 'gli';
  const V = (tu: string, lui: string) => (mia ? tu : lui);

  if (mattoPrima && !mateFor(m.evalAfter, m.color)) {
    parti.push(`ma così ${mia ? 'ti lasci' : 'si lascia'} sfuggire uno scacco matto in ${mattoPrima} mosse.`);
    if (meglio) parti.push(`Il matto cominciava così: ${meglio}.`);
    migliorDetta = true;
  } else if (mattoContro && !mateFor(m.evalBefore, opp)) {
    parti.push(`ma così ${avv} può dar${io} scacco matto in ${mattoContro} mosse.`);
  } else {
    const sw = lineSwing(m.fenAfter, m.replyPv, m.color);
    const swMeglio = lineSwing(m.fenBefore, m.pv, m.color);
    if (sw.delta <= -2) {
      const pos = new Chess(m.fenAfter);
      const prima = m.replyPv[0] ? tryMove(pos, m.replyPv[0]) : null;
      const forchetta = prima ? forkTargets(pos, prima.to) : [];
      const risposta = m.replyPv[0] ? descriviMossa(m.fenAfter, m.replyPv[0], 'lui') : '';
      if (prima && forchetta.length >= 2) {
        parti.push(`ma ${avv} risponde con una forchetta: ${risposta.replace(', dando scacco', ' con scacco')} e attacca insieme ${lista(forchetta.map(conArticolo))}.`);
      } else if (prima?.captured && sw.captured[0]?.ply === 0 && sw.captured[0].color === m.color && prima.captured !== 'p') {
        const appenaMosso = m.uci.slice(2, 4) === prima.to;
        const cosa = appenaMosso ? `ma lì ${conArticolo(prima.captured)} resta senza difesa` : `ma ${V('lasci', 'lascia')} ${conArticolo(prima.captured)} in ${prima.to} senza difesa`;
        parti.push(`${cosa}: ${avv} ${pronome(prima.captured)} prende e ${V('perdi', 'perde')} ${materiale(-sw.delta)}.`);
      } else if (risposta) {
        parti.push(`ma ${avv} ha una risposta forte (${risposta}) e alla fine dello scambio ${V('perdi', 'perde')} ${materiale(-sw.delta)}.`);
      }
    }
    if (swMeglio.delta >= 2 && swMeglio.delta > sw.delta + 1 && meglio) {
      parti.push(`${parti.length ? V('E poi potevi', 'E poi poteva') : V('ma potevi', 'ma poteva')} vincere ${materiale(swMeglio.delta)}: bastava ${meglio}.`);
      migliorDetta = true;
    }
    if (!parti.length) {
      const w1 = evalWords(m.evalBefore, m.color);
      const w2 = evalWords(m.evalAfter, m.color);
      if (m.cls === 'mancata') parts(`ma ${avv} aveva appena sbagliato e non ne ${V('approfitti', 'approfitta')}`);
      else parts(w1 === w2 ? `e la posizione, che era ${w1}, peggiora` : `e la posizione passa da ${w1} a ${w2}`);
      if (sw.delta === -1) parti.push(`Inoltre ${V('perdi', 'perde')} un pedone.`);
      const r = m.replyPv[0] ? tryMove(new Chess(m.fenAfter), m.replyPv[0]) : null;
      if (r?.san.includes('+')) parti.push(`${avv[0].toUpperCase() + avv.slice(1)} risponde con uno scacco e prende l'iniziativa.`);
    }
  }
  if (!migliorDetta && meglio) parti.push(`Era meglio ${meglio}.`);
  return `${apertura}, ${parti.join(' ')}`.replace(/\s+/g, ' ');

  function parts(t: string) {
    parti.push(`${t}.`);
  }
}
