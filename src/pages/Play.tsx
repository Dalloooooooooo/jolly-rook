import { useEffect, useRef, useState } from 'react';
import { Bot, Cpu, FlaskConical, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Flag, Handshake, Lightbulb, RotateCcw, ShieldAlert, Shuffle, Undo2, UserRound } from 'lucide-react';
import { ClsIcon, PieceIcon } from '../icons';
import { Chess, type Move } from 'chess.js';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, getRating, updateRating, type Cls, type Color } from '../db';
import { getEngine, type Line } from '../engine';
import { botMove } from '../bot';
import { botStyleFrom, computeProfile, type BotStyle } from '../profile';
import { queue } from '../analysis';
import {
  CLS_INFO, conArticolo, detectOpening, explain, figurine, lineSwing, mateFor, material, other, OPENINGS, openingFamily,
  sanOf, scoreText, tryMove, winFor,
} from '../chessutil';
import { CapitanoCard, fattiPosizione, ultimeMosse, valutazione, type Commento } from '../capitano';
import { descriviMossa } from '../racconto';
import { arrow, Board, EvalBar, fmtClock, go, MoveList, playSound, soundFor, useInterval, useRoute, useSettings, type DrawShape } from '../ui';

const TCS = [
  { id: 'none', label: 'Senza orologio', base: 0, inc: 0 },
  { id: '5+3', label: '5 + 3', base: 300, inc: 3 },
  { id: '10+0', label: '10 min', base: 600, inc: 0 },
  { id: '15+10', label: '15 + 10', base: 900, inc: 10 },
  { id: '30+0', label: '30 min', base: 1800, inc: 0 },
];
interface CoachMsg { kind: 'errore' | 'ok' | 'info' | 'minaccia' | 'aiuto'; text: string; id: number }
interface Pending { text: string; cls: Cls; best: string; reply?: string }
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const FAMIGLIE_APERTURE = [...new Set(OPENINGS.map((o) => openingFamily(o.name)))].sort();

