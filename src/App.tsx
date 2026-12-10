import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from './db';
import { useRoute } from './ui';
import Home, { Settings } from './pages/Home';
import Play from './pages/Play';
import Review, { useQueue } from './pages/Review';
import Puzzles from './pages/Puzzles';
import Training from './pages/Training';
import Games from './pages/Games';
import Profile from './pages/Profile';

const NAV = [
  { href: '#/', id: '', label: 'Home', ico: '⌂' },
  { href: '#/gioca', id: 'gioca', label: 'Gioca', ico: '♞' },
  { href: '#/puzzle', id: 'puzzle', label: 'Puzzle', ico: '🧩' },
  { href: '#/errori', id: 'errori', label: 'I miei errori', ico: '↻' },
  { href: '#/partite', id: 'partite', label: 'Partite', ico: '☰' },
  { href: '#/stile', id: 'stile', label: 'Il mio stile', ico: '📈' },
  { href: '#/analisi', id: 'analisi', label: 'Analisi', ico: '🔍' },
  { href: '#/impostazioni', id: 'impostazioni', label: 'Impostazioni', ico: '⚙' },
];

export default function App() {
  const { parts, query } = useRoute();
  const page = parts[0] ?? '';
  const [menu, setMenu] = useState(false);
  const due = useLiveQuery(() => db.mistakes.where('due').belowOrEqual(Date.now()).count(), [], 0);
  const q = useQueue();
  useEffect(() => setMenu(false), [page, parts[1]]);

  let body;
  switch (page) {
    case 'gioca':
      body = <Play key={query.toString()} />;
      break;
    case 'revisione':
      body = <Review key={parts[1]} id={+parts[1]} initialPly={query.get('ply') ? +query.get('ply')! : undefined} />;
      break;
    case 'analisi':
      body = <Review key={'a' + (query.get('fen') ?? '')} fen={query.get('fen') ?? undefined} />;
      break;
    case 'puzzle':
      body = <Puzzles key={query.toString()} />;
      break;
    case 'errori':
      body = <Training />;
      break;
    case 'partite':
      body = <Games />;
      break;
    case 'stile':
      body = <Profile />;
      break;
    case 'impostazioni':
      body = <Settings />;
      break;
    default:
      body = <Home />;
  }
  const activeId = page === 'revisione' ? 'partite' : page;

  return (
    <div className="app">
      <header className="topbar">
        <button className="hamb" onClick={() => setMenu(!menu)} aria-label="Menu">☰</button>
        <a className="logo" href="#/">♞ <span>Palestra</span></a>
      </header>
      <nav className={`side ${menu ? 'open' : ''}`}>
        <a className="logo big" href="#/">♞ <span>Palestra</span></a>
        {NAV.map((n) => (
          <a key={n.id} href={n.href} className={activeId === n.id ? 'active' : ''}>
            <span className="ico">{n.ico}</span> {n.label}
            {n.id === 'errori' && due > 0 && <span className="badge">{due}</span>}
            {n.id === 'partite' && (q.current || q.pending.length > 0) && <span className="spin" title="Analisi in corso">◌</span>}
          </a>
        ))}
      </nav>
      <main className="main">{body}</main>
    </div>
  );
}
