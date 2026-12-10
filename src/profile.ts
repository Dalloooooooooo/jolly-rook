import type { Cls, Color, GameRec, Phase, PuzzleAttempt } from './db';
import { CLS_ORDER, gameAccuracy, openingFamily, TAG_NOME } from './chessutil';
import { TAG_TO_THEMES, themeName } from './puzzles';

export interface Weakness {
  key: string;
  titolo: string;
  testo: string;
  peso: number;
  azione: { label: string; href: string };
}
export interface Profile {
  games: number;
  analyzed: number;
  userMoves: number;
  w: number;
  d: number;
  l: number;
  acc: { all: number | null; w: number | null; b: number | null };
  trend: { id: number; date: number; acc: number; score: number | null }[];
  phase: Record<Phase, { acc: number | null; moves: number; serious: number }>;
  tagsPerGame: Record<string, number>;
  cls: Record<Cls, number>;
  openings: { name: string; color: Color; n: number; score: number; acc: number | null }[];
  tend: { castlePct: number; castleMove: number | null; earlyQueenPct: number; capturePct: number; checkPct: number; avgLen: number; longCastlePct: number };
  timeTrouble: number;
  themes: { theme: string; n: number; ok: number; pct: number }[];
  forze: string[];
  debolezze: Weakness[];
  stile: string[];
}

const pct = (a: number, b: number) => (b ? (100 * a) / b : 0);

export function computeProfile(all: GameRec[], attempts: PuzzleAttempt[]): Profile {
  const mine = all.filter((g) => g.userColor);
  const an = mine.filter((g) => g.analysis).sort((a, b) => a.date - b.date);
  const p: Profile = {
    games: mine.length, analyzed: an.length, userMoves: 0,
    w: mine.filter((g) => g.userScore === 1).length,
    d: mine.filter((g) => g.userScore === 0.5).length,
    l: mine.filter((g) => g.userScore === 0).length,
    acc: { all: null, w: null, b: null }, trend: [],
    phase: { apertura: { acc: null, moves: 0, serious: 0 }, mediogioco: { acc: null, moves: 0, serious: 0 }, finale: { acc: null, moves: 0, serious: 0 } },
    tagsPerGame: {}, cls: Object.fromEntries(CLS_ORDER.map((c) => [c, 0])) as Record<Cls, number>,
    openings: [], tend: { castlePct: 0, castleMove: null, earlyQueenPct: 0, capturePct: 0, checkPct: 0, avgLen: 0, longCastlePct: 0 },
    timeTrouble: 0, themes: [], forze: [], debolezze: [], stile: [],
  };

  const accAll: number[] = [], accW: number[] = [], accB: number[] = [];
  const phaseAcc: Record<Phase, number[]> = { apertura: [], mediogioco: [], finale: [] };
  const tagCount: Record<string, number> = {};
  let castled = 0, castleMoves: number[] = [], longCastle = 0, earlyQ = 0, caps = 0, checks = 0, lenSum = 0;

  for (const g of an) {
    const c = g.userColor!;
    const ms = g.analysis!.moves.filter((m) => m.color === c);
    p.userMoves += ms.length;
    const a = g.analysis!.accuracy[c];
    accAll.push(a);
    (c === 'w' ? accW : accB).push(a);
    p.trend.push({ id: g.id!, date: g.date, acc: a, score: g.userScore });
    for (const m of ms) {
      phaseAcc[m.phase].push(m.accuracy);
      p.phase[m.phase].moves++;
      if (m.cls === 'errore' || m.cls === 'svarione' || m.cls === 'mancata') p.phase[m.phase].serious++;
      p.cls[m.cls]++;
      for (const t of m.tags) if (t !== 'apertura' && t !== 'mediogioco' && t !== 'finale') tagCount[t] = (tagCount[t] || 0) + 1;
      if (m.san.includes('x')) caps++;
      if (m.san.includes('+')) checks++;
    }
    const ci = ms.findIndex((m) => m.san.startsWith('O-O'));
    if (ci >= 0) {
      castled++;
      castleMoves.push(ci + 1);
      if (ms[ci].san.startsWith('O-O-O')) longCastle++;
    }
    if (ms.slice(0, 8).some((m) => m.san.startsWith('Q'))) earlyQ++;
    lenSum += Math.ceil(g.analysis!.moves.length / 2);
  }
  const ga = (xs: number[]) => (xs.length ? gameAccuracy(xs) : null);
  p.acc = { all: accAll.length ? accAll.reduce((a, b) => a + b, 0) / accAll.length : null, w: accW.length ? accW.reduce((a, b) => a + b, 0) / accW.length : null, b: accB.length ? accB.reduce((a, b) => a + b, 0) / accB.length : null };
  for (const ph of ['apertura', 'mediogioco', 'finale'] as Phase[]) p.phase[ph].acc = ga(phaseAcc[ph]);
  for (const [t, n] of Object.entries(tagCount)) p.tagsPerGame[t] = an.length ? n / an.length : 0;
  p.timeTrouble = an.length ? (tagCount['tempo'] || 0) / an.length : 0;
  p.tend = {
    castlePct: pct(castled, an.length),
    castleMove: castleMoves.length ? castleMoves.reduce((a, b) => a + b, 0) / castleMoves.length : null,
    longCastlePct: pct(longCastle, castled),
    earlyQueenPct: pct(earlyQ, an.length),
    capturePct: pct(caps, p.userMoves),
    checkPct: pct(checks, p.userMoves),
    avgLen: an.length ? lenSum / an.length : 0,
  };

  // aperture per famiglia e colore
  const op = new Map<string, { name: string; color: Color; n: number; s: number; acc: number[] }>();
  for (const g of mine) {
    const name = g.opening || g.analysis?.opening;
    if (!name || g.userScore === null) continue;
    const fam = openingFamily(name);
    const k = fam + '|' + g.userColor;
    if (!op.has(k)) op.set(k, { name: fam, color: g.userColor!, n: 0, s: 0, acc: [] });
    const o = op.get(k)!;
    o.n++;
    o.s += g.userScore;
    if (g.analysis) o.acc.push(g.analysis.accuracy[g.userColor!]);
  }
  p.openings = [...op.values()]
    .map((o) => ({ name: o.name, color: o.color, n: o.n, score: pct(o.s, o.n), acc: o.acc.length ? o.acc.reduce((a, b) => a + b, 0) / o.acc.length : null }))
    .sort((a, b) => b.n - a.n);

  // temi dei puzzle
  const th = new Map<string, { n: number; ok: number }>();
  for (const a of attempts)
    for (const t of a.themes) {
      if (['short', 'long', 'veryLong', 'oneMove', 'crushing', 'advantage', 'mate', 'master', 'masterVsMaster', 'superGM', 'equality'].includes(t)) continue;
      const x = th.get(t) || { n: 0, ok: 0 };
      x.n++;
      if (a.ok) x.ok++;
      th.set(t, x);
    }
  p.themes = [...th.entries()].map(([theme, x]) => ({ theme, n: x.n, ok: x.ok, pct: pct(x.ok, x.n) })).sort((a, b) => b.n - a.n);

  buildInsights(p);
  return p;
}

