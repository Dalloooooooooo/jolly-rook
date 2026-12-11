import { useEffect, useMemo, useRef, useState } from 'react';
import { Cloud, LogOut, Download, Microscope, Puzzle, Repeat, Swords, Trash2 } from 'lucide-react';
import { cloudConfigured, cloudSignIn, cloudSignOut, useCloud } from '../cloud';
import { AI_MODELS, aiCached, aiDelete, aiLoad, aiSupported, useAi } from '../ai';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, exportAll, getRating, importAll, saveSettings, type Settings as S } from '../db';
import { computeProfile } from '../profile';
import { AccuracyBadge, fmtDate, go, THEMES, useSettings } from '../ui';
import { useQueue } from './Review';
import { ConsigliCard } from './Profile';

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
          <div className="tile-ico" aria-hidden="true"><Swords size={128} strokeWidth={1.4} /></div>
          <div>
            <b>Gioca</b>
            <div className="muted small">Computer adattivo ≈{Math.round(play.r)}</div>
          </div>
        </a>
        <a className="tile puzzle" href="#/puzzle">
          <div className="tile-ico" aria-hidden="true"><Puzzle size={128} strokeWidth={1.4} /></div>
          <div>
            <b>Puzzle</b>
            <div className="muted small">{Math.round(puzzle.r)} · oggi {today.filter((a) => a.ok).length}/{today.length}</div>
          </div>
        </a>
        <a className="tile errors" href="#/errori">
          <div className="tile-ico" aria-hidden="true"><Repeat size={128} strokeWidth={1.4} /></div>
          <div>
            <b>I miei errori</b>
            <div className="muted small">{due ? `${due} da ripassare oggi` : 'nulla in scadenza'}</div>
          </div>
          {due > 0 && <span className="badge">{due}</span>}
        </a>
        <a className="tile analysis" href="#/analisi">
          <div className="tile-ico" aria-hidden="true"><Microscope size={128} strokeWidth={1.4} /></div>
          <div>
            <b>Analisi libera</b>
            <div className="muted small">Stockfish 19 sulla scacchiera</div>
          </div>
        </a>
      </div>

      <div className="grid2">
        <ConsigliCard consigli={p.consigli} max={3} generali={p.analyzed < 3} />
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
      <AccountCard />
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
      <AiSettings />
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

function AiSettings() {
  const s = useSettings();
  const ai = useAi();
  const [cached, setCached] = useState<Record<string, boolean>>({});
  const refresh = () => Promise.all(AI_MODELS.map(async (m) => [m.id, await aiCached(m.id)] as const)).then((r) => setCached(Object.fromEntries(r)));
  useEffect(() => {
    refresh();
  }, [ai.phase]);
  const supported = aiSupported();
  const attiva = async () => {
    await saveSettings({ aiOn: true });
    aiLoad(s.aiModel).then(refresh, () => {});
  };
  return (
    <div className="card">
      <b>Insegnante AI</b>
      <p className="small muted" style={{ marginTop: 0 }}>
        Un modello linguistico che gira sul tuo dispositivo (WebGPU): commenta le tue mosse mentre giochi e risponde alle domande in revisione.
        Niente chiavi né costi; si scarica una volta e resta nel browser. Le mosse le calcola sempre Stockfish: l’insegnante te le spiega.
      </p>
      {!supported && <p className="small err">Questo browser non supporta WebGPU. Su iPhone serve iOS 26 o successivo (Safari); sul Mac Safari o Chrome aggiornati.</p>}
      <div className="ai-models">
        {AI_MODELS.map((m) => (
          <label key={m.id} className={`ai-model ${s.aiModel === m.id ? 'on' : ''}`}>
            <input type="radio" name="aimodel" checked={s.aiModel === m.id} onChange={() => { saveSettings({ aiModel: m.id }); if (s.aiOn) aiLoad(m.id).then(refresh, () => {}); }} />
            <div>
              <b>{m.nome}</b>
              <div className="tiny muted">{m.nota}{cached[m.id] ? ' · già scaricato' : ''}</div>
            </div>
            <span className="peso">{m.peso}</span>
          </label>
        ))}
      </div>
      {ai.phase === 'carico' && (
        <>
          <div className="progress"><span style={{ width: `${Math.round(ai.progress * 100)}%` }} /></div>
          <div className="small muted">{ai.text}</div>
        </>
      )}
      {ai.phase === 'errore' && <p className="small err">{ai.text}</p>}
      <div className="row gap">
        {!s.aiOn ? (
          <button className="btn primary" disabled={!supported} onClick={attiva}>
            <Download size={16} /> {cached[s.aiModel] ? 'Attiva l’insegnante' : 'Scarica e attiva'}
          </button>
        ) : (
          <>
            {ai.phase !== 'carico' && (ai.phase !== 'pronto' || ai.model !== s.aiModel) && <button className="btn primary" onClick={() => aiLoad(s.aiModel).then(refresh, () => {})}><Download size={16} /> Carica il modello</button>}
            {ai.phase === 'pronto' && ai.model === s.aiModel && <span className="small pos">L’insegnante è pronto ({AI_MODELS.find((m) => m.id === ai.model)?.nome}).</span>}
            <button className="btn ghost" onClick={() => saveSettings({ aiOn: false })}>Disattiva</button>
          </>
        )}
        {cached[s.aiModel] && (
          <button className="btn ghost" onClick={() => aiDelete(s.aiModel).then(refresh)}>
            <Trash2 size={15} /> Elimina il modello
          </button>
        )}
      </div>
    </div>
  );
}

function AccountCard() {
  const c = useCloud();
  if (!cloudConfigured) return null;
  return (
    <div className="card">
      <b>Account</b>
      {c.phase === 'dentro' ? (
        <>
          <div className="account-row">
            {c.photo && <img src={c.photo} alt="" referrerPolicy="no-referrer" crossOrigin="anonymous" onError={(e) => (e.currentTarget.style.display = 'none')} />}
            <div>
              <b>{c.name ?? 'Account Google'}</b>
              <div className="tiny muted">{c.email}</div>
            </div>
          </div>
          <p className="small muted" style={{ marginTop: 0 }}>
            <Cloud size={14} style={{ verticalAlign: '-2px' }} /> Impostazioni e nomi utente sono salvati nel tuo account{c.syncedAt ? ' e aggiornati' : ''}.
          </p>
          {c.error && <p className="small err">{c.error}</p>}
          <button className="btn ghost" onClick={cloudSignOut}><LogOut size={15} /> Esci</button>
        </>
      ) : (
        <>
          <p className="small muted" style={{ marginTop: 0 }}>Accedi con Google per ritrovare impostazioni e nomi utente di chess.com e lichess su tutti i tuoi dispositivi.</p>
          {c.phase === 'errore' && <p className="small err">{c.error}</p>}
          <button className="btn primary" onClick={cloudSignIn} disabled={c.phase === 'carico'}>Accedi con Google</button>
        </>
      )}
    </div>
  );
}
