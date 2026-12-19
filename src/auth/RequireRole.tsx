import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Navigate } from 'react-router';
import { useAuth } from '@clerk/react';
import type { Role } from '../../shared/roles';
import { fetchRole } from './clerk';

type State = { status: 'LOADING' } | { status: 'FAILED' } | { status: 'LOADED'; role: Role | null };

const ALERT = 'rounded-2xl bg-destructive/10 px-5 py-4 text-foreground';

/** Shows its children to one role. The server checks the role again on every request. */
export function RequireRole({ role, children }: { role: Role; children: ReactNode }) {
  const { isLoaded, userId } = useAuth();
  const [state, setState] = useState<State>({ status: 'LOADING' });

  useEffect(() => {
    if (!isLoaded) return;
    fetchRole().then(
      (loaded) => setState({ status: 'LOADED', role: loaded }),
      () => setState({ status: 'FAILED' }),
    );
  }, [isLoaded, userId]);

  if (state.status === 'LOADING') return <p className="text-muted-foreground">Loading…</p>;
  if (state.status === 'FAILED') {
    return (
      <p role="alert" className={ALERT}>
        Could not load your account. Check your connection and reload.
      </p>
    );
  }
  if (state.role === null) return <Navigate to="/login" replace />;
  return state.role === role ? (
    children
  ) : (
    <p role="alert" className={ALERT}>
      Your account cannot open this page.
    </p>
  );
}
