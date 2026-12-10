import { useState } from 'react';
import type { ReactNode } from 'react';
import { Bot, FileText } from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, saveSettings, setRating, getRating, type GameRec } from '../db';
import { chesscomStats, importChesscom, importLichess, importPgnText } from '../importers';
import { queue } from '../analysis';
import { AccuracyBadge, fmtDate, go, useSettings } from '../ui';
import { useQueue } from './Review';

const SRC: Record<GameRec['source'], ReactNode> = { app: <Bot size={17} />, chesscom: <span className="srcpill cc">C</span>, lichess: <span className="srcpill li">L</span>, pgn: <FileText size={17} /> };
const SRC_NAME: Record<GameRec['source'], string> = { app: 'THEROOOOOK', chesscom: 'chess.com', lichess: 'lichess', pgn: 'PGN' };

export default function Games() {
  const settings = useSettings();
  const q = useQueue();
  const games = useLiveQuery(() => db.games.orderBy('date').reverse().toArray(), [], []);
  const [user, setUser] = useState('');
  const [months, setMonths] = useState(3);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [pgn, setPgn] = useState('');
  const [filter, setFilter] = useState<'tutte' | 'da-analizzare' | 'vinte' | 'perse'>('tutte');
  const [src, setSrc] = useState<'chesscom' | 'lichess'>('chesscom');

  const name = user || (src === 'chesscom' ? settings.chesscomUser : settings.lichessUser);

  async function doImport() {
    if (!name) return setStatus('Scrivi il tuo nome utente.');
    setBusy(true);
    setStatus('');
    try {
      if (src === 'chesscom') {
        await saveSettings({ chesscomUser: name });
        const r = await importChesscom(name, months, setStatus);
        // prima volta: allinea la valutazione di gioco a quella rapid di chess.com
        const play = await getRating('play');
        if (play.n === 0) {
          try {
            const s = await chesscomStats(name);
            const base = s.rapid ?? s.blitz ?? s.daily;
            if (base) await setRating('play', { r: base, n: 3 });
          } catch {
            /* statistiche non disponibili */
          }
        }
        setStatus(`Importate ${r.added} partite nuove.`);
        if (r.ids.length && settings.autoAnalyze) queue.add(r.ids);
      } else {
        await saveSettings({ lichessUser: name });
        const r = await importLichess(name, months * 40, setStatus);
        setStatus(`Importate ${r.added} partite nuove.`);
        if (r.ids.length && settings.autoAnalyze) queue.add(r.ids);
      }
    } catch (e) {
      setStatus('Errore: ' + (e as Error).message);
    }
    setBusy(false);
  }
  async function doPgn() {
    const r = await importPgnText(pgn, [settings.chesscomUser, settings.lichessUser, 'Io']);
    setStatus(`Importate ${r.added} partite dal PGN.`);
    setPgn('');
    if (r.ids.length && settings.autoAnalyze) queue.add(r.ids);
  }
  async function onFile(f: File) {
    setPgn(await f.text());
  }

  const list = (games ?? []).filter((g) =>
    filter === 'da-analizzare' ? !g.analysis : filter === 'vinte' ? g.userScore === 1 : filter === 'perse' ? g.userScore === 0 : true,
  );
  const notAnalyzed = (games ?? []).filter((g) => !g.analysis).map((g) => g.id!);
  const prog = q.progress ? Math.round((100 * q.progress.done) / q.progress.total) : 0;

  return (
    <div className="page">
      <h1>Le mie partite</h1>
      <div className="grid2">
        <div className="card">
          <b>Importa da</b>
          <div className="seg">
            <button className={src === 'chesscom' ? 'on' : ''} onClick={() => setSrc('chesscom')}>chess.com</button>
            <button className={src === 'lichess' ? 'on' : ''} onClick={() => setSrc('lichess')}>lichess</button>
          </div>
          <div className="row gap">
            <input placeholder={`nome utente ${src === 'chesscom' ? 'chess.com' : 'lichess'}`} value={user || (src === 'chesscom' ? settings.chesscomUser : settings.lichessUser)} onChange={(e) => setUser(e.target.value)} />
            <select value={months} onChange={(e) => setMonths(+e.target.value)}>
              <option value={1}>ultimo mese</option>
              <option value={3}>ultimi 3 mesi</option>
              <option value={6}>ultimi 6 mesi</option>
              <option value={12}>ultimo anno</option>
              <option value={36}>ultimi 3 anni</option>
            </select>
            <button className="btn primary" disabled={busy} onClick={doImport}>{busy ? '…' : 'Importa'}</button>
          </div>
          <p className="muted small">Usa solo le partite pubbliche: nessuna password. Le partite già presenti vengono saltate.</p>
        </div>
        <div className="card">
          <b>Oppure incolla un PGN</b>
          <textarea rows={3} value={pgn} onChange={(e) => setPgn(e.target.value)} placeholder="[Event …] 1. e4 e5 …" />
          <div className="row gap">
            <button className="btn" disabled={!pgn.trim()} onClick={doPgn}>Importa PGN</button>
            <label className="btn ghost">
              Scegli file…
              <input type="file" accept=".pgn,.txt" hidden onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
            </label>
          </div>
        </div>
      </div>
      {status && <div className="status">{status}</div>}

      <div className="card">
        <div className="row between wrap">
          <div>
            <b>Analisi automatica</b>
            <div className="muted small">
              {q.current ? `Sto analizzando… ${prog}% · ${q.pending.length} in coda` : notAnalyzed.length ? `${notAnalyzed.length} partite non ancora analizzate` : 'Tutte le partite sono analizzate ✓'}
            </div>
            {q.current && <div className="progress"><span style={{ width: `${prog}%` }} /></div>}
          </div>
          <div className="row gap">
            {notAnalyzed.length > 0 && <button className="btn" onClick={() => queue.add(notAnalyzed)}>Analizza tutte</button>}
            {q.pending.length > 0 && <button className="btn ghost" onClick={() => queue.clear()}>Svuota coda</button>}
          </div>
        </div>
      </div>

      <div className="seg">
        {(['tutte', 'da-analizzare', 'vinte', 'perse'] as const).map((f) => (
          <button key={f} className={filter === f ? 'on' : ''} onClick={() => setFilter(f)}>{f.replace('-', ' ')}</button>
        ))}
      </div>
      <div className="gamelist">
        {list.length === 0 && <div className="muted">Nessuna partita. Giocane una contro il computer o importale da chess.com.</div>}
        {list.map((g) => {
          const res = g.userScore === 1 ? 'win' : g.userScore === 0 ? 'loss' : g.userScore === 0.5 ? 'draw' : '';
          const acc = g.analysis && g.userColor ? g.analysis.accuracy[g.userColor] : null;
          const bad = g.analysis && g.userColor ? g.analysis.moves.filter((m) => m.color === g.userColor && (m.cls === 'svarione' || m.cls === 'errore')).length : null;
          return (
            <div key={g.id} className={`gamerow ${res}`} onClick={() => go(`#/revisione/${g.id}`)}>
              <span className="src" title={SRC_NAME[g.source]}>{SRC[g.source]}</span>
              <span className="players">
                <span className={g.userColor === 'w' ? 'me' : ''}>{g.white}</span> {g.whiteElo ? <small>({g.whiteElo})</small> : null}
                {' – '}
                <span className={g.userColor === 'b' ? 'me' : ''}>{g.black}</span> {g.blackElo ? <small>({g.blackElo})</small> : null}
                <div className="muted small">{g.opening || '—'}</div>
              </span>
              <span className="res">{g.result.replace('1/2-1/2', '½–½')}</span>
              <span className="acccol">{g.analysis ? <AccuracyBadge value={acc} /> : q.current === g.id ? <span className="muted small">{prog}%</span> : <span className="muted small">—</span>}</span>
              <span className="badcol muted small">{bad !== null ? `${bad} errori` : ''}</span>
              <span className="date muted small">{fmtDate(g.date)}{g.timeClass ? ` · ${g.timeClass}` : ''}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
