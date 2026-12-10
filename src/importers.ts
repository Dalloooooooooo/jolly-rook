import { Chess } from 'chess.js';
import { db, type Color, type GameRec } from './db';
import { detectOpening } from './chessutil';

function scoreFor(result: string, c: Color | null): number | null {
  if (!c) return null;
  if (result === '1/2-1/2') return 0.5;
  if (result === '1-0') return c === 'w' ? 1 : 0;
  if (result === '0-1') return c === 'b' ? 1 : 0;
  return null;
}
function openingFromHeaders(h: Record<string, string>, sans: string[]) {
  const mine = detectOpening(sans);
  if (mine && mine.plies >= 2) return mine.name;
  if (h.Opening) return h.Opening;
  if (h.ECOUrl) {
    const slug = h.ECOUrl.split('/').pop() || '';
    return decodeURIComponent(slug).replace(/-/g, ' ').replace(/\s\d.*$/, '');
  }
  return mine?.name;
}

/** costruisce un GameRec da un PGN; userNames serve a capire con che colore giocavi */
export function gameFromPgn(pgn: string, source: GameRec['source'], userNames: string[], extra: Partial<GameRec> = {}): GameRec | null {
  const ch = new Chess();
  try {
    ch.loadPgn(pgn, { strict: false });
  } catch {
    return null;
  }
  const h = ch.getHeaders();
  const sans = ch.history();
  if (!sans.length) return null;
  const names = userNames.map((n) => n.toLowerCase()).filter(Boolean);
  const white = h.White || 'Bianco';
  const black = h.Black || 'Nero';
  const userColor: Color | null = names.includes(white.toLowerCase()) ? 'w' : names.includes(black.toLowerCase()) ? 'b' : null;
  const result = h.Result || '*';
  const dateStr = (h.UTCDate || h.Date || '').replace(/\./g, '-');
  const timeStr = h.UTCTime || h.StartTime || '00:00:00';
  const date = Date.parse(`${dateStr}T${timeStr}Z`) || Date.now();
  return {
    key: extra.key || h.Link || (h.Site || '') + '|' + dateStr + timeStr + white + black + sans.join(''),
    source,
    pgn,
    white,
    black,
    whiteElo: +h.WhiteElo || undefined,
    blackElo: +h.BlackElo || undefined,
    userColor,
    result,
    userScore: scoreFor(result, userColor),
    timeControl: h.TimeControl,
    opening: openingFromHeaders(h, sans),
    termination: h.Termination,
    url: h.Link || (h.Site?.startsWith('http') ? h.Site : undefined),
    ...extra,
    date: extra.date || date,
  } as GameRec;
}

async function saveNew(games: GameRec[]) {
  let added = 0;
  const ids: number[] = [];
  for (const g of games) {
    const exists = await db.games.where('key').equals(g.key).first();
    if (exists) continue;
    ids.push(await db.games.add(g));
    added++;
  }
  return { added, ids };
}

// ---------- chess.com (API pubblica, nessuna password) ----------
export async function chesscomStats(user: string) {
  const r = await fetch(`https://api.chess.com/pub/player/${encodeURIComponent(user.toLowerCase())}/stats`);
  if (!r.ok) throw new Error(`chess.com ha risposto ${r.status}`);
  const s = await r.json();
  const pick = (k: string) => s[k]?.last?.rating as number | undefined;
  return { rapid: pick('chess_rapid'), blitz: pick('chess_blitz'), bullet: pick('chess_bullet'), daily: pick('chess_daily'), puzzle: s.tactics?.highest?.rating as number | undefined };
}

export async function importChesscom(user: string, months: number, onStatus?: (s: string) => void) {
  const u = user.trim().toLowerCase();
  const r = await fetch(`https://api.chess.com/pub/player/${encodeURIComponent(u)}/games/archives`);
  if (r.status === 404) throw new Error(`Utente “${user}” non trovato su chess.com`);
  if (!r.ok) throw new Error(`chess.com ha risposto ${r.status}`);
  const { archives } = (await r.json()) as { archives: string[] };
  const recent = archives.slice(-months).reverse();
  let totAdded = 0;
  const allIds: number[] = [];
  for (const [i, url] of recent.entries()) {
    onStatus?.(`Scarico ${i + 1}/${recent.length}: ${url.split('/').slice(-2).join('/')}`);
    const res = await fetch(url);
    if (!res.ok) continue;
    const { games } = (await res.json()) as { games: any[] };
    const recs: GameRec[] = [];
    for (const g of games) {
      if (g.rules !== 'chess' || !g.pgn) continue;
      const rec = gameFromPgn(g.pgn, 'chesscom', [u], {
        key: g.url,
        url: g.url,
        timeClass: g.time_class,
        date: (g.end_time || 0) * 1000 || undefined,
      } as Partial<GameRec>);
      if (rec) recs.push(rec);
    }
    const { added, ids } = await saveNew(recs);
    totAdded += added;
    allIds.push(...ids);
  }
  return { added: totAdded, ids: allIds };
}

// ---------- lichess ----------
export async function importLichess(user: string, max: number, onStatus?: (s: string) => void) {
  onStatus?.('Scarico da lichess…');
  const r = await fetch(`https://lichess.org/api/games/user/${encodeURIComponent(user)}?max=${max}&clocks=true&opening=true&pgnInJson=true`, {
    headers: { Accept: 'application/x-ndjson' },
  });
  if (r.status === 404) throw new Error(`Utente “${user}” non trovato su lichess`);
  if (!r.ok) throw new Error(`lichess ha risposto ${r.status}`);
  const text = await r.text();
  const recs: GameRec[] = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    const g = JSON.parse(line);
    if (g.variant !== 'standard' || !g.pgn) continue;
    const rec = gameFromPgn(g.pgn, 'lichess', [user], { key: 'lichess:' + g.id, url: `https://lichess.org/${g.id}`, timeClass: g.speed, date: g.createdAt });
    if (rec) recs.push(rec);
  }
  return saveNew(recs);
}

// ---------- PGN incollato o file ----------
export function splitPgn(text: string) {
  return text
    .replace(/\r\n/g, '\n')
    .split(/\n\s*\n(?=\[Event )/)
    .map((s) => s.trim())
    .filter(Boolean);
}
export async function importPgnText(text: string, userNames: string[]) {
  const recs = splitPgn(text)
    .map((p) => gameFromPgn(p, 'pgn', userNames))
    .filter((g): g is GameRec => !!g);
  return saveNew(recs);
}
