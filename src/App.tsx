import { lazy, Suspense } from 'react';
import { Route, Routes } from 'react-router';
import { Loading, NotFound } from './components/kit';
import { PublicLayout } from './components/PublicLayout';
import { Home } from './pages/Home';
import { Reader } from './pages/Reader';

// Loaded on demand, so that nobody downloads the pages of another role.
const WalletArea = lazy(async () => ({ default: (await import('./pages/wallet')).WalletArea }));
const OwnerArea = lazy(async () => ({ default: (await import('./pages/owner')).OwnerArea }));
const AdminArea = lazy(async () => ({ default: (await import('./pages/admin')).AdminArea }));
const Login = lazy(async () => ({ default: (await import('./pages/Login')).Login }));
const Lab = lazy(async () => ({ default: (await import('./pages/Lab')).Lab }));
const FareCheck = lazy(async () => ({
  default: (await import('./pages/FareCheck')).FareCheck,
}));
const RequireRole = lazy(async () => ({
  default: (await import('./auth/RequireRole')).RequireRole,
}));

export function App() {
  return (
    <div className="min-h-dvh overflow-x-clip">
      <Suspense
        fallback={
          <div className="mx-auto max-w-5xl px-4 py-16">
            <Loading />
          </div>
        }
      >
        <Routes>
          <Route element={<PublicLayout />}>
            <Route path="/" element={<Home />} />
            <Route path="/reader" element={<Reader />} />
            <Route path="/fare-check" element={<FareCheck />} />
            <Route path="/lab" element={<Lab />} />
            <Route path="/login" element={<Login />} />
            <Route path="*" element={<NotFound />} />
          </Route>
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
        </Routes>
      </Suspense>
    </div>
  );
}
