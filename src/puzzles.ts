export interface Puzzle {
  id: string;
  fen: string;
  moves: string[];
  rating: number;
  themes: string[];
}

const cache = new Map<number, Puzzle[]>();
let indice: { fasce: Record<string, number>; temi: Record<string, number>; totale: number } | null = null;

export async function loadIndex() {
  if (!indice) indice = await (await fetch(import.meta.env.BASE_URL + 'puzzles/indice.json')).json();
  return indice!;
}
async function loadBucket(b: number): Promise<Puzzle[]> {
  if (cache.has(b)) return cache.get(b)!;
  const res = await fetch(`${import.meta.env.BASE_URL}puzzles/r${b}.json`);
  if (!res.ok) {
    cache.set(b, []);
    return [];
  }
  const raw: [string, string, string, number, string][] = await res.json();
  const list = raw.map(([id, fen, moves, rating, themes]) => ({ id, fen, moves: moves.split(' '), rating, themes: themes.split(' ') }));
  cache.set(b, list);
  return list;
}
const bucketOf = (r: number) => Math.max(4, Math.min(30, Math.floor(r / 100)));

/** sceglie un puzzle vicino al livello, eventualmente di un tema, evitando quelli già visti */
export async function pickPuzzle(rating: number, opts: { themes?: string[]; exclude?: Set<string>; spread?: number } = {}): Promise<Puzzle | null> {
  const spread = opts.spread ?? 75;
  const target = rating + (Math.random() * 2 - 1) * spread;
  const center = bucketOf(target);
  for (let d = 0; d <= 26; d++) {
    for (const b of d === 0 ? [center] : [center - d, center + d]) {
      if (b < 4 || b > 30) continue;
      const list = await loadBucket(b);
      const cand = list.filter(
        (p) => !opts.exclude?.has(p.id) && (!opts.themes?.length || opts.themes.some((t) => p.themes.includes(t))),
      );
      if (!cand.length) continue;
      // il più vicino al bersaglio tra un campione casuale
      let best = cand[Math.floor(Math.random() * cand.length)];
      for (let k = 0; k < 30; k++) {
        const c = cand[Math.floor(Math.random() * cand.length)];
        if (Math.abs(c.rating - target) < Math.abs(best.rating - target)) best = c;
      }
      return best;
    }
  }
  return null;
}

export const THEME_IT: Record<string, string> = {
  advancedPawn: 'Pedone avanzato', advantage: 'Vantaggio', anastasiaMate: 'Matto di Anastasia', arabianMate: 'Matto arabo',
  attackingF2F7: 'Attacco a f2/f7', attraction: 'Attrazione', backRankMate: 'Matto sulla traversa', bishopEndgame: "Finale d'alfieri",
  bodenMate: 'Matto di Boden', capturingDefender: 'Elimina il difensore', castling: 'Arrocco', clearance: 'Sgombero',
  crushing: 'Schiacciante', defensiveMove: 'Mossa difensiva', deflection: 'Deviazione', discoveredAttack: 'Attacco di scoperta',
  discoveredCheck: 'Scacco di scoperta', doubleBishopMate: 'Matto dei due alfieri', doubleCheck: 'Scacco doppio',
  dovetailMate: 'Matto a coda di rondine', equality: 'Pareggio', endgame: 'Finale', enPassant: 'En passant', exposedKing: 'Re esposto',
  fork: 'Forchetta', hangingPiece: 'Pezzo in presa', hookMate: 'Matto a uncino', interference: 'Interferenza', intermezzo: 'Mossa intermedia',
  kingsideAttack: 'Attacco al lato di re', knightEndgame: 'Finale di cavalli', long: 'Lungo (3 mosse)', master: 'Partite di maestri',
  masterVsMaster: 'Maestro contro maestro', mate: 'Matto', mateIn1: 'Matto in 1', mateIn2: 'Matto in 2', mateIn3: 'Matto in 3',
  mateIn4: 'Matto in 4', mateIn5: 'Matto in 5+', middlegame: 'Mediogioco', oneMove: 'Una mossa', opening: 'Apertura',
  pawnEndgame: 'Finale di pedoni', pin: 'Inchiodatura', promotion: 'Promozione', queenEndgame: 'Finale di donna',
  queenRookEndgame: 'Finale donna e torre', queensideAttack: 'Attacco al lato di donna', quietMove: 'Mossa tranquilla',
  rookEndgame: 'Finale di torri', sacrifice: 'Sacrificio', short: 'Breve (2 mosse)', skewer: 'Infilata', smotheredMate: 'Matto affogato',
  superGM: 'Super GM', trappedPiece: 'Pezzo intrappolato', underPromotion: 'Sottopromozione', veryLong: 'Molto lungo',
  xRayAttack: 'Attacco a raggi X', zugzwang: 'Zugzwang', operaMate: "Matto dell'Opera", pillsburysMate: 'Matto di Pillsbury',
  epauletteMate: 'Matto a spalline', cornerMate: "Matto d'angolo", swallowstailMate: 'Matto a coda di rondine', killBoxMate: 'Matto a scatola',
  vukovicMate: 'Matto di Vuković', triangleMate: 'Matto a triangolo', balestraMate: 'Matto a balestra', blindSwineMate: 'Matto dei porci ciechi',
  collinearMove: 'Mossa collineare', morphysMate: 'Matto di Morphy', railroadMate: 'Matto a binario', castlingMate: 'Matto con arrocco',
};
export const themeName = (t: string) => THEME_IT[t] ?? t;

export const THEME_GROUPS: { nome: string; temi: string[] }[] = [
  { nome: 'Tattiche', temi: ['fork', 'pin', 'skewer', 'discoveredAttack', 'doubleCheck', 'deflection', 'attraction', 'clearance', 'interference', 'intermezzo', 'xRayAttack', 'capturingDefender', 'hangingPiece', 'trappedPiece', 'sacrifice', 'quietMove', 'defensiveMove', 'exposedKing', 'zugzwang'] },
  { nome: 'Matti', temi: ['mateIn1', 'mateIn2', 'mateIn3', 'mateIn4', 'backRankMate', 'smotheredMate', 'anastasiaMate', 'arabianMate', 'hookMate', 'doubleBishopMate', 'bodenMate', 'dovetailMate'] },
  { nome: 'Fasi', temi: ['opening', 'middlegame', 'endgame', 'kingsideAttack', 'queensideAttack', 'attackingF2F7', 'advancedPawn', 'promotion'] },
  { nome: 'Finali', temi: ['pawnEndgame', 'rookEndgame', 'bishopEndgame', 'knightEndgame', 'queenEndgame', 'queenRookEndgame'] },
];

/** dai tipi di errore nelle partite ai temi dei puzzle per allenarli */
export const TAG_TO_THEMES: Record<string, string[]> = {
  pezzo_in_presa: ['hangingPiece', 'trappedPiece'],
  forchetta: ['fork'],
  tattica_subita: ['fork', 'pin', 'skewer', 'discoveredAttack', 'defensiveMove'],
  tattica_mancata: ['fork', 'pin', 'skewer', 'discoveredAttack', 'deflection', 'attraction', 'capturingDefender'],
  matto_mancato: ['mateIn2', 'mateIn3', 'backRankMate'],
  matto_subito: ['defensiveMove', 'backRankMate'],
  finale: ['endgame', 'rookEndgame', 'pawnEndgame'],
  apertura: ['opening', 'attackingF2F7'],
  mediogioco: ['middlegame', 'kingsideAttack'],
};
