import Dexie, { type Table } from 'dexie';

export type Color = 'w' | 'b';
export type Source = 'app' | 'chesscom' | 'lichess' | 'pgn';
/** Valutazione dal punto di vista del Bianco. cp ±10000 = matto già dato. */
export interface Score { cp?: number; mate?: number }

export type Cls =
  | 'brillante' | 'grande' | 'migliore' | 'ottima' | 'buona' | 'libro'
  | 'imprecisione' | 'errore' | 'mancata' | 'svarione';

export type Phase = 'apertura' | 'mediogioco' | 'finale';

export interface MoveAnalysis {
  ply: number;
  san: string;
  uci: string;
  color: Color;
  fenBefore: string;
  fenAfter: string;
  evalBefore: Score;
  evalAfter: Score;
  best: string;
  bestSan: string;
  pv: string[];
  replyPv: string[];
  second?: { uci: string; san: string; score: Score };
  winBefore: number;
  winAfter: number;
  loss: number;
  accuracy: number;
  cls: Cls;
  phase: Phase;
  clock?: number;
  explain: string;
  tags: string[];
}

export interface GameAnalysis {
  moves: MoveAnalysis[];
  accuracy: { w: number; b: number };
  depth: number;
  opening?: string;
}

export interface GameRec {
  id?: number;
  key: string;
  source: Source;
  pgn: string;
  white: string;
  black: string;
  whiteElo?: number;
  blackElo?: number;
  userColor: Color | null;
  result: string;
  userScore: number | null;
  date: number;
  timeClass?: string;
  timeControl?: string;
  opening?: string;
  termination?: string;
  botElo?: number;
  url?: string;
  analysis?: GameAnalysis;
  analyzedAt?: number;
}

export interface MistakeRec {
  id?: number;
  gameId: number;
  ply: number;
  fen: string;
  color: Color;
  played: string;
  best: string;
  bestSan: string;
  pv: string[];
  cls: Cls;
  tags: string[];
  explain: string;
  opponent: string;
  due: number;
  interval: number;
  reps: number;
  lapses: number;
  lastOk?: boolean;
  created: number;
}

export interface PuzzleAttempt {
  id?: number;
  puzzleId: string;
  rating: number;
  themes: string[];
  ok: boolean;
  date: number;
  mode: string;
}

export interface RatingPoint {
  id?: number;
  kind: 'puzzle' | 'play';
  value: number;
  date: number;
}

class ScacchiDB extends Dexie {
  games!: Table<GameRec, number>;
  mistakes!: Table<MistakeRec, number>;
  attempts!: Table<PuzzleAttempt, number>;
  ratings!: Table<RatingPoint, number>;
  kv!: Table<{ key: string; value: unknown }, string>;
  constructor() {
    super('scacchi-palestra');
    this.version(1).stores({
      games: '++id, &key, date, source, analyzedAt, userColor',
      mistakes: '++id, gameId, due, [gameId+ply]',
      attempts: '++id, puzzleId, date',
      ratings: '++id, kind, date',
      kv: 'key',
    });
  }
}

export const db = new ScacchiDB();

// ---------- impostazioni ----------
export interface Settings {
  chesscomUser: string;
  lichessUser: string;
  depth: number;
  boardTheme: 'azzurro' | 'verde' | 'marrone' | 'blu' | 'grigio';
  sound: boolean;
  coach: boolean;
  showEvalInPlay: boolean;
  autoAnalyze: boolean;
  aiOn: boolean;
  aiModel: string;
}
export const defaultSettings: Settings = {
  chesscomUser: '',
  lichessUser: '',
  depth: 14,
  boardTheme: 'azzurro',
  sound: true,
  coach: true,
  showEvalInPlay: false,
  autoAnalyze: true,
  aiOn: false,
  aiModel: typeof navigator !== 'undefined' && /iPhone|iPad|Android|Mobi/i.test(navigator.userAgent) ? 'gemma3-1b-it-q4f16_1-MLC' : 'gemma-4-E2B-it-q4f16_1-MLC',
};

export async function getSettings(): Promise<Settings> {
  const row = await db.kv.get('settings');
  const v = { ...((row?.value as Partial<Settings> & { temaV2?: boolean }) || {}) };
  // THEROOOOOK: la scacchiera passa all'azzurro anche per chi aveva salvato il vecchio verde
  if (!v.temaV2 && v.boardTheme === 'verde') v.boardTheme = 'azzurro';
  return { ...defaultSettings, ...v };
}
export async function saveSettings(p: Partial<Settings>) {
  const s = await getSettings();
  await db.kv.put({ key: 'settings', value: { ...s, ...p, temaV2: true } });
  window.dispatchEvent(new Event('settings-changed'));
}

// ---------- valutazioni (Elo semplificato) ----------
export interface RatingState { r: number; n: number }
export async function getRating(kind: 'puzzle' | 'play'): Promise<RatingState> {
  const row = await db.kv.get('rating-' + kind);
  return (row?.value as RatingState) || { r: kind === 'puzzle' ? 1200 : 1000, n: 0 };
}
export async function setRating(kind: 'puzzle' | 'play', st: RatingState, log = true) {
  await db.kv.put({ key: 'rating-' + kind, value: st });
  if (log) await db.ratings.add({ kind, value: Math.round(st.r), date: Date.now() });
}
export function expected(r: number, opp: number) {
  return 1 / (1 + Math.pow(10, (opp - r) / 400));
}
export async function updateRating(kind: 'puzzle' | 'play', opp: number, score: number) {
  const st = await getRating(kind);
  const k = kind === 'puzzle' ? (st.n < 20 ? 40 : st.n < 60 ? 24 : 16) : (st.n < 10 ? 48 : 28);
  const delta = k * (score - expected(st.r, opp));
  const nuovo = { r: Math.max(100, st.r + delta), n: st.n + 1 };
  await setRating(kind, nuovo);
  return { before: st.r, after: nuovo.r, delta };
}

// ---------- ripetizione dilazionata degli errori ----------
const DAY = 86400000;
const STEPS = [1, 3, 7, 16, 35, 80, 180];
export function scheduleNext(m: MistakeRec, ok: boolean): Partial<MistakeRec> {
  if (!ok) return { interval: 0, due: Date.now() + 10 * 60000, lapses: m.lapses + 1, reps: m.reps + 1, lastOk: false };
  const next = STEPS.find((s) => s > m.interval) ?? STEPS[STEPS.length - 1];
  return { interval: next, due: Date.now() + next * DAY, reps: m.reps + 1, lastOk: true };
}

// ---------- backup ----------
export async function exportAll() {
  return {
    versione: 1,
    esportato: new Date().toISOString(),
    games: await db.games.toArray(),
    mistakes: await db.mistakes.toArray(),
    attempts: await db.attempts.toArray(),
    ratings: await db.ratings.toArray(),
    kv: await db.kv.toArray(),
  };
}
export async function importAll(data: Awaited<ReturnType<typeof exportAll>>) {
  await db.transaction('rw', [db.games, db.mistakes, db.attempts, db.ratings, db.kv], async () => {
    await Promise.all([db.games.clear(), db.mistakes.clear(), db.attempts.clear(), db.ratings.clear(), db.kv.clear()]);
    await db.games.bulkAdd(data.games);
    await db.mistakes.bulkAdd(data.mistakes);
    await db.attempts.bulkAdd(data.attempts);
    await db.ratings.bulkAdd(data.ratings);
    await db.kv.bulkAdd(data.kv);
  });
}
