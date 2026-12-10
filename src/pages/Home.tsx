import { useMemo, useRef, useState } from 'react';
import { Microscope, Puzzle, Repeat, Swords } from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, exportAll, getRating, importAll, saveSettings, type Settings as S } from '../db';
import { computeProfile } from '../profile';
import { AccuracyBadge, fmtDate, go, THEMES, useSettings } from '../ui';
import { useQueue } from './Review';

export default function Home() {
  const settings = useSettings();
  const games = useLiveQuery(() => db.games.orderBy('date').reverse().toArray(), [], []);
  const attempts = useLiveQuery(() => db.attempts.toArray(), [], []);
  const due = useLiveQuery(() => db.mistakes.where('due').belowOrEqual(Date.now()).count(), [], 0);
  const play = useLiveQuery(() => getRating('play'), [], { r: 1000, n: 0 });
  const puzzle = useLiveQuery(() => getRating('puzzle'), [], { r: 1200, n: 0 });
  const q = useQueue();
  const p = useMemo(() => computeProfile(games ?? [], attempts ?? []), [games, attempts]);
  const today = (attempts ?? []).filter((a) => a.date > new Date().setHours(0, 0, 0, 0));
  const focus = p.debolezze[0];
  const ora = new Date().getHours();
  const saluto = ora < 13 ? 'Buongiorno' : ora < 18 ? 'Buon pomeriggio' : 'Buonasera';

  return (
    <div className="page">
      <h1>{saluto}{settings.chesscomUser ? `, ${settings.chesscomUser}` : ''}</h1>
      {!games?.length && (
        <div className="card hero">
          <b>Per iniziare</b>
          <p>Importa le tue partite da chess.com: le analizzo tutte, trovo i tuoi errori ricorrenti e costruisco gli esercizi su misura.</p>
          <div className="row gap">
            <button className="btn primary" onClick={() => go('#/partite')}>Importa da chess.com</button>
            <button className="btn" onClick={() => go('#/gioca')}>Gioca subito</button>
          </div>
        </div>
      )}
      <div className="tiles">
        <a className="tile play" href="#/gioca">
          <div className="tile-ico"><Swords size={24} /></div>
          <div>
            <b>Gioca</b>
            <div className="muted small">Computer adattivo ≈{Math.round(play.r)}</div>
          </div>
        </a>
        <a className="tile puzzle" href="#/puzzle">
          <div className="tile-ico"><Puzzle size={24} /></div>
          <div>
            <b>Puzzle</b>
            <div className="muted small">{Math.round(puzzle.r)} · oggi {today.filter((a) => a.ok).length}/{today.length}</div>
          </div>
        </a>
        <a className="tile errors" href="#/errori">
          <div className="tile-ico"><Repeat size={24} /></div>
          <div>
            <b>I miei errori</b>
            <div className="muted small">{due ? `${due} da ripassare oggi` : 'nulla in scadenza'}</div>
          </div>
          {due > 0 && <span className="badge">{due}</span>}
        </a>
        <a className="tile analysis" href="#/analisi">
          <div className="tile-ico"><Microscope size={24} /></div>
          <div>
            <b>Analisi libera</b>
            <div className="muted small">Stockfish 19 sulla scacchiera</div>
          </div>
        </a>
      </div>

      <div className="grid2">
        <div className="card">
          <b>Focus della settimana</b>
          {focus ? (
            <>
              <p>
                <b>{focus.titolo}.</b> {focus.testo}
              </p>
              <button className="btn primary" onClick={() => go(focus.azione.href)}>{focus.azione.label}</button>
              {p.debolezze.length > 1 && <p className="muted small">Poi: {p.debolezze.slice(1, 3).map((d) => d.titolo.toLowerCase()).join(', ')}. <a href="#/stile">Profilo completo →</a></p>}
            </>
          ) : (
            <p className="muted small">Quando avrò analizzato qualche tua partita ti dirò su cosa concentrarti.</p>
          )}
        </div>
        <div className="card">
          <b>Ultime partite</b>
          {q.current && <div className="muted small">Analisi in corso: {q.progress ? Math.round((100 * q.progress.done) / q.progress.total) : 0}% · {q.pending.length} in coda</div>}
          <div className="mini-games">
            {(games ?? []).slice(0, 6).map((g) => (
              <div key={g.id} className={`mini ${g.userScore === 1 ? 'win' : g.userScore === 0 ? 'loss' : 'draw'}`} onClick={() => go(`#/revisione/${g.id}`)}>
                <span>{g.userColor === 'w' ? g.black : g.white}</span>
                <span className="muted small">{fmtDate(g.date)}</span>
                <AccuracyBadge value={g.analysis && g.userColor ? g.analysis.accuracy[g.userColor] : null} />
              </div>
            ))}
            {!games?.length && <div className="muted small">Nessuna partita ancora.</div>}
          </div>
        </div>
      </div>
    </div>
  );
}

