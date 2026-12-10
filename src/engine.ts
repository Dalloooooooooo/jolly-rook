import type { Score } from './db';

export interface Line {
  multipv: number;
  depth: number;
  /** punto di vista del Bianco */
  score: Score;
  pv: string[];
}
export interface AnalyseOpts {
  depth?: number;
  movetime?: number;
  nodes?: number;
  multipv?: number;
  onUpdate?: (lines: Line[]) => void;
}
interface Job {
  fen: string;
  opts: AnalyseOpts;
  gen: number;
  lines: Map<number, Line>;
  resolve: (l: Line[]) => void;
}

/** Stockfish 19 (rete "lite") in un Web Worker, protocollo UCI */
export class Engine {
  private w!: Worker;
  private ready: Promise<void>;
  private chain: Promise<unknown> = Promise.resolve();
  private cur: Job | null = null;
  private multipv = 1;
  private gen = 0;
  private waiters: { token: string; fn: () => void }[] = [];
  threaded: boolean;

  constructor(threads: number, hashMb = 32) {
    let threaded = self.crossOriginIsolated === true && (navigator.hardwareConcurrency || 1) > 1;
    const base = import.meta.env.BASE_URL;
    const spawn = (mt: boolean) => {
      const w = new Worker(`${base}engine/stockfish-19-lite${mt ? '' : '-single'}.js`);
      w.onmessage = (e) => this.onLine(String(e.data));
      return w;
    };
    this.w = spawn(threaded);
    this.threaded = threaded;
    this.ready = (async () => {
      this.send('uci');
      // se la versione multi-thread non parte (alcuni telefoni), si ripiega su quella a un thread
      const ok = await Promise.race([this.waitFor('uciok').then(() => true), new Promise<boolean>((r) => setTimeout(() => r(false), 8000))]);
      if (!ok && threaded) {
        this.w.terminate();
        this.waiters = [];
        threaded = false;
        this.threaded = false;
        this.w = spawn(false);
        this.send('uci');
        await this.waitFor('uciok');
      }
      if (threaded) this.send(`setoption name Threads value ${Math.max(1, threads)}`);
      this.send(`setoption name Hash value ${hashMb}`);
      this.send('isready');
      await this.waitFor('readyok');
    })();
  }

  private send(cmd: string) {
    this.w.postMessage(cmd);
  }
  private waitFor(token: string) {
    return new Promise<void>((fn) => this.waiters.push({ token, fn }));
  }

  private onLine(line: string) {
    for (const w of [...this.waiters])
      if (line.startsWith(w.token)) {
        this.waiters.splice(this.waiters.indexOf(w), 1);
        w.fn();
      }
    const job = this.cur;
    if (!job) return;
    if (line.startsWith('info') && line.includes(' pv ') || line.startsWith('info') && line.includes('score mate 0')) {
      const l = parseInfo(line, job.fen);
      if (!l) return;
      job.lines.set(l.multipv, l);
      if (job.opts.onUpdate && l.multipv === (job.opts.multipv ?? 1)) job.opts.onUpdate(sorted(job.lines));
    } else if (line.startsWith('bestmove')) {
      this.cur = null;
      job.resolve(sorted(job.lines));
    }
  }

  /** analizza una posizione; i lavori sono messi in coda uno dopo l'altro */
  analyse(fen: string, opts: AnalyseOpts = {}): Promise<Line[]> {
    const gen = this.gen;
    const p = this.chain.then(
      () =>
        new Promise<Line[]>((resolve) => {
          if (gen !== this.gen) return resolve([]);
          const job: Job = { fen, opts, gen, lines: new Map(), resolve };
          this.ready.then(() => {
            if (gen !== this.gen) return resolve([]);
            const mpv = opts.multipv ?? 1;
            if (mpv !== this.multipv) {
              this.send(`setoption name MultiPV value ${mpv}`);
              this.multipv = mpv;
            }
            this.cur = job;
            this.send(`position fen ${fen}`);
            const go = opts.movetime
              ? `go movetime ${opts.movetime}`
              : opts.nodes
                ? `go nodes ${opts.nodes}`
                : opts.depth
                  ? `go depth ${opts.depth}`
                  : 'go infinite';
            this.send(go);
          });
        }),
    );
    this.chain = p.catch(() => undefined);
    return p;
  }

  /** ferma la ricerca in corso (restituisce comunque le linee trovate finora) */
  stop() {
    if (this.cur) this.send('stop');
  }
  /** annulla anche i lavori in coda */
  cancelAll() {
    this.gen++;
    this.stop();
  }
  newGame() {
    this.chain = this.chain.then(async () => {
      await this.ready;
      this.send('ucinewgame');
      this.send('isready');
      await this.waitFor('readyok');
    });
  }
  terminate() {
    this.w.terminate();
  }
}

function sorted(m: Map<number, Line>) {
  return [...m.values()].sort((a, b) => a.multipv - b.multipv);
}

function parseInfo(line: string, fen: string): Line | null {
  const t = line.split(' ');
  let depth = 0,
    multipv = 1;
  let score: Score | null = null;
  let pv: string[] = [];
  for (let i = 0; i < t.length; i++) {
    switch (t[i]) {
      case 'depth':
        depth = +t[++i];
        break;
      case 'multipv':
        multipv = +t[++i];
        break;
      case 'score': {
        const kind = t[++i];
        const v = +t[++i];
        score = kind === 'mate' ? { mate: v } : { cp: v };
        break;
      }
      case 'pv':
        pv = t.slice(i + 1);
        i = t.length;
        break;
    }
  }
  if (!score) return null;
  if (t.includes('lowerbound') || t.includes('upperbound')) return null;
  const sign = fen.split(' ')[1] === 'w' ? 1 : -1;
  let s: Score;
  if (score.mate !== undefined) s = score.mate === 0 ? { cp: -sign * 10000 } : { mate: sign * score.mate };
  else s = { cp: sign * (score.cp ?? 0) };
  return { multipv, depth, score: s, pv };
}

// ---------- istanze condivise ----------
const pool: Record<string, Engine> = {};
export function getEngine(kind: 'analisi' | 'gioco' | 'coda'): Engine {
  if (!pool[kind]) {
    const hc = navigator.hardwareConcurrency || 4;
    const threads = kind === 'coda' ? Math.max(1, Math.min(6, hc - 2)) : Math.max(1, Math.min(4, hc - 1));
    pool[kind] = new Engine(threads, kind === 'gioco' ? 16 : 64);
  }
  return pool[kind];
}
