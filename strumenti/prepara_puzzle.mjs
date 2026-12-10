// Prepara i puzzle per l'app a partire dal database pubblico di Lichess (CC0).
// Uso: node strumenti/prepara_puzzle.mjs /percorso/lichess_db_puzzle.csv.zst
// Scrive public/puzzles/r<fascia>.json (fasce da 100 punti) e public/puzzles/indice.json
import fs from 'node:fs';
import zlib from 'node:zlib';
import readline from 'node:readline';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const input = process.argv[2];
if (!input) { console.error('Manca il percorso del file .csv.zst'); process.exit(1); }
const outDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'puzzles');
fs.mkdirSync(outDir, { recursive: true });

const PER_FASCIA = 12000;
const fasce = new Map(); // fascia -> {n, rows}
const temi = new Map();

// reservoir sampling per fascia, così ogni fascia è un campione casuale dei puzzle buoni
function aggiungi(fascia, row) {
  let f = fasce.get(fascia);
  if (!f) { f = { n: 0, rows: [] }; fasce.set(fascia, f); }
  f.n++;
  if (f.rows.length < PER_FASCIA) f.rows.push(row);
  else {
    const j = Math.floor(Math.random() * f.n);
    if (j < PER_FASCIA) f.rows[j] = row;
  }
}

const stream = fs.createReadStream(input).pipe(zlib.createZstdDecompress());
const rl = readline.createInterface({ input: stream });
let first = true, lette = 0, tenute = 0;
for await (const line of rl) {
  if (first) { first = false; continue; }
  lette++;
  const c = line.split(',');
  const [id, fen, moves, rating, rd, pop, plays, themes] = c;
  if (+pop < 85 || +plays < 300 || +rd > 90) continue;
  const r = +rating;
  const fascia = Math.max(4, Math.min(30, Math.floor(r / 100)));
  aggiungi(fascia, [id, fen, moves, r, themes]);
  tenute++;
}

const indice = { fasce: {}, temi: {}, totale: 0 };
for (const [fascia, f] of [...fasce.entries()].sort((a, b) => a[0] - b[0])) {
  f.rows.sort((a, b) => a[3] - b[3]);
  for (const row of f.rows) for (const t of row[4].split(' ')) temi.set(t, (temi.get(t) || 0) + 1);
  fs.writeFileSync(path.join(outDir, `r${fascia}.json`), JSON.stringify(f.rows));
  indice.fasce[fascia] = f.rows.length;
  indice.totale += f.rows.length;
}
indice.temi = Object.fromEntries([...temi.entries()].sort((a, b) => b[1] - a[1]));
fs.writeFileSync(path.join(outDir, 'indice.json'), JSON.stringify(indice, null, 1));
console.log(`lette ${lette}, valide ${tenute}, salvate ${indice.totale} in ${fasce.size} fasce`);