const f0 = (x: number) => Math.round(x).toString();
const puzzleHref = (themes: string[]) => `#/puzzle?temi=${themes.join(',')}`;

function buildInsights(p: Profile) {
  const deb: Weakness[] = [];
  if (p.analyzed >= 3) {
    const ph = (['apertura', 'mediogioco', 'finale'] as Phase[]).filter((x) => p.phase[x].moves >= 20 && p.phase[x].acc !== null);
    if (ph.length >= 2) {
      const sorted = [...ph].sort((a, b) => p.phase[a].acc! - p.phase[b].acc!);
      const worst = sorted[0], bestP = sorted[sorted.length - 1];
      const gap = p.phase[bestP].acc! - p.phase[worst].acc!;
      if (gap >= 4) {
        deb.push({
          key: 'fase-' + worst, peso: gap / 10,
          titolo: `Precisione più bassa ${worst === 'apertura' ? "in apertura" : worst === 'finale' ? 'nel finale' : 'nel mediogioco'}`,
          testo: `${f0(p.phase[worst].acc!)}% contro ${f0(p.phase[bestP].acc!)}% ${bestP === 'apertura' ? 'in apertura' : bestP === 'finale' ? 'nel finale' : 'nel mediogioco'}.`,
          azione: { label: worst === 'apertura' ? 'Puzzle di apertura' : worst === 'finale' ? 'Puzzle sui finali' : 'Puzzle di mediogioco', href: puzzleHref(TAG_TO_THEMES[worst]) },
        });
        p.forze.push(`Sei più solido ${bestP === 'apertura' ? 'in apertura' : bestP === 'finale' ? 'nel finale' : 'nel mediogioco'} (${f0(p.phase[bestP].acc!)}%).`);
      }
    }
    const tagInfo: Record<string, (r: number) => string> = {
      pezzo_in_presa: (r) => `Circa ${(r * 10).toFixed(0)} pezzi lasciati in presa ogni 10 partite. Prima di muovere controlla cosa è attaccato.`,
      tattica_mancata: (r) => `Ti sfuggono tattiche vincenti: ${(r * 10).toFixed(0)} ogni 10 partite.`,
      tattica_subita: (r) => `Subisci combinazioni avversarie: ${(r * 10).toFixed(0)} ogni 10 partite. Guarda le minacce dopo ogni mossa dell'avversario.`,
      forchetta: (r) => `Le forchette ti costano materiale (${(r * 10).toFixed(0)} ogni 10 partite).`,
      matto_mancato: (r) => `Non vedi matti in poche mosse: ${(r * 10).toFixed(0)} ogni 10 partite.`,
      matto_subito: (r) => `Concedi attacchi di matto: ${(r * 10).toFixed(0)} ogni 10 partite. Cura la sicurezza del re.`,
      tempo: (r) => `In zeitnot sbagli spesso: ${(r * 10).toFixed(0)} errori ogni 10 partite.`,
    };
    for (const [t, fn] of Object.entries(tagInfo)) {
      const r = p.tagsPerGame[t] || 0;
      if (r < 0.15) continue;
      deb.push({
        key: t, peso: r * (t === 'pezzo_in_presa' || t === 'matto_subito' ? 1.6 : 1.2),
        titolo: TAG_NOME[t], testo: fn(r),
        azione: t === 'tempo' ? { label: 'Gioca con orologio', href: '#/gioca' } : { label: 'Allenati su questo', href: puzzleHref(TAG_TO_THEMES[t] ?? ['middlegame']) },
      });
    }
    for (const o of p.openings.filter((o) => o.n >= 3 && o.score < 40).slice(0, 2))
      deb.push({
        key: 'ap-' + o.name + o.color, peso: (50 - o.score) / 25,
        titolo: `${o.name} col ${o.color === 'w' ? 'Bianco' : 'Nero'}`,
        testo: `Fai solo il ${f0(o.score)}% dei punti in ${o.n} partite.`,
        azione: { label: 'Allenala contro il computer', href: `#/gioca?apertura=${encodeURIComponent(o.name)}&colore=${o.color}` },
      });
    for (const o of p.openings.filter((o) => o.n >= 3 && o.score >= 60).slice(0, 2))
      p.forze.push(`${o.name} col ${o.color === 'w' ? 'Bianco' : 'Nero'}: ${f0(o.score)}% dei punti.`);
  }
  for (const t of p.themes.filter((t) => t.n >= 6 && t.pct < 50).slice(0, 3))
    deb.push({
      key: 'tema-' + t.theme, peso: (60 - t.pct) / 30,
      titolo: `Puzzle: ${themeName(t.theme)}`,
      testo: `Ne risolvi il ${f0(t.pct)}% (${t.ok}/${t.n}).`,
      azione: { label: 'Puzzle su questo tema', href: puzzleHref([t.theme]) },
    });
  for (const t of p.themes.filter((t) => t.n >= 8 && t.pct >= 75).slice(0, 2)) p.forze.push(`Puzzle di ${themeName(t.theme).toLowerCase()}: ${f0(t.pct)}% risolti.`);
  p.debolezze = deb.sort((a, b) => b.peso - a.peso);

  // ritratto di stile
  if (p.analyzed >= 3) {
    const s: string[] = [];
    const t = p.tend;
    s.push(t.capturePct > 22 ? 'Giochi in modo tagliente: catturi e semplifichi spesso.' : t.capturePct < 14 ? 'Hai uno stile posizionale: poche catture, preferisci manovrare.' : 'Stile equilibrato tra manovra e scambi.');
    if (t.castlePct < 60) s.push(`Arrocchi solo nel ${f0(t.castlePct)}% delle partite: il re resta spesso al centro.`);
    else if (t.castleMove && t.castleMove > 12) s.push(`Arrocchi tardi (in media alla mossa ${f0(t.castleMove)}).`);
    else s.push(`Metti il re al sicuro presto (arrocco in media alla mossa ${f0(t.castleMove ?? 0)}).`);
    if (t.longCastlePct > 30) s.push('Ti piace l’arrocco lungo: posizioni con arrocchi opposti e attacchi di pedoni.');
    if (t.earlyQueenPct > 35) s.push(`Fai uscire la donna presto nel ${f0(t.earlyQueenPct)}% delle partite: rischi di perdere tempi.`);
    if (t.checkPct > 8) s.push('Dai molti scacchi: attenzione a quelli che non migliorano la posizione.');
    if (p.acc.w !== null && p.acc.b !== null && Math.abs(p.acc.w - p.acc.b) > 4)
      s.push(`Sei più preciso col ${p.acc.w > p.acc.b ? 'Bianco' : 'Nero'} (${f0(Math.max(p.acc.w, p.acc.b))}% contro ${f0(Math.min(p.acc.w, p.acc.b))}%).`);
    if (t.avgLen > 0) s.push(`Le tue partite durano in media ${f0(t.avgLen)} mosse.`);
    p.stile = s;
  }
}

/** come il bot deve "metterti alla prova" */
export interface BotStyle {
  tattica: number;
  finale: number;
  aperture: string[];
}
export function botStyleFrom(p: Profile, userColor: Color): BotStyle {
  const tact = (p.tagsPerGame['tattica_mancata'] || 0) + (p.tagsPerGame['tattica_subita'] || 0) + (p.tagsPerGame['pezzo_in_presa'] || 0);
  const ph = p.phase;
  const best = Math.max(ph.apertura.acc ?? 0, ph.mediogioco.acc ?? 0);
  const fin = ph.finale.acc !== null && ph.finale.moves >= 20 ? Math.max(0, Math.min(1, (best - ph.finale.acc) / 15)) : 0;
  return {
    tattica: Math.max(0, Math.min(1, tact / 1.5)),
    finale: fin,
    aperture: p.openings.filter((o) => o.color === userColor && o.n >= 2 && o.score < 45).map((o) => o.name),
  };
}
