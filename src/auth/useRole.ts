import { useEffect, useState } from 'react';
import type { Role } from '../../shared/roles';
import { fetchRole, supabase } from './supabase';

type MaybeRole = Role | null | undefined;

// One role for the whole page, fetched once per sign-in or sign-out and shared by every caller.
let current: MaybeRole = undefined;
const listeners = new Set<(role: MaybeRole) => void>();
let watching = false;

function publish(role: MaybeRole) {
  current = role;
  for (const listener of listeners) listener(role);
}

function watch() {
  if (watching) return;
  watching = true;
  supabase.auth.onAuthStateChange(() => {
    // Not awaited inside the callback: supabase-js waits for it, and fetchRole reads the session.
    setTimeout(() => {
      fetchRole().then(publish, () => publish(null));
    });
  });
}

/** The signed-in user's role, null when signed out, undefined while it loads. Follows sign-in and sign-out. */
export function useRole(): MaybeRole {
  const [role, setRole] = useState<MaybeRole>(current);
  useEffect(() => {
    watch();
    listeners.add(setRole);
    setRole(current);
    return () => {
      listeners.delete(setRole);
    };
  }, []);
  return role;
}
