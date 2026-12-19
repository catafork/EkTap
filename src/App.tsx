import { NavLink, Route, Routes } from 'react-router';
import { Home } from './pages/Home';
import { Reader } from './pages/Reader';
import { Wallet } from './pages/Wallet';
import { Owner } from './pages/Owner';
import { Admin } from './pages/Admin';
import { Lab } from './pages/Lab';

const ROUTES = [
  { path: '/', label: 'Home' },
  { path: '/reader', label: 'Reader' },
  { path: '/wallet', label: 'Wallet' },
  { path: '/owner', label: 'Owner' },
  { path: '/admin', label: 'Admin' },
  { path: '/lab', label: 'Lab' },
];

export function App() {
  return (
    <>
      <header>
        <nav aria-label="Main">
          <ul>
            {ROUTES.map((route) => (
              <li key={route.path}>
                <NavLink to={route.path} end={route.path === '/'}>
                  {route.label}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
      </header>
      <main>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/reader" element={<Reader />} />
          <Route path="/wallet" element={<Wallet />} />
          <Route path="/owner" element={<Owner />} />
          <Route path="/admin" element={<Admin />} />
          <Route path="/lab" element={<Lab />} />
          <Route path="*" element={<h1>Not found</h1>} />
        </Routes>
      </main>
    </>
  );
}
