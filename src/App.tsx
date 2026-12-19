import { lazy, Suspense } from 'react';
import { Route, Routes } from 'react-router';
import { SiteHeader } from './components/SiteHeader';
import { Home } from './pages/Home';
import { Reader } from './pages/Reader';
import { Wallet } from './pages/Wallet';
import { Owner } from './pages/Owner';
import { Admin } from './pages/Admin';
import { Lab } from './pages/Lab';
import { pageTitle } from './ui';

// Loaded on demand: only the sign-in pages need Clerk's forms.
const Login = lazy(async () => ({
  default: (await import('./pages/Login')).Login,
}));
const SignUpPage = lazy(async () => ({
  default: (await import('./pages/Login')).SignUpPage,
}));
const AppSignIn = lazy(async () => ({
  default: (await import('./pages/AppSignIn')).AppSignIn,
}));
const Welcome = lazy(async () => ({
  default: (await import('./pages/Login')).Welcome,
}));
const RequireRole = lazy(async () => ({
  default: (await import('./auth/RequireRole')).RequireRole,
}));

export function App() {
  return (
    <div className="min-h-dvh">
      <SiteHeader />
      <main className="mx-auto max-w-6xl px-4 py-8 sm:py-12">
        <Suspense fallback={<p className="text-muted-foreground">Loading…</p>}>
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
            <Route path="/login/*" element={<Login />} />
            <Route path="/signup/*" element={<SignUpPage />} />
            <Route path="/welcome" element={<Welcome />} />
            <Route path="/app-sign-in" element={<AppSignIn />} />
            <Route path="*" element={<h1 className={pageTitle}>Not found</h1>} />
          </Routes>
        </Suspense>
      </main>
    </div>
  );
}