export function Settings() {
  const s = useSettings();
  const file = useRef<HTMLInputElement>(null);
  const [msg, setMsg] = useState('');
  const set = (p: Partial<S>) => saveSettings(p);

  async function doExport() {
    const data = await exportAll();
    const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `scacchi-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
  }
  async function doImport(f: File) {
    if (!confirm('Il backup sostituisce tutti i dati attuali. Continuare?')) return;
    await importAll(JSON.parse(await f.text()));
    setMsg('Backup ripristinato.');
  }
  async function reset() {
    if (!confirm('Cancellare tutte le partite, gli errori, i puzzle e le valutazioni? Non si può annullare.')) return;
    await Promise.all([db.games.clear(), db.mistakes.clear(), db.attempts.clear(), db.ratings.clear(), db.kv.clear()]);
    setMsg('Dati cancellati.');
  }

  return (
    <div className="page narrow">
      <h1>Impostazioni</h1>
      <div className="card form">
        <label className="field">
          <span>Nome utente chess.com</span>
          <input value={s.chesscomUser} onChange={(e) => set({ chesscomUser: e.target.value.trim() })} />
        </label>
        <label className="field">
          <span>Nome utente lichess</span>
          <input value={s.lichessUser} onChange={(e) => set({ lichessUser: e.target.value.trim() })} />
        </label>
        <label className="field">
          <span>Profondità dell’analisi</span>
          <select value={s.depth} onChange={(e) => set({ depth: +e.target.value })}>
            <option value={11}>Veloce (11)</option>
            <option value={14}>Normale (14)</option>
            <option value={17}>Accurata (17)</option>
            <option value={20}>Massima (20, lenta)</option>
          </select>
        </label>
        <label className="field">
          <span>Scacchiera</span>
          <div className="seg">
            {(['azzurro', 'verde', 'marrone', 'grigio'] as const).map((t) => (
              <button key={t} className={`swatch-btn ${s.boardTheme === t ? 'on' : ''}`} onClick={() => set({ boardTheme: t })}>
                <span className="swatch" style={{ background: `linear-gradient(135deg, ${THEMES[t][0]} 50%, ${THEMES[t][1]} 50%)` }} />
                {t[0].toUpperCase() + t.slice(1)}
              </button>
            ))}
          </div>
        </label>
        <label className="check"><input type="checkbox" checked={s.sound} onChange={(e) => set({ sound: e.target.checked })} /> Suoni</label>
        <label className="check"><input type="checkbox" checked={s.autoAnalyze} onChange={(e) => set({ autoAnalyze: e.target.checked })} /> Analizza in automatico le partite nuove</label>
        <label className="check"><input type="checkbox" checked={s.showEvalInPlay} onChange={(e) => set({ showEvalInPlay: e.target.checked })} /> Mostra la valutazione mentre giochi</label>
      </div>
      <div className="card">
        <b>Dati</b>
        <p className="muted small">Tutto resta nel browser di questo computer. Fai un backup ogni tanto.</p>
        <div className="row gap wrap">
          <button className="btn" onClick={doExport}>Esporta backup</button>
          <button className="btn" onClick={() => file.current?.click()}>Ripristina backup</button>
          <input ref={file} type="file" accept=".json" hidden onChange={(e) => e.target.files?.[0] && doImport(e.target.files[0])} />
          <button className="btn danger" onClick={reset}>Cancella tutto</button>
        </div>
        {msg && <div className="status">{msg}</div>}
      </div>
      <p className="muted tiny">Motore: Stockfish 19 (GPL) · Puzzle: database Lichess (CC0) · Scacchiera: chessground (GPL).</p>
    </div>
  );
}
