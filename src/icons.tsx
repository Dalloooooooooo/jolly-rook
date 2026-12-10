import { createElement } from 'react';
import type { Cls } from './db';
import { CLS_INFO } from './chessutil';

/** Marchio di THEROOOOOK: una torre con il teschio dei pirati (griglia 64×64) */
export const MARK_PATHS = {
  rook: 'M19 14H26V18.5H29.5V14H34.5V18.5H38V14H45V24Q45 25.6 43.2 26.1L40.6 27L42 42.5H22L23.4 27L20.8 26.1Q19 25.6 19 24ZM20.5 44.5H43.5L45.6 48.5H18.4ZM16 50.5H48A2 2 0 0 1 50 52.5V55A2 2 0 0 1 48 57H16A2 2 0 0 1 14 55V52.5A2 2 0 0 1 16 50.5Z',
  skull: 'M32 27.4a5.2 5.2 0 0 0-3 9.45V39.3a1.1 1.1 0 0 0 1.1 1.1h3.8a1.1 1.1 0 0 0 1.1-1.1v-2.45A5.2 5.2 0 0 0 32 27.4z',
};

export function Mark({ size = 28, className }: { size?: number; className?: string }) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <g transform="translate(0 -3.5)">
        <path d={MARK_PATHS.rook} fill="currentColor" />
        <path d={MARK_PATHS.skull} fill="var(--bg2)" />
        <g fill="currentColor">
          <circle cx="30.05" cy="32.5" r="1.45" />
          <circle cx="33.95" cy="32.5" r="1.45" />
          <path d="M32 34.3l.8 1.6h-1.6z" />
          <path d="M31.05 38.1h.6v2.3h-.6zM32.35 38.1h.6v2.3h-.6z" />
        </g>
      </g>
    </svg>
  );
}

export function Logo({ big }: { big?: boolean }) {
  return (
    <span className={`brand ${big ? 'big' : ''}`}>
      <Mark size={big ? 34 : 28} className="brand-mark" />
      <span className="brand-name">
        THE<em>ROOOOOK</em>
      </span>
    </span>
  );
}

/** Pezzo degli scacchi con la stessa grafica della scacchiera (cburnett) */
const PIECE = { k: 'king', q: 'queen', r: 'rook', b: 'bishop', n: 'knight', p: 'pawn' } as const;
export function PieceIcon({ piece, color, size }: { piece: keyof typeof PIECE; color: 'w' | 'b'; size?: number }) {
  return (
    <span className="cg-wrap pieceico" style={size ? { width: size, height: size } : undefined} aria-hidden="true">
      {createElement('piece', { className: `${PIECE[piece]} ${color === 'w' ? 'white' : 'black'}` })}
    </span>
  );
}

/** Simboli delle classificazioni: testo (!!, ?…) oppure un piccolo disegno (griglia 24×24) */
const GLYPH: Partial<Record<Cls, string>> = {
  migliore: '<path d="M12 2.8l2.7 5.6 6.1.8-4.5 4.3 1.1 6.1L12 16.7l-5.4 2.9 1.1-6.1-4.5-4.3 6.1-.8z" fill="#fff"/>',
  ottima: '<g transform="translate(2.4 2.2) scale(0.8)"><path d="M7 10.5v11H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2zM9 21.5V10.3l3.6-7.6c1.7 0 3 1.4 2.7 3.1L14.6 10h5.2a2 2 0 0 1 1.95 2.5l-2.1 7.5a2 2 0 0 1-1.9 1.5z" fill="#fff"/></g>',
  buona: '<path d="M18 7.5 10 15.5l-4-4" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>',
  libro: '<path d="M12 7v13M3.5 17.5V5h5a3.5 3.5 0 0 1 3.5 3.5A3.5 3.5 0 0 1 15.5 5h5v12.5h-5.5A3 3 0 0 0 12 20a3 3 0 0 0-3-2.5z" fill="none" stroke="#fff" stroke-width="2.2" stroke-linejoin="round"/>',
  mancata: '<path d="M17 7 7 17M7 7l10 10" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round"/>',
};

export function ClsIcon({ cls, size = 22 }: { cls: Cls; size?: number }) {
  const info = CLS_INFO[cls];
  const g = GLYPH[cls];
  return (
    <span className="clsicon" style={{ background: info.colore, width: size, height: size, minWidth: size, fontSize: Math.round(size * 0.5) }} title={info.nome}>
      {g ? <svg viewBox="0 0 24 24" width={size * 0.68} height={size * 0.68} dangerouslySetInnerHTML={{ __html: g }} /> : info.simbolo}
    </span>
  );
}

/** lo stesso simbolo come SVG da disegnare sulla casa d'arrivo (casella 100×100) */
export function clsBoardSvg(cls: Cls) {
  const info = CLS_INFO[cls];
  const g = GLYPH[cls];
  const inner = g
    ? `<g transform="translate(5.4 5.4) scale(0.8)">${g}</g>`
    : `<text x="15" y="20.5" text-anchor="middle" font-size="${info.simbolo.length > 1 ? 14 : 17}" font-weight="800" font-family="Inter Variable, system-ui, sans-serif" fill="#fff">${info.simbolo}</text>`;
  return `<g transform="translate(68 1)"><circle cx="15" cy="15" r="14.5" fill="${info.colore}" stroke="#fff" stroke-width="2"/>${inner}</g>`;
}
