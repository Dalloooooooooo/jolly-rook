import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Chessground } from 'chessground';
import type { Api } from 'chessground/api';
import type { Key } from 'chessground/types';
import type { DrawShape } from 'chessground/draw';
import { Chess } from 'chess.js';
import { useLiveQuery } from 'dexie-react-hooks';
import 'chessground/assets/chessground.base.css';
import 'chessground/assets/chessground.cburnett.css';
import { defaultSettings, getSettings, type Cls, type MoveAnalysis, type Score, type Settings } from './db';
import { CLS_INFO, evalBarFraction, figurine, scoreText, winPct } from './chessutil';

export type { DrawShape };

// ---------- impostazioni e navigazione ----------
export function useSettings(): Settings {
  return useLiveQuery(getSettings, [], defaultSettings) ?? defaultSettings;
}
export function useRoute() {
  const read = () => {
    const h = window.location.hash.replace(/^#\/?/, '');
    const [p, q] = h.split('?');
    return { parts: p.split('/').filter(Boolean), query: new URLSearchParams(q || '') };
  };
  const [r, setR] = useState(read);
  useEffect(() => {
    const f = () => setR(read());
    window.addEventListener('hashchange', f);
    return () => window.removeEventListener('hashchange', f);
  }, []);
  return r;
}
export const go = (href: string) => {
  window.location.hash = href.replace(/^#/, '');
};

// ---------- suoni ----------
let actx: AudioContext | null = null;
export function playSound(kind: 'move' | 'capture' | 'check' | 'end' | 'ok' | 'ko', enabled = true) {
  if (!enabled) return;
  try {
    actx ??= new AudioContext();
    const t = actx.currentTime;
    const tone = (freq: number, start: number, dur: number, type: OscillatorType = 'sine', vol = 0.12) => {
      const o = actx!.createOscillator();
      const g = actx!.createGain();
      o.type = type;
      o.frequency.value = freq;
      g.gain.setValueAtTime(vol, t + start);
      g.gain.exponentialRampToValueAtTime(0.0001, t + start + dur);
      o.connect(g).connect(actx!.destination);
      o.start(t + start);
      o.stop(t + start + dur);
    };
    if (kind === 'move') tone(520, 0, 0.07, 'triangle', 0.18);
    if (kind === 'capture') (tone(330, 0, 0.09, 'square', 0.08), tone(220, 0.04, 0.1, 'triangle', 0.15));
    if (kind === 'check') (tone(660, 0, 0.08, 'triangle'), tone(880, 0.08, 0.12, 'triangle'));
    if (kind === 'end') (tone(523, 0, 0.15), tone(659, 0.15, 0.15), tone(784, 0.3, 0.3));
    if (kind === 'ok') (tone(660, 0, 0.1), tone(990, 0.1, 0.18));
    if (kind === 'ko') tone(180, 0, 0.25, 'sawtooth', 0.06);
  } catch {
    /* audio non disponibile */
  }
}
export function soundFor(san: string) {
  return san.includes('#') ? 'end' : san.includes('+') ? 'check' : san.includes('x') ? 'capture' : 'move';
}

// ---------- temi della scacchiera ----------
const THEMES: Record<Settings['boardTheme'], [string, string]> = {
  verde: ['#ebecd0', '#739552'],
  marrone: ['#f0d9b5', '#b58863'],
  blu: ['#dee3e6', '#8ca2ad'],
  grigio: ['#e0e0e0', '#9a9a9a'],
};
(function injectThemes() {
  let css = '';
  for (const [name, [light, dark]] of Object.entries(THEMES)) {
    let d = '';
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) if ((x + y) % 2 === 0) d += `M${x} ${y}h1v1H${x}z`;
    const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 8 8' shape-rendering='crispEdges'><rect width='8' height='8' fill='${dark}'/><path fill='${light}' d='${d}'/></svg>`;
    css += `.tema-${name} cg-board{background-image:url("data:image/svg+xml,${encodeURIComponent(svg)}");background-size:100% 100%}`;
    css += `.tema-${name} coords.ranks coord:nth-child(odd), .tema-${name} coords.files coord:nth-child(even){color:${light}}`;
    css += `.tema-${name} coords.ranks coord:nth-child(even), .tema-${name} coords.files coord:nth-child(odd){color:${dark}}`;
  }
  const el = document.createElement('style');
  el.textContent = css;
  document.head.appendChild(el);
})();

// ---------- scacchiera ----------
export interface BoardProps {
  fen: string;
  orientation: 'white' | 'black';
  movable?: 'white' | 'black' | 'both' | null;
  lastMove?: [string, string] | null;
  shapes?: DrawShape[];
  onMove?: (uci: string) => void;
  highlight?: Record<string, string>;
}
function destsOf(fen: string): Map<Key, Key[]> {
  const d = new Map<Key, Key[]>();
  try {
    for (const m of new Chess(fen).moves({ verbose: true })) {
      if (!d.has(m.from as Key)) d.set(m.from as Key, []);
      d.get(m.from as Key)!.push(m.to as Key);
    }
  } catch {
    /* fen non valido */
  }
  return d;
}
export function Board(props: BoardProps) {
  const el = useRef<HTMLDivElement>(null);
  const api = useRef<Api | null>(null);
  const latest = useRef(props);
  latest.current = props;
  const settings = useSettings();
  const [promo, setPromo] = useState<{ from: string; to: string; color: 'w' | 'b' } | null>(null);

  const config = () => {
    const p = latest.current;
    let chess: Chess | null = null;
    try {
      chess = new Chess(p.fen);
    } catch {
      chess = null;
    }
    const turn: 'white' | 'black' = chess?.turn() === 'b' ? 'black' : 'white';
    const can: 'white' | 'black' | undefined = p.movable === 'both' ? turn : p.movable === turn ? turn : undefined;
    return {
      fen: p.fen,
      orientation: p.orientation,
      turnColor: turn as 'white' | 'black',
      lastMove: (p.lastMove ?? undefined) as Key[] | undefined,
      check: chess?.inCheck() ? (turn as 'white' | 'black') : false,
      movable: { free: false, color: can, dests: can ? destsOf(p.fen) : new Map(), showDests: true },
      highlight: { lastMove: true, check: true, custom: new Map(Object.entries(p.highlight ?? {})) as Map<Key, string> },
      drawable: { enabled: true, visible: true, autoShapes: p.shapes ?? [] },
    };
  };

  useLayoutEffect(() => {
    if (!el.current) return;
    api.current = Chessground(el.current, {
      ...config(),
      animation: { enabled: true, duration: 180 },
      premovable: { enabled: false },
      draggable: { enabled: true, showGhost: true },
      coordinates: true,
      movable: {
        ...config().movable,
        events: {
          after: (orig, dest) => {
            const p = latest.current;
            const ch = new Chess(p.fen);
            const piece = ch.get(orig as never);
            const lastRank = dest[1] === '8' || dest[1] === '1';
            if (piece?.type === 'p' && lastRank) {
              setPromo({ from: orig, to: dest, color: piece.color });
              return;
            }
            p.onMove?.(orig + dest);
            setTimeout(() => api.current?.set(config()), 40);
          },
        },
      },
    });
    const ro = new ResizeObserver(() => api.current?.redrawAll());
    ro.observe(el.current);
    return () => {
      ro.disconnect();
      api.current?.destroy();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    api.current?.set(config());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.fen, props.orientation, props.movable, props.lastMove?.join(), JSON.stringify(props.shapes), JSON.stringify(props.highlight)]);

  const choose = (r: string | null) => {
    const pr = promo;
    setPromo(null);
    if (pr && r) latest.current.onMove?.(pr.from + pr.to + r);
    setTimeout(() => api.current?.set(config()), 40);
  };

  return (
    <div className={`board tema-${settings.boardTheme}`}>
      <div ref={el} className="cg-host" />
      {promo && (
        <div className="promo" onClick={() => choose(null)}>
          <div className="promo-box">
            {['q', 'r', 'b', 'n'].map((r) => (
              <button key={r} onClick={(e) => (e.stopPropagation(), choose(r))} className={`promo-piece ${promo.color === 'w' ? 'pw' : 'pb'}`}>
                {{ q: '♛', r: '♜', b: '♝', n: '♞' }[r]}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/** icona della classificazione da mostrare sulla casa d'arrivo */
export function clsShape(square: string, cls: Cls): DrawShape {
  const info = CLS_INFO[cls];
  const sym = info.simbolo.length > 2 ? info.simbolo.slice(0, 2) : info.simbolo;
  return {
    orig: square as Key,
    customSvg: {
      html: `<g transform="translate(70 -2)"><circle cx="15" cy="15" r="15" fill="${info.colore}" stroke="#fff" stroke-width="2.5"/><text x="15" y="21" text-anchor="middle" font-size="${sym.length > 1 ? 15 : 18}" font-weight="800" font-family="system-ui" fill="#fff">${sym}</text></g>`,
    },
  };
}
export const arrow = (uci: string, brush = 'green', lineWidth?: number): DrawShape => ({
  orig: uci.slice(0, 2) as Key,
  dest: uci.slice(2, 4) as Key,
  brush,
  modifiers: lineWidth ? { lineWidth } : undefined,
});

// ---------- valutazione ----------
export function EvalBar({ score, orientation }: { score: Score; orientation: 'white' | 'black' }) {
  const f = evalBarFraction(score);
  const txt = scoreText(score).replace('+', '');
  const whiteAhead = winPct(score) >= 50;
  return (
    <div className={`evalbar ${orientation === 'black' ? 'flip' : ''}`}>
      <div className="evalbar-white" style={{ height: `${f * 100}%` }} />
      <span className={`evalbar-txt ${whiteAhead ? 'bottom' : 'top'}`}>{txt}</span>
    </div>
  );
}

export function EvalGraph({ moves, ply, onSelect }: { moves: MoveAnalysis[]; ply: number; onSelect: (p: number) => void }) {
  const W = 600, H = 90;
  const pts = [50, ...moves.map((m) => winPct(m.evalAfter))];
  const n = Math.max(1, pts.length - 1);
  const x = (i: number) => (i / n) * W;
  const y = (v: number) => H - (v / 100) * H;
  const path = pts.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(' ');
  const ref = useRef<SVGSVGElement>(null);
  const click = (e: React.MouseEvent) => {
    const r = ref.current!.getBoundingClientRect();
    onSelect(Math.round(((e.clientX - r.left) / r.width) * n));
  };
  return (
    <svg ref={ref} className="evalgraph" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" onClick={click}>
      <rect width={W} height={H} fill="#403d39" />
      <path d={`${path} L${W} ${H} L0 ${H} Z`} fill="#f1f1f1" />
      <line x1="0" x2={W} y1={H / 2} y2={H / 2} stroke="#888" strokeWidth="0.6" strokeDasharray="3 3" />
      {moves.map((m, i) =>
        ['svarione', 'errore', 'mancata', 'brillante', 'grande'].includes(m.cls) ? (
          <circle key={i} cx={x(i + 1)} cy={y(winPct(m.evalAfter))} r="3.4" fill={CLS_INFO[m.cls].colore} stroke="#222" strokeWidth="0.8" vectorEffect="non-scaling-stroke" />
        ) : null,
      )}
      <line x1={x(ply)} x2={x(ply)} y1="0" y2={H} stroke="#81b64c" strokeWidth="2" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

// ---------- lista mosse ----------
export interface ListMove {
  san: string;
  cls?: Cls;
}
export function MoveList({ moves, ply, onSelect, startPly = 0 }: { moves: ListMove[]; ply: number; onSelect: (p: number) => void; startPly?: number }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.querySelector('.mv.cur')?.scrollIntoView({ block: 'nearest' });
  }, [ply]);
  const rows: ReactNode[] = [];
  const offset = startPly % 2; // se la partita inizia col Nero
  const all = offset ? [null, ...moves] : moves;
  for (let i = 0; i < all.length; i += 2) {
    const n = Math.floor((startPly + i) / 2) + 1;
    const cell = (m: ListMove | null | undefined, idx: number) => {
      if (!m) return <span className="mv empty" />;
      const p = idx - offset + 1;
      const info = m.cls ? CLS_INFO[m.cls] : null;
      return (
        <span className={`mv ${p === ply ? 'cur' : ''}`} onClick={() => onSelect(p)}>
          {info && ['brillante', 'grande', 'svarione', 'errore', 'mancata', 'imprecisione'].includes(m.cls!) && (
            <i className="dot" style={{ background: info.colore }} title={info.nome}>
              {info.simbolo}
            </i>
          )}
          {figurine(m.san)}
        </span>
      );
    };
    rows.push(
      <div className="mrow" key={i}>
        <span className="mn">{n}.</span>
        {cell(all[i], i)}
        {cell(all[i + 1], i + 1)}
      </div>,
    );
  }
  return (
    <div className="movelist" ref={box}>
      {rows}
    </div>
  );
}

// ---------- grafici semplici ----------
export function LineChart({ points, height = 140, min, max, color = '#81b64c', label }: { points: { x: number; y: number }[]; height?: number; min?: number; max?: number; color?: string; label?: (y: number) => string }) {
  const W = 600, H = height, P = 26;
  if (points.length < 2) return <div className="muted small">Servono almeno due punti per il grafico.</div>;
  const ys = points.map((p) => p.y);
  const lo = min ?? Math.floor((Math.min(...ys) - 20) / 50) * 50;
  const hi = max ?? Math.ceil((Math.max(...ys) + 20) / 50) * 50;
  const x = (i: number) => P + (i / (points.length - 1)) * (W - P - 6);
  const y = (v: number) => 6 + (1 - (v - lo) / (hi - lo || 1)) * (H - 20);
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p.y).toFixed(1)}`).join(' ');
  const ticks = [lo, (lo + hi) / 2, hi];
  return (
    <svg className="linechart" viewBox={`0 0 ${W} ${H}`}>
      {ticks.map((t) => (
        <g key={t}>
          <line x1={P} x2={W} y1={y(t)} y2={y(t)} stroke="#3a3936" />
          <text x={P - 4} y={y(t) + 4} textAnchor="end" fontSize="11" fill="#8b8987">
            {label ? label(t) : Math.round(t)}
          </text>
        </g>
      ))}
      <path d={`${d} L${x(points.length - 1)} ${H - 14} L${x(0)} ${H - 14} Z`} fill={color} opacity="0.12" />
      <path d={d} fill="none" stroke={color} strokeWidth="2.5" strokeLinejoin="round" />
      <circle cx={x(points.length - 1)} cy={y(points[points.length - 1].y)} r="4" fill={color} />
    </svg>
  );
}

export function Bars({ items }: { items: { label: string; value: number; max: number; color?: string; text?: string }[] }) {
  return (
    <div className="bars">
      {items.map((it) => (
        <div className="bar" key={it.label}>
          <span className="bar-l">{it.label}</span>
          <span className="bar-t">
            <span className="bar-f" style={{ width: `${Math.max(2, Math.min(100, (it.value / (it.max || 1)) * 100))}%`, background: it.color ?? '#81b64c' }} />
          </span>
          <span className="bar-v">{it.text ?? Math.round(it.value)}</span>
        </div>
      ))}
    </div>
  );
}

export function useInterval(fn: () => void, ms: number | null) {
  const f = useRef(fn);
  f.current = fn;
  useEffect(() => {
    if (ms === null) return;
    const id = setInterval(() => f.current(), ms);
    return () => clearInterval(id);
  }, [ms]);
}
export function fmtClock(sec: number) {
  const s = Math.max(0, sec);
  const m = Math.floor(s / 60);
  const r = s - m * 60;
  return s < 20 ? `${m}:${r.toFixed(1).padStart(4, '0')}` : `${m}:${Math.floor(r).toString().padStart(2, '0')}`;
}
export const fmtDate = (t: number) => new Date(t).toLocaleDateString('it-IT', { day: 'numeric', month: 'short', year: 'numeric' });
export const useMemoJSON = <T,>(v: T) => useMemo(() => v, [JSON.stringify(v)]); // eslint-disable-line react-hooks/exhaustive-deps

export function AccuracyBadge({ value }: { value: number | null | undefined }) {
  if (value === null || value === undefined) return <span className="acc none">—</span>;
  const c = value >= 85 ? 'hi' : value >= 70 ? 'mid' : 'lo';
  return <span className={`acc ${c}`}>{value.toFixed(1)}</span>;
}
