import { lazy, Suspense } from 'react';
import { Route, Routes } from 'react-router';
import { SiteHeader } from './components/SiteHeader';
import { Home } from './pages/Home';
import { Reader } from './pages/Reader';
import { Lab } from './pages/Lab';
import { pageTitle } from './ui';

// Loaded on demand, so that nobody downloads the pages of another role.
const WalletArea = lazy(async () => ({ default: (await import('./pages/wallet')).WalletArea }));
const OwnerArea = lazy(async () => ({ default: (await import('./pages/owner')).OwnerArea }));
const AdminArea = lazy(async () => ({ default: (await import('./pages/admin')).AdminArea }));
const Login = lazy(async () => ({
  default: (await import('./pages/Login')).Login,
}));
const RequireRole = lazy(async () => ({
  default: (await import('./auth/RequireRole')).RequireRole,
}));

export function App() {
  return (
    <div className="min-h-dvh overflow-x-clip">
      <SiteHeader />
      <main className="mx-auto max-w-7xl px-4 py-6 sm:py-10">
        <Suspense fallback={<p className="text-muted-foreground">Loading…</p>}>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/reader" element={<Reader />} />
            <Route
              path="/wallet/*"
              element={
                <RequireRole role="PASSENGER">
                  <WalletArea />
                </RequireRole>
              }
            />
            <Route
              path="/owner/*"
              element={
                <RequireRole role="OWNER">
                  <OwnerArea />
                </RequireRole>
              }
            />
            <Route
              path="/admin/*"
              element={
                <RequireRole role="ADMIN">
                  <AdminArea />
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
