import { useMemo } from 'react';
import { PieceIcon } from '../icons';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, getRating } from '../db';
import { computeProfile, type Consiglio } from '../profile';
import { Target } from 'lucide-react';
import { CLS_INFO, CLS_ORDER, FASE_NOME, TAG_NOME } from '../chessutil';
import { themeName } from '../puzzles';
import { AccuracyBadge, Bars, go, LineChart } from '../ui';

export default function Profile() {
  const games = useLiveQuery(() => db.games.toArray(), [], []);
  const attempts = useLiveQuery(() => db.attempts.toArray(), [], []);
  const ratings = useLiveQuery(() => db.ratings.orderBy('date').toArray(), [], []);
  const play = useLiveQuery(() => getRating('play'), [], { r: 1000, n: 0 });
  const puzzle = useLiveQuery(() => getRating('puzzle'), [], { r: 1200, n: 0 });
  const p = useMemo(() => computeProfile(games ?? [], attempts ?? []), [games, attempts]);

  const pr = (ratings ?? []).filter((r) => r.kind === 'puzzle');
  const gr = (ratings ?? []).filter((r) => r.kind === 'play');
  const totalCls = CLS_ORDER.reduce((a, c) => a + p.cls[c], 0);

  return (
    <div className="page">
      <h1>Il mio stile</h1>
      {p.analyzed < 3 && (
        <div className="card warn">
          Ho {p.analyzed} partite analizzate: per un profilo affidabile ne servono almeno 10. <a href="#/partite">Importa le tue partite da chess.com</a> o <a href="#/gioca">gioca contro il computer</a>.
        </div>
      )}

      <div className="stats4">
        <div className="stat"><div className="muted small">Gioco</div><div className="big">{Math.round(play.r)}</div></div>
        <div className="stat"><div className="muted small">Puzzle</div><div className="big">{Math.round(puzzle.r)}</div></div>
        <div className="stat"><div className="muted small">Precisione media</div><div className="big"><AccuracyBadge value={p.acc.all} /></div></div>
        <div className="stat"><div className="muted small">Partite (V/P/S)</div><div className="big">{p.w}<span className="muted">/{p.d}/</span>{p.l}</div></div>
      </div>

      <ConsigliCard consigli={p.consigli} generali={p.analyzed < 3} />

      <div className="grid2">
        <div className="card">
          <b>Da migliorare</b>
          {p.debolezze.length === 0 && <p className="muted small">Ancora niente di evidente. Più partite analizzi, più il quadro diventa preciso.</p>}
          <ul className="weak">
            {p.debolezze.slice(0, 6).map((d) => (
              <li key={d.key}>
                <div>
                  <b>{d.titolo}</b>
                  <div className="muted small">{d.testo}</div>
                </div>
                <button className="btn small" onClick={() => go(d.azione.href)}>{d.azione.label}</button>
              </li>
            ))}
          </ul>
        </div>
        <div className="card">
          <b>Il tuo stile</b>
          {p.stile.length ? <ul className="plain">{p.stile.map((s) => <li key={s}>{s}</li>)}</ul> : <p className="muted small">Servono almeno 3 partite analizzate.</p>}
          {p.forze.length > 0 && (
            <>
              <b>Punti di forza</b>
              <ul className="plain good">{p.forze.map((s) => <li key={s}>{s}</li>)}</ul>
            </>
          )}
        </div>
      </div>

      <div className="grid2">
        <div className="card">
          <b>Precisione per fase</b>
          <Bars
            items={(['apertura', 'mediogioco', 'finale'] as const).map((ph) => ({
              label: FASE_NOME[ph],
              value: p.phase[ph].acc ?? 0,
              max: 100,
              color: (p.phase[ph].acc ?? 0) >= 80 ? '#74c26b' : (p.phase[ph].acc ?? 0) >= 65 ? '#f2c94c' : '#ef5d4b',
              text: p.phase[ph].acc !== null ? `${Math.round(p.phase[ph].acc!)}%` : '—',
            }))}
          />
          <div className="muted small">
            Errori gravi ogni 100 mosse: {(['apertura', 'mediogioco', 'finale'] as const).map((ph) => `${FASE_NOME[ph].toLowerCase()} ${p.phase[ph].moves ? ((100 * p.phase[ph].serious) / p.phase[ph].moves).toFixed(1) : '—'}`).join(' · ')}
          </div>
        </div>
        <div className="card">
          <b>Che errori fai (ogni 10 partite)</b>
          {Object.keys(p.tagsPerGame).length === 0 ? (
            <p className="muted small">Nessun dato.</p>
          ) : (
            <Bars
              items={Object.entries(p.tagsPerGame)
                .filter(([t]) => TAG_NOME[t])
                .sort((a, b) => b[1] - a[1])
                .map(([t, v]) => ({ label: TAG_NOME[t], value: v * 10, max: Math.max(...Object.values(p.tagsPerGame)) * 10, color: '#ffa459', text: (v * 10).toFixed(1) }))}
            />
          )}
        </div>
      </div>

      <div className="grid2">
        <div className="card">
          <b>Precisione partita per partita</b>
          <LineChart points={p.trend.slice(-40).map((t, i) => ({ x: i, y: t.acc }))} min={30} max={100} label={(y) => `${Math.round(y)}%`} />
        </div>
        <div className="card">
          <b>Valutazioni nel tempo</b>
          <div className="muted small">Gioco contro il computer</div>
          <LineChart points={gr.slice(-60).map((r, i) => ({ x: i, y: r.value }))} color="#5c8bb0" height={110} />
          <div className="muted small">Puzzle</div>
          <LineChart points={pr.slice(-120).map((r, i) => ({ x: i, y: r.value }))} color="#26c2a3" height={110} />
        </div>
      </div>

      <div className="grid2">
        <div className="card">
          <b>Aperture</b>
          {p.openings.length === 0 ? (
            <p className="muted small">Nessun dato.</p>
          ) : (
            <table className="table">
              <thead>
                <tr><th>Apertura</th><th>Col</th><th className="num">Partite</th><th className="num">Punti</th><th className="num">Precisione</th><th /></tr>
              </thead>
              <tbody>
                {p.openings.slice(0, 14).map((o) => (
                  <tr key={o.name + o.color}>
                    <td>{o.name}</td>
                    <td><PieceIcon piece="k" color={o.color} size={20} /></td>
                    <td className="num">{o.n}</td>
                    <td className={`num ${o.score >= 55 ? 'pos' : o.score < 45 ? 'neg' : ''}`}>{Math.round(o.score)}%</td>
                    <td className="num">{o.acc !== null ? Math.round(o.acc) + '%' : '—'}</td>
                    <td><button className="btn tiny ghost" onClick={() => go(`#/gioca?apertura=${encodeURIComponent(o.name)}&colore=${o.color}`)}>allena</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        <div className="card">
          <b>Abitudini</b>
          <table className="table">
            <tbody>
              <tr><td>Arrocchi</td><td className="num">{Math.round(p.tend.castlePct)}% delle partite</td></tr>
              <tr><td>Arrocco in media alla mossa</td><td className="num">{p.tend.castleMove ? p.tend.castleMove.toFixed(1) : '—'}</td></tr>
              <tr><td>Arrocco lungo</td><td className="num">{Math.round(p.tend.longCastlePct)}%</td></tr>
              <tr><td>Donna fuori nelle prime 8 mosse</td><td className="num">{Math.round(p.tend.earlyQueenPct)}%</td></tr>
              <tr><td>Mosse di cattura</td><td className="num">{Math.round(p.tend.capturePct)}%</td></tr>
              <tr><td>Scacchi dati</td><td className="num">{Math.round(p.tend.checkPct)}%</td></tr>
              <tr><td>Lunghezza media</td><td className="num">{Math.round(p.tend.avgLen)} mosse</td></tr>
            </tbody>
          </table>
          <b>Le tue mosse</b>
          <div className="clsbar">
            {CLS_ORDER.filter((c) => p.cls[c]).map((c) => (
              <span key={c} style={{ flex: p.cls[c], background: CLS_INFO[c].colore }} title={`${CLS_INFO[c].nome}: ${p.cls[c]} (${((100 * p.cls[c]) / totalCls).toFixed(1)}%)`} />
            ))}
          </div>
          <div className="chips">
            {CLS_ORDER.filter((c) => p.cls[c]).map((c) => (
              <span key={c} className="chip static"><i className="dot" style={{ background: CLS_INFO[c].colore }} /> {CLS_INFO[c].nome} {((100 * p.cls[c]) / (totalCls || 1)).toFixed(1)}%</span>
            ))}
          </div>
        </div>
      </div>

      <div className="card">
        <b>Puzzle per tema</b>
        {p.themes.length === 0 ? (
          <p className="muted small">Risolvi qualche puzzle per vedere i tuoi temi forti e deboli.</p>
        ) : (
          <Bars
            items={p.themes.filter((t) => t.n >= 3).slice(0, 20).map((t) => ({
              label: `${themeName(t.theme)} (${t.n})`, value: t.pct, max: 100,
              color: t.pct >= 70 ? '#74c26b' : t.pct >= 50 ? '#f2c94c' : '#ef5d4b', text: `${Math.round(t.pct)}%`,
            }))}
          />
        )}
      </div>
    </div>
  );
}

/** "Su cosa concentrarti": abitudini da allenare, scelte in base alle partite */
export function ConsigliCard({ consigli, max, generali }: { consigli: Consiglio[]; max?: number; generali?: boolean }) {
  const lista = max ? consigli.slice(0, max) : consigli;
  return (
    <div className="card consigli">
      <div className="consigli-head">
        <Target size={18} />
        <b>Su cosa concentrarti</b>
      </div>
      <p className="muted small" style={{ marginTop: 2 }}>
        {generali ? 'I principi base da curare per primi. Quando avrò analizzato almeno 3 tue partite li sceglierò in base al tuo gioco.' : 'Scelti in base alle tue partite analizzate, dal più importante.'}
      </p>
      <ol className="consigli-list">
        {lista.map((c, i) => (
          <li key={c.key}>
            <span className="cons-n">{i + 1}</span>
            <div>
              <b>{c.titolo}</b>
              <div className="small muted">{c.perche}</div>
              <div className="small cons-come">{c.come}</div>
              {c.azione && <button className="btn small" onClick={() => go(c.azione!.href)}>{c.azione.label}</button>}
            </div>
          </li>
        ))}
      </ol>
      {max && consigli.length > max && <a className="small" href="#/stile">Tutti i consigli ({consigli.length}) →</a>}
    </div>
  );
}
