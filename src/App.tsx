import { lazy, Suspense } from 'react';
import { NavLink, Route, Routes, useNavigate } from 'react-router';
import type { Role } from '../shared/roles';
import { supabase } from './auth/supabase';
import { useRole } from './auth/useRole';
import { Home } from './pages/Home';
import { Reader } from './pages/Reader';
import { Wallet } from './pages/Wallet';
import { Owner } from './pages/Owner';
import { Admin } from './pages/Admin';
import { Lab } from './pages/Lab';
import { Logo } from './Logo';
import { pageTitle } from './ui';

// Loaded on demand so that /reader never runs the login code.
const Login = lazy(async () => ({
  default: (await import('./pages/Login')).Login,
}));
const RequireRole = lazy(async () => ({
  default: (await import('./auth/RequireRole')).RequireRole,
}));

/** Menu links; a page for one role shows only to that role. */
const LINKS: { path: string; label: string; role?: Role }[] = [
  { path: '/', label: 'Home' },
  { path: '/reader', label: 'Conductor app' },
  { path: '/wallet', label: 'Wallet', role: 'PASSENGER' },
  { path: '/owner', label: 'My buses', role: 'OWNER' },
  { path: '/admin', label: 'Admin', role: 'ADMIN' },
];

const linkClass = ({ isActive }: { isActive: boolean }) =>
  'block whitespace-nowrap rounded-full px-4 py-2 text-sm font-medium transition ' +
  (isActive
    ? 'bg-primary-container text-on-primary-container'
    : 'text-on-surface-variant hover:bg-surface-container-high');

export function App() {
  const role = useRole();
  const navigate = useNavigate();

  async function signOut() {
    await supabase.auth.signOut();
    navigate('/login');
  }

  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-10 border-b border-outline-variant/60 bg-surface/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
          <NavLink to="/" className="flex items-center gap-2.5 text-xl font-medium">
            <Logo />
            EkTap
          </NavLink>
          <nav
            aria-label="Main"
            className="-mx-1 w-full overflow-x-auto [scrollbar-width:none] sm:w-auto sm:flex-1"
          >
            <ul className="flex gap-1">
              {LINKS.filter((link) => link.role === undefined || link.role === role).map((link) => (
                <li key={link.path}>
                  <NavLink to={link.path} end={link.path === '/'} className={linkClass}>
                    {link.label}
                  </NavLink>
                </li>
              ))}
              <li className="sm:ml-auto">
                {role === null && (
                  <NavLink to="/login" className={linkClass}>
                    Log in
                  </NavLink>
                )}
                {role !== null && role !== undefined && (
                  <button
                    type="button"
                    onClick={() => void signOut()}
                    className={linkClass({ isActive: false })}
                  >
                    Sign out
                  </button>
                )}
              </li>
            </ul>
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-8 sm:py-12">
        <Suspense fallback={<p className="text-on-surface-variant">Loading…</p>}>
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
            <Route path="*" element={<h1 className={pageTitle}>Not found</h1>} />
          </Routes>
        </Suspense>
      </main>
    </div>
  );
}
