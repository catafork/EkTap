import { lazy, Suspense } from 'react';
import { NavLink, Route, Routes } from 'react-router';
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
    <div className="min-h-dvh">
      <header className="sticky top-0 z-10 border-b border-outline-variant/60 bg-surface/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
          <NavLink to="/" className="flex items-center gap-2.5 text-xl font-medium">
            <Logo />
            EkTap
          </NavLink>
          <nav aria-label="Main" className="-mx-1 w-full overflow-x-auto [scrollbar-width:none] sm:w-auto sm:flex-1">
            <ul className="flex gap-1">
              {ROUTES.map((route) => (
                <li key={route.path} className={route.path === '/login' ? 'sm:ml-auto' : undefined}>
                  <NavLink
                    to={route.path}
                    end={route.path === '/'}
                    className={({ isActive }) =>
                      'block whitespace-nowrap rounded-full px-4 py-2 text-sm font-medium transition ' +
                      (isActive
                        ? 'bg-primary-container text-on-primary-container'
                        : 'text-on-surface-variant hover:bg-surface-container-high')
                    }
                  >
                    {route.label}
                  </NavLink>
                </li>
              ))}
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
