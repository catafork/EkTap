import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Navigate, useNavigate } from 'react-router';
import type { Role } from '../../shared/roles';
import { outlinedButton } from '../ui';
import { fetchRole, supabase } from './supabase';

type State = { status: 'LOADING' } | { status: 'FAILED' } | { status: 'LOADED'; role: Role | null };

const ALERT = 'rounded-2xl bg-error-container px-5 py-4 text-on-surface';

/** Shows its children to one role. The server checks the role again on every request. */
export function RequireRole({ role, children }: { role: Role; children: ReactNode }) {
  const [state, setState] = useState<State>({ status: 'LOADING' });
  const navigate = useNavigate();

  useEffect(() => {
    fetchRole().then(
      (loaded) => setState({ status: 'LOADED', role: loaded }),
      () => setState({ status: 'FAILED' }),
    );
  }, []);

  async function signOut() {
    await supabase.auth.signOut();
    navigate('/login');
  }

  if (state.status === 'LOADING') return <p className="text-on-surface-variant">Loading…</p>;
  if (state.status === 'FAILED') {
    return (
      <p role="alert" className={ALERT}>
        Could not load your account. Check your connection and reload.
      </p>
    );
  }
  if (state.role === null) return <Navigate to="/login" replace />;
  return (
    <div className="space-y-6">
      <div className="flex justify-end">
        <button type="button" onClick={signOut} className={outlinedButton}>
          Sign out
        </button>
      </div>
      {state.role === role ? (
        children
      ) : (
        <p role="alert" className={ALERT}>
          Your account cannot open this page.
        </p>
      )}
    </div>
  );
}
