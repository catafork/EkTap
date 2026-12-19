import { lazy, Suspense } from 'react';
import { NavLink, Route, Routes } from 'react-router';
import { Home } from './pages/Home';
import { Reader } from './pages/Reader';
import { Wallet } from './pages/Wallet';
import { Owner } from './pages/Owner';
import { Admin } from './pages/Admin';
import { Lab } from './pages/Lab';

// Loaded on demand so that /reader never runs the login code.
const Login = lazy(async () => ({ default: (await import('./pages/Login')).Login }));
const RequireRole = lazy(async () => ({
  default: (await import('./auth/RequireRole')).RequireRole,
}));

const ROUTES = [
  { path: '/', label: 'Home' },
  { path: '/reader', label: 'Reader' },
  { path: '/wallet', label: 'Wallet' },
  { path: '/owner', label: 'Owner' },
  { path: '/admin', label: 'Admin' },
  { path: '/lab', label: 'Lab' },
  { path: '/login', label: 'Log in' },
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
        <Suspense fallback={<p>Loading…</p>}>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/reader" element={<Reader />} />
            <Route
              path="/wallet"
              element={
                <RequireRole role="PASSENGER">
                  <Wallet />
                </RequireRole>
              }
            />
            <Route
              path="/owner"
              element={
                <RequireRole role="OWNER">
                  <Owner />
                </RequireRole>
              }
            />
            <Route
              path="/admin"
              element={
                <RequireRole role="ADMIN">
                  <Admin />
                </RequireRole>
              }
            />
            <Route path="/lab" element={<Lab />} />
            <Route path="/login" element={<Login />} />
            <Route path="*" element={<h1>Not found</h1>} />
          </Routes>
        </Suspense>
      </main>
    </>
  );
}