export default function Play() {
  const route = useRoute();
  const settings = useSettings();
  const rating = useLiveQuery(() => getRating('play'), [], { r: 1000, n: 0 });
  const [phase, setPhase] = useState<'setup' | 'playing' | 'over'>('setup');
  const [opt, setOpt] = useState({ color: 'random' as Color | 'random', mode: 'adattivo' as 'adattivo' | 'fisso', elo: 1200, tc: 'none', coach: true, opening: '' });

  const game = useRef(new Chess());
  const [fen, setFen] = useState(game.current.fen());
  const [lastMove, setLastMove] = useState<[string, string] | null>(null);
  const [uc, setUc] = useState<Color>('w');
  const [botElo, setBotElo] = useState(1200);
  const [busy, setBusy] = useState<'' | 'bot' | 'coach'>('');
  const [msgs, setMsgs] = useState<CoachMsg[]>([]);
  const [pending, setPending] = useState<Pending | null>(null);
  const [shapes, setShapes] = useState<DrawShape[]>([]);
  const [hint, setHint] = useState(0);
  const [posEval, setPosEval] = useState<{ fen: string; lines: Line[] } | null>(null);
  const [clock, setClock] = useState<{ w: number; b: number } | null>(null);
  const [result, setResult] = useState<{ result: string; reason: string; gameId?: number; delta?: number } | null>(null);
  const [opening, setOpening] = useState('');
  const [showEval, setShowEval] = useState(false);
  const [confirmResign, setConfirmResign] = useState(false);
  const [commento, setCommento] = useState<Commento | null>(null);
  const [partitaN, setPartitaN] = useState(0);
  const [vista, setVista] = useState<number | null>(null); // semimossa che stai guardando (null = posizione attuale)
  // a partita finita: variante di prova a partire da una semimossa della partita (non cambia la partita)
  const [prova, setProva] = useState<{ base: number; fens: string[]; sans: string[]; last: [string, string][]; caps: (string | null)[]; idx: number } | null>(null);
  const [provaEval, setProvaEval] = useState<{ fen: string; line: Line | null } | null>(null);
  const mosseUtente = useRef(0);
  const consigliRef = useRef<string[]>([]);

  const R = useRef({ uc: 'w' as Color, elo: 1200, phase: 'setup', coach: true, style: null as BotStyle | null, forced: null as string | null, inc: 0, takebacks: 0, hints: 0, gen: 0, pos: null as { fen: string; lines: Line[] } | null });
  const msgId = useRef(0);
  const say = (kind: CoachMsg['kind'], text: string) => setMsgs((m) => [{ kind, text, id: ++msgId.current }, ...m].slice(0, 8));

  useEffect(() => {
    const ap = route.query.get('apertura');
    const col = route.query.get('colore') as Color | null;
    if (ap) setOpt((o) => ({ ...o, opening: ap, color: col || o.color }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => setShowEval(settings.showEvalInPlay), [settings.showEvalInPlay]);

  // ---------- orologio ----------
  useInterval(
    () => {
      setClock((c) => {
        if (!c) return c;
        const t = game.current.turn();
        return { ...c, [t]: c[t] - 0.1 };
      });
    },
    phase === 'playing' && clock && !pending ? 100 : null,
  );
  useEffect(() => {
    if (!clock || R.current.phase !== 'playing') return;
    const t = game.current.turn();
    if (clock[t] <= 0) {
      const opp = other(t);
      const oppMat = material(game.current.fen())[opp];
      finish(oppMat === 0 ? '1/2-1/2' : t === 'w' ? '0-1' : '1-0', 'tempo scaduto');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clock]);

  // ---------- meccanica ----------
  function applyMove(uci: string): Move | null {
    const g = game.current;
    const m = tryMove(g, uci);
    if (!m) return null;
    playSound(soundFor(m.san) as 'move', settings.sound);
    if (R.current.inc) setClock((c) => (c ? { ...c, [m.color]: c[m.color as Color] + R.current.inc } : c));
    setFen(g.fen());
    setLastMove([m.from, m.to]);
    const op = detectOpening(g.history());
    if (op) setOpening(op.name);
    return m;
  }

  function checkOver() {
    const g = game.current;
    if (g.isCheckmate()) return finish(g.turn() === 'w' ? '0-1' : '1-0', 'scacco matto'), true;
    if (g.isStalemate()) return finish('1/2-1/2', 'stallo'), true;
    if (g.isInsufficientMaterial()) return finish('1/2-1/2', 'materiale insufficiente'), true;
    if (g.isThreefoldRepetition()) return finish('1/2-1/2', 'triplice ripetizione'), true;
    if (g.isDraw()) return finish('1/2-1/2', 'regola delle 50 mosse'), true;
    return false;
  }

  async function finish(res: string, reason: string) {
    if (R.current.phase !== 'playing') return;
    R.current.phase = 'over';
    R.current.gen++;
    setPhase('over');
    setBusy('');
    setPending(null);
    getEngine('gioco').cancelAll();
    playSound('end', settings.sound);
    const g = game.current;
    const u = R.current.uc;
    const me = settings.chesscomUser || 'Io';
    const bot = 'Computer';
    const userScore = res === '1/2-1/2' ? 0.5 : (res === '1-0') === (u === 'w') ? 1 : 0;
    if (g.history().length < 4) {
      setResult({ result: res, reason: reason + ' — partita troppo breve, non salvata' });
      return;
    }
    const d = new Date();
    const tc = TCS.find((t) => t.id === opt.tc)!;
    g.setHeader('Event', 'Allenamento contro il computer');
    g.setHeader('Site', 'THEROOOK!');
    g.setHeader('Date', `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`);
    g.setHeader('White', u === 'w' ? me : bot);
    g.setHeader('Black', u === 'b' ? me : bot);
    g.setHeader('Result', res);
    g.setHeader('WhiteElo', String(Math.round(u === 'w' ? rating.r : R.current.elo)));
    g.setHeader('BlackElo', String(Math.round(u === 'b' ? rating.r : R.current.elo)));
    g.setHeader('TimeControl', tc.base ? `${tc.base}+${tc.inc}` : '-');
    g.setHeader('Termination', reason);
    if (R.current.takebacks) g.setHeader('Annullamenti', String(R.current.takebacks));
    const id = await db.games.add({
      key: 'app:' + Date.now(), source: 'app', pgn: g.pgn(), white: u === 'w' ? me : bot, black: u === 'b' ? me : bot,
      whiteElo: u === 'w' ? Math.round(rating.r) : R.current.elo, blackElo: u === 'b' ? Math.round(rating.r) : R.current.elo,
      userColor: u, result: res, userScore, date: Date.now(), timeClass: 'computer', timeControl: tc.base ? `${tc.base}+${tc.inc}` : undefined,
      opening: detectOpening(g.history())?.name, termination: reason, botElo: R.current.elo,
    });
    const r = await updateRating('play', R.current.elo, userScore);
    if (settings.autoAnalyze) queue.add([id], true);
    setResult({ result: res, reason, gameId: id, delta: r.delta });
    const esito = res === '1/2-1/2' ? 'patta' : (res === '1-0') === (R.current.uc === 'w') ? "l'allievo ha vinto" : "l'allievo ha perso";
    setCommento({ key: `fine-${R.current.gen}`, prompt: `La partita è finita: ${esito} (${reason}). Saluta l'allievo con una frase sul risultato e un consiglio per la prossima partita.` });
  }

  async function analyseUserTurn() {
    const f = game.current.fen();
    const lines = await getEngine('analisi').analyse(f, { depth: 13 });
    if (game.current.fen() === f && lines.length) {
      R.current.pos = { fen: f, lines };
      setPosEval(R.current.pos);
    }
  }

  async function botTurn() {
    const gen = R.current.gen;
    setBusy('bot');
    const t0 = performance.now();
    const choice = await botMove(getEngine('gioco'), game.current, R.current.elo, R.current.style, R.current.forced);
    await sleep(Math.max(0, 350 + Math.random() * 650 - (performance.now() - t0)));
    if (gen !== R.current.gen || R.current.phase !== 'playing') return;
    const m = applyMove(choice.uci);
    setBusy('');
    if (!m) return;
    if (choice.source === 'libro' && choice.opening && R.current.coach) say('info', `Il computer segue la teoria: ${choice.opening}.`);
    if (checkOver()) return;
    analyseUserTurn();
  }

  /** l'insegnante commenta (solo le mosse interessanti, per non parlare troppo) */
  async function commentaMossa(o: { fenBefore: string; fenAfter: string; m: Move; bl: Line[] | null; al: Line[] | null; inSospeso: boolean; gen: number }) {
    if (!settings.aiOn) return;
    const eng = getEngine('analisi');
    const bl = o.bl ?? (await eng.analyse(o.fenBefore, { depth: 11 }));
    const al = o.al ?? (await eng.analyse(o.fenAfter, { depth: 11 }));
    if (o.gen !== R.current.gen) return;
    const u = R.current.uc;
    const eb = bl[0]?.score, ea = al[0]?.score, best = bl[0]?.pv[0];
    if (!eb || !ea || !best) return;
    const uci = o.m.from + o.m.to + (o.m.promotion ?? '');
    const loss = Math.max(0, winFor(eb, u) - winFor(ea, u));
    const n = ++mosseUtente.current;
    const migliore = best === uci;
    const notevole = loss >= 5 || !!o.m.captured || o.m.san.includes('+') || n === 1 || n % 4 === 0 || (migliore && Math.random() < 0.35);
    if (!notevole) return;
    const giudizio = migliore ? 'la mossa migliore' : loss < 2 ? 'buona, quasi come la migliore' : loss < 5 ? 'accettabile' : loss < 10 ? "un'imprecisione" : loss < 20 ? 'un errore' : 'un grave errore (svarione)';
    const fatti = [
      `L'allievo ha appena giocato: ${descriviMossa(o.fenBefore, uci, 'lui')}.`,
      `Giudizio del motore su questa mossa: ${giudizio}.`,
      !migliore && loss >= 5 && !o.inSospeso ? `Era meglio: ${descriviMossa(o.fenBefore, best, 'lui')}.` : '',
      loss >= 10 && al[0]?.pv[0] ? `Ora l'avversario può rispondere così: ${descriviMossa(o.fenAfter, al[0].pv[0], 'lui')}.` : '',
      `Prima della mossa la posizione dell'allievo era ${valutazione(eb, u)}, ora è ${valutazione(ea, u)}.`,
      o.inSospeso ? "L'allievo ora può riprovare la mossa: NON dirgli quale mossa era migliore, dagli solo un indizio su cosa guardare." : '',
    ].filter(Boolean).join('\n');
    setCommento({ key: `${o.gen}-${o.fenAfter}`, prompt: `${fatti}\n\nCommenta in una o due frasi la mossa dell'allievo.` });
  }

  function contestoPartita() {
    const g = game.current;
    const u = R.current.uc;
    const pe = R.current.pos?.fen === g.fen() ? R.current.pos.lines : null;
    const sans = g.history();
    return [
      `L'allievo gioca col ${u === 'w' ? 'Bianco' : 'Nero'} contro il computer (forza circa ${R.current.elo}).`,
      opening ? `Apertura: ${opening}.` : '',
      sans.length ? `Ultime mosse: ${ultimeMosse(sans, u, 4)}.` : 'La partita non è ancora iniziata.',
      `Tocca ${g.turn() === u ? "all'allievo" : "all'avversario"}.`,
      pe?.[0] ? `Valutazione del motore: posizione ${valutazione(pe[0].score, u)} per l'allievo.` : '',
      pe?.[0]?.pv[0] && g.turn() === u ? `Mossa migliore secondo il motore (rivelala solo se l'allievo la chiede esplicitamente): ${descriviMossa(g.fen(), pe[0].pv[0], 'lui')}.` : '',
      ...fattiPosizione(g.fen(), u, sans.length),
      consigliRef.current.length ? `Abitudini su cui l'allievo si sta allenando (collegati a queste quando è utile): ${consigliRef.current.join('; ')}.` : '',
    ].filter(Boolean).join('\n');
  }

  async function onUserMove(uci: string) {
    const g = game.current;
    if (R.current.phase !== 'playing' || pending || busy || g.turn() !== R.current.uc) {
      setFen(g.fen());
      return;
    }
    const fenBefore = g.fen();
    const before = R.current.pos?.fen === fenBefore ? R.current.pos.lines : null;
    const m = applyMove(uci);
    if (!m) return;
    setShapes([]);
    setHint(0);
    if (checkOver()) return;
    const gen = R.current.gen;
    if (R.current.coach) {
      setBusy('coach');
      const eng = getEngine('analisi');
      const bl = before ?? (await eng.analyse(fenBefore, { depth: 12 }));
      const al = await eng.analyse(g.fen(), { depth: 12 });
      if (gen !== R.current.gen) return;
      setBusy('');
      const eb = bl[0]?.score, ea = al[0]?.score, best = bl[0]?.pv[0];
      if (eb && ea && best) {
        const u = R.current.uc;
        const loss = Math.max(0, winFor(eb, u) - winFor(ea, u));
        if (loss >= 10 && best !== uci) {
          const cls: Cls = loss >= 20 ? 'svarione' : 'errore';
          const ex = explain({ san: m.san, color: u, cls, fenBefore, fenAfter: g.fen(), bestSan: sanOf(fenBefore, best), pv: bl[0].pv, replyPv: al[0]?.pv ?? [], evalBefore: eb, evalAfter: ea });
          setPending({ text: ex.text, cls, best, reply: al[0]?.pv[0] });
          commentaMossa({ fenBefore, fenAfter: g.fen(), m, bl, al, inSospeso: true, gen });
          if (al[0]?.pv[0]) setShapes([arrow(al[0].pv[0], 'red')]);
          playSound('ko', settings.sound);
          return;
        }
        if (best === uci && Math.random() < 0.3) say('ok', `${figurine(m.san)}: la mossa migliore.`);
        commentaMossa({ fenBefore, fenAfter: g.fen(), m, bl, al, inSospeso: false, gen });
      }
    } else commentaMossa({ fenBefore, fenAfter: g.fen(), m, bl: before, al: null, inSospeso: false, gen });
    botTurn();
  }

  // ---------- comandi ----------
  async function start() {
    const g = new Chess();
    game.current = g;
    const u: Color = opt.color === 'random' ? (Math.random() < 0.5 ? 'w' : 'b') : opt.color;
    const elo = opt.mode === 'adattivo' ? Math.round(rating.r) : opt.elo;
    let style: BotStyle | null = null;
    const [games, att] = await Promise.all([db.games.toArray(), db.attempts.toArray()]);
    const prof = computeProfile(games, att);
    consigliRef.current = prof.consigli.slice(0, 3).map((c) => `${c.titolo} (${c.come})`);
    if (opt.mode === 'adattivo') style = botStyleFrom(prof, u);
    const tc = TCS.find((t) => t.id === opt.tc)!;
    R.current = { ...R.current, uc: u, elo, phase: 'playing', coach: opt.coach, style, forced: opt.opening || null, inc: tc.inc, takebacks: 0, hints: 0, gen: R.current.gen + 1, pos: null };
    setUc(u);
    setBotElo(elo);
    setFen(g.fen());
    setLastMove(null);
    setPending(null);
    setShapes([]);
    setHint(0);
    setResult(null);
    setPosEval(null);
    setOpening('');
    setClock(tc.base ? { w: tc.base, b: tc.base } : null);
    setMsgs([]);
    setVista(null);
    setCommento(null);
    setPartitaN((n) => n + 1);
    mosseUtente.current = 0;
    getEngine('gioco').newGame();
    setPhase('playing');
    const extra: string[] = [];
    if (style && (style.tattica > 0.3 || style.finale > 0.3 || style.aperture.length))
      extra.push('Ho studiato le tue partite: cercherò posizioni ' + [style.tattica > 0.3 && 'tattiche', style.finale > 0.3 && 'che portano al finale', style.aperture.length && `di ${style.aperture.slice(0, 2).join(' / ')}`].filter(Boolean).join(', ') + '.');
    if (opt.opening) extra.push(`Il computer proverà a portare la partita nella ${opt.opening}.`);
    say('info', `Giochi col ${u === 'w' ? 'Bianco' : 'Nero'} contro il computer (≈${elo}). ${opt.coach ? 'L’allenatore ti avvisa quando sbagli.' : ''} ${extra.join(' ')}`);
    if (u === 'b') setTimeout(botTurn, 400);
    else analyseUserTurn();
  }

  function retry() {
    const g = game.current;
    g.undo();
    R.current.takebacks++;
    setFen(g.fen());
    const h = g.history({ verbose: true });
    setLastMove(h.length ? [h[h.length - 1].from, h[h.length - 1].to] : null);
    setPending(null);
    setShapes([]);
    say('aiuto', 'Riprova: cerca una mossa migliore.');
    analyseUserTurn();
  }
  function continueAnyway() {
    setPending(null);
    setShapes([]);
    botTurn();
  }
  function undo() {
    if (R.current.phase !== 'playing') return;
    const g = game.current;
    if (!g.history().length) return;
    R.current.gen++;
    getEngine('gioco').cancelAll();
    setBusy('');
    setPending(null);
    if (g.turn() === R.current.uc) {
      g.undo();
      g.undo();
    } else g.undo();
    R.current.takebacks++;
    setFen(g.fen());
    const h = g.history({ verbose: true });
    setLastMove(h.length ? [h[h.length - 1].from, h[h.length - 1].to] : null);
    setShapes([]);
    setHint(0);
    if (g.turn() !== R.current.uc) setTimeout(botTurn, 300);
    else analyseUserTurn();
  }
  async function showHint() {
    const g = game.current;
    if (R.current.phase !== 'playing' || g.turn() !== R.current.uc || pending) return;
    let pe = R.current.pos;
    if (!pe || pe.fen !== g.fen()) {
      setBusy('coach');
      const lines = await getEngine('analisi').analyse(g.fen(), { depth: 13 });
      setBusy('');
      pe = { fen: g.fen(), lines };
      R.current.pos = pe;
    }
    const best = pe.lines[0]?.pv[0];
    if (!best) return;
    R.current.hints++;
    const lvl = Math.min(2, hint + 1);
    setHint(lvl);
    const piece = g.get(best.slice(0, 2) as never);
    if (lvl === 1) {
      setShapes([{ orig: best.slice(0, 2) as never, brush: 'green' }]);
      say('aiuto', `Indizio: muovi ${piece ? conArticolo(piece.type) : 'il pezzo cerchiato'} da ${best.slice(0, 2)}.`);
    } else {
      setShapes([arrow(best, 'green')]);
      say('aiuto', `La mossa migliore è ${figurine(sanOf(g.fen(), best))}.`);
    }
  }
  async function showThreat() {
    const g = game.current;
    if (R.current.phase !== 'playing') return;
    if (g.inCheck()) return say('minaccia', 'Sei sotto scacco: prima devi pararlo!');
    const parts = g.fen().split(' ');
    parts[1] = parts[1] === 'w' ? 'b' : 'w';
    parts[3] = '-';
    const nf = parts.join(' ');
    try {
      new Chess(nf);
    } catch {
      return;
    }
    setBusy('coach');
    const lines = await getEngine('analisi').analyse(nf, { depth: 12 });
    setBusy('');
    const mv = lines[0]?.pv[0];
    if (!mv) return;
    const opp = other(R.current.uc);
    const san = figurine(sanOf(nf, mv));
    const mate = mateFor(lines[0].score, opp);
    const sw = lineSwing(nf, lines[0].pv, opp);
    setShapes([arrow(mv, 'red')]);
    say('minaccia', mate ? `Attenzione: l'avversario minaccia matto in ${mate} iniziando con ${san}!` : sw.delta >= 2 ? `L'avversario minaccia ${san}, che gli farebbe vincere materiale.` : `Nessuna minaccia seria. La mossa più fastidiosa dell'avversario sarebbe ${san}.`);
  }
  async function offerDraw() {
    const g = game.current;
    const lines = R.current.pos?.fen === g.fen() ? R.current.pos.lines : await getEngine('analisi').analyse(g.fen(), { depth: 12 });
    const w = lines[0] ? winFor(lines[0].score, other(R.current.uc)) : 50;
    if (g.history().length >= 40 && w < 58) finish('1/2-1/2', 'patta d’accordo');
    else say('info', 'Il computer rifiuta la patta.');
  }

  // ---------- vista ----------
  const orientation = uc === 'w' ? 'white' : 'black';
  const verbose = game.current.history({ verbose: true });
  const hist = verbose.map((m) => m.san);
  const nPly = hist.length;
  const vPly = vista !== null && vista < nPly ? vista : nPly; // semimossa mostrata
  const inVista = vPly < nPly;
  const shownFen = inVista ? (vPly === 0 ? verbose[0].before : verbose[vPly - 1].after) : fen;
  const shownLast: [string, string] | null = inVista ? (vPly > 0 ? [verbose[vPly - 1].from, verbose[vPly - 1].to] : null) : lastMove;
  const vai = (p: number) => {
    setProva(null);
    setVista(p >= nPly ? null : Math.max(0, p));
  };
  const boardFen = prova ? prova.fens[prova.idx] : shownFen;
  const boardLast = prova ? (prova.idx > 0 ? prova.last[prova.idx - 1] : shownLast) : shownLast;
  /** frecce avanti/indietro: dentro la variante si muovono nella variante */
  const passo = (d: -1 | 1) => {
    if (prova) {
      const i = prova.idx + d;
      if (i < 0) return vai(prova.base - 1);
      if (i <= prova.sans.length) setProva({ ...prova, idx: i });
      return;
    }
    vai(vPly + d);
  };
  function onProvaMove(uci: string) {
    const c = new Chess(boardFen);
    const m = tryMove(c, uci);
    if (!m) return;
    playSound(soundFor(m.san) as 'move', settings.sound);
    const p = prova ?? { base: vPly, fens: [shownFen], sans: [], last: [] as [string, string][], caps: [] as (string | null)[], idx: 0 };
    const k = p.idx;
    setProva({ base: p.base, fens: [...p.fens.slice(0, k + 1), c.fen()], sans: [...p.sans.slice(0, k), m.san], last: [...p.last.slice(0, k), [m.from, m.to]], caps: [...p.caps.slice(0, k), m.captured ? m.color + m.captured : null], idx: k + 1 });
  }
  function rispostaMotore() {
    const uci = provaEval?.fen === boardFen ? provaEval.line?.pv[0] : undefined;
    if (uci) onProvaMove(uci);
  }
  // valutazione del motore nella variante
  useEffect(() => {
    if (!prova || phase !== 'over') return;
    const f = boardFen;
    let vivo = true;
    const eng = getEngine('analisi');
    eng.cancelAll();
    setProvaEval({ fen: f, line: null });
    if (new Chess(f).isGameOver()) return;
    eng.analyse(f, { depth: 14 }).then((l) => vivo && setProvaEval({ fen: f, line: l[0] ?? null }));
    return () => {
      vivo = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [boardFen, !!prova, phase]);
  useEffect(() => {
    if (phase !== 'over') setProva(null);
  }, [phase]);
  const provaLine = prova && provaEval?.fen === boardFen ? provaEval.line : null;
  const R2 = useRef({ vPly, nPly, phase, passo, vai });
  R2.current = { vPly, nPly, phase, passo, vai };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (R2.current.phase === 'setup' || t.tagName === 'INPUT' || t.tagName === 'TEXTAREA') return;
      const { nPly: n, passo: ps, vai: va } = R2.current;
      if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
      e.preventDefault();
      if (e.key === 'ArrowLeft') ps(-1);
      else if (e.key === 'ArrowRight') ps(1);
      else va(e.key === 'ArrowUp' ? 0 : n);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  // pezzi catturati da ciascun colore fino alla mossa mostrata
  const presi: Record<Color, string[]> = { w: [], b: [] };
  verbose.slice(0, vPly).forEach((m) => {
    if (m.captured) presi[m.color as Color].push(m.captured);
  });
  if (prova) prova.caps.slice(0, prova.idx).forEach((x) => x && presi[x[0] as Color].push(x[1]));
  const ORD = 'qrbnp';
  (['w', 'b'] as Color[]).forEach((c) => presi[c].sort((a, b) => ORD.indexOf(a) - ORD.indexOf(b)));
  const mat = material(boardFen);
  const diff = mat.w - mat.b;
  const oppColor = other(uc);
  const strip = (c: Color, top: boolean) => {
    const name = c === uc ? (settings.chesscomUser || 'Tu') : `Computer`;
    const elo = c === uc ? Math.round(rating.r) : botElo;
    const adv = c === 'w' ? diff : -diff;
    const active = phase === 'playing' && game.current.turn() === c;
    return (
      <div className={`player ${top ? 'top' : 'bottom'}`}>
        <div className={`avatar ${c === uc ? 'me' : 'bot'}`}>{c === uc ? <UserRound size={20} /> : <Bot size={20} />}</div>
        <div className="pname">
          {name} <span className="muted">({phase === 'setup' && c !== uc ? '?' : elo})</span>
          {c !== uc && busy === 'bot' && <span className="thinking">sta pensando…</span>}
          {(presi[c].length > 0 || adv > 0) && (
            <span className="captured" title="Pezzi catturati">
              {presi[c].map((p, i) => (
                <span key={i} className={`cap-p ${i > 0 && presi[c][i - 1] === p ? 'stack' : ''}`}>
                  <PieceIcon piece={p as 'p'} color={other(c)} size={18} />
                </span>
              ))}
              {adv > 0 && <span className="adv">+{adv}</span>}
            </span>
          )}
        </div>
        {clock && <div className={`clock ${active ? 'on' : ''} ${clock[c] < 20 ? 'low' : ''}`}>{fmtClock(clock[c])}</div>}
      </div>
    );
  };

  return (
    <div className={`play-layout ${phase === 'setup' ? 'setup-mode' : ''}`}>
      <div className="board-col">
        {strip(oppColor, true)}
        <div className="board-row">
          {((showEval && phase !== 'setup') || prova) && <EvalBar score={prova ? provaLine?.score ?? { cp: 0 } : posEval?.lines[0]?.score ?? { cp: 0 }} orientation={orientation} />}
          <Board
            fen={boardFen}
            orientation={orientation}
            movable={phase === 'over' ? 'both' : phase === 'playing' && !pending && !inVista ? orientation : null}
            lastMove={boardLast}
            shapes={prova ? (provaLine?.pv[0] ? [arrow(provaLine.pv[0], 'blue')] : []) : inVista ? [] : shapes}
            onMove={phase === 'over' ? onProvaMove : onUserMove}
          />
        </div>
        {strip(uc, false)}
        {phase !== 'setup' && (
          <div className={`navbar ${inVista || prova ? 'in-vista' : ''}`}>
            <button className="btn" onClick={() => vai(0)} disabled={vPly === 0} aria-label="Inizio"><ChevronsLeft size={20} /></button>
            <button className="btn" onClick={() => passo(-1)} disabled={!prova && vPly === 0} aria-label="Indietro"><ChevronLeft size={20} /></button>
            <button className="btn" onClick={() => passo(1)} disabled={prova ? prova.idx >= prova.sans.length : !inVista} aria-label="Avanti"><ChevronRight size={20} /></button>
            <button className={`btn ${inVista || prova ? 'primary' : ''}`} onClick={() => vai(nPly)} disabled={!inVista && !prova} aria-label="Posizione attuale"><ChevronsRight size={20} />{(inVista || prova) && ' Torna alla partita'}</button>
          </div>
        )}
      </div>

      <aside className="panel">
        {phase === 'setup' ? (
          <div className="setup">
            <h2>Gioca contro il computer</h2>
            <label className="field">
              <span>Avversario</span>
              <div className="seg">
                <button className={opt.mode === 'adattivo' ? 'on' : ''} onClick={() => setOpt({ ...opt, mode: 'adattivo' })}>Adattivo</button>
                <button className={opt.mode === 'fisso' ? 'on' : ''} onClick={() => setOpt({ ...opt, mode: 'fisso' })}>Livello fisso</button>
              </div>
            </label>
            {opt.mode === 'adattivo' ? (
              <p className="muted small">
                Gioca al tuo livello (≈{Math.round(rating.r)}) e lo segue partita dopo partita. Studia i tuoi punti deboli e ti porta su quel terreno.
              </p>
            ) : (
              <label className="field">
                <span>Forza: ≈{opt.elo}</span>
                <input type="range" min={300} max={2800} step={50} value={opt.elo} onChange={(e) => setOpt({ ...opt, elo: +e.target.value })} />
              </label>
            )}
            <label className="field">
              <span>Colore</span>
              <div className="seg">
                {(['w', 'random', 'b'] as const).map((c) => (
                  <button key={c} className={opt.color === c ? 'on' : ''} onClick={() => setOpt({ ...opt, color: c })}>
                    {c === 'w' ? <><PieceIcon piece="k" color="w" /> Bianco</> : c === 'b' ? <><PieceIcon piece="k" color="b" /> Nero</> : <><Shuffle size={16} /> A caso</>}
                  </button>
                ))}
              </div>
            </label>
            <label className="field">
              <span>Tempo</span>
              <select value={opt.tc} onChange={(e) => setOpt({ ...opt, tc: e.target.value })}>
                {TCS.map((t) => (
                  <option key={t.id} value={t.id}>{t.label}</option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Apertura da allenare</span>
              <select value={opt.opening} onChange={(e) => setOpt({ ...opt, opening: e.target.value })}>
                <option value="">Qualsiasi</option>
                {FAMIGLIE_APERTURE.map((n) => (
                  <option key={n} value={n}>{n}</option>
                ))}
              </select>
            </label>
            <label className="check">
              <input type="checkbox" checked={opt.coach} onChange={(e) => setOpt({ ...opt, coach: e.target.checked })} />
              <span>
                <b>Allenatore</b> — ti ferma quando sbagli, spiega perché e ti fa riprovare
              </span>
            </label>
            <button className="btn primary big" onClick={start}>Inizia la partita</button>
          </div>
        ) : (
          <>
            <div className="panel-head">
              <div>
                <b>{opening || 'Partita in corso'}</b>
                <div className="muted small">Computer ≈{botElo} · {R.current.coach ? 'allenatore attivo' : 'senza allenatore'}</div>
              </div>
              <label className="check small">
                <input type="checkbox" checked={showEval} onChange={(e) => setShowEval(e.target.checked)} /> valutazione
              </label>
            </div>

            {pending && (
              <div className={`coach-alert ${pending.cls}`}>
                <div className="coach-title" style={{ color: CLS_INFO[pending.cls].colore }}>
                  <ClsIcon cls={pending.cls} size={22} /> {CLS_INFO[pending.cls].nome}
                </div>
                <p>{pending.text}</p>
                <div className="row gap">
                  <button className="btn primary" onClick={retry}><RotateCcw size={16} /> Riprova</button>
                  <button className="btn" onClick={() => setShapes([arrow(pending.best, 'green'), ...(pending.reply ? [arrow(pending.reply, 'red')] : [])])}>Mostra la migliore</button>
                  <button className="btn ghost" onClick={continueAnyway}>Continua così</button>
                </div>
              </div>
            )}

            {result && (
              <div className="result-box">
                <div className="result-big">{result.result === '1/2-1/2' ? '½–½' : result.result.replace('-', '–')}</div>
                <div>
                  {result.result === '1/2-1/2' ? 'Patta' : (result.result === '1-0') === (uc === 'w') ? 'Hai vinto!' : 'Hai perso'} · {result.reason}
                </div>
                {result.delta !== undefined && (
                  <div className="muted small">
                    Valutazione: {Math.round(rating.r)} ({result.delta >= 0 ? '+' : ''}
                    {Math.round(result.delta)})
                  </div>
                )}
                <div className="row gap center">
                  {result.gameId && <button className="btn primary" onClick={() => go(`#/revisione/${result.gameId}`)}>Rivedi la partita</button>}
                  <button className="btn" onClick={() => setPhase('setup')}>Nuova partita</button>
                </div>
              </div>
            )}

            {phase === 'over' && (
              <div className="prova-box">
                <div className="prova-head"><FlaskConical size={18} /> <b>{prova ? 'Variante di prova' : 'Prova altre mosse'}</b></div>
                {!prova ? (
                  <p className="muted small">Torna indietro con le frecce e muovi i pezzi sulla scacchiera (per entrambi i colori) per vedere cosa poteva succedere. La partita non cambia.</p>
                ) : (
                  <>
                    <div className="prova-line">
                      <span className="muted">Dalla mossa {Math.floor(prova.base / 2) + 1}{prova.base % 2 ? '…' : '.'}</span>{' '}
                      {prova.sans.map((san, i) => (
                        <button key={i} className={`prova-mv ${i + 1 === prova.idx ? 'on' : ''}`} onClick={() => setProva({ ...prova, idx: i + 1 })}>{figurine(san)}</button>
                      ))}
                    </div>
                    <div className="muted small">
                      {new Chess(boardFen).isCheckmate()
                        ? 'Scacco matto.'
                        : new Chess(boardFen).isGameOver()
                          ? 'Partita finita.'
                          : provaLine
                            ? `Motore: ${scoreText(provaLine.score)} · migliore ${figurine(sanOf(boardFen, provaLine.pv[0]))}`
                            : 'Il motore sta pensando…'}
                    </div>
                    <div className="row gap">
                      <button className="btn" onClick={rispostaMotore} disabled={!provaLine?.pv[0]}><Cpu size={16} /> Mossa del motore</button>
                      <button className="btn ghost" onClick={() => vai(prova.base)}>Annulla la variante</button>
                    </div>
                  </>
                )}
              </div>
            )}

            <div className="coach">
              {busy === 'coach' && <div className="coach-msg info">L’allenatore sta guardando la posizione…</div>}
              {msgs.map((m) => (
                <div key={m.id} className={`coach-msg ${m.kind}`}>{m.text}</div>
              ))}
            </div>

            <CapitanoCard
              key={partitaN}
              contesto={contestoPartita}
              commento={commento}
              suggerimenti={phase === 'playing' ? ['Come sto messo?', "Cosa vuole fare l'avversario?", 'Che piano seguo?'] : ['Dove ho sbagliato?']}
              vuoto="L’insegnante commenterà le tue mosse. Puoi anche fargli domande."
            />

            <MoveList moves={hist.map((san) => ({ san }))} ply={prova ? prova.base : vPly} onSelect={vai} />

            {phase === 'playing' && (
              <div className="toolbar">
                <button className="btn" onClick={showHint} disabled={!!busy || !!pending} title="Primo clic: quale pezzo. Secondo: la mossa."><Lightbulb size={16} /> Suggerimento</button>
                <button className="btn" onClick={showThreat} disabled={!!busy}><ShieldAlert size={16} /> Cosa minaccia?</button>
                <button className="btn" onClick={undo}><Undo2 size={16} /> Annulla</button>
                <button className="btn" onClick={offerDraw} disabled={!!busy}><Handshake size={16} /> Patta</button>
                <button className="btn danger" onClick={() => (confirmResign ? (setConfirmResign(false), finish(uc === 'w' ? '0-1' : '1-0', 'abbandono')) : (setConfirmResign(true), setTimeout(() => setConfirmResign(false), 3000)))}>
                  <Flag size={16} /> {confirmResign ? 'Sicuro? Clicca ancora' : 'Abbandona'}
                </button>
              </div>
            )}
          </>
        )}
      </aside>
    </div>
  );
}
