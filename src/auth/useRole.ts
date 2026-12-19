import { useEffect, useState } from 'react';
import type { Role } from '../../shared/roles';
import { fetchRole, supabase } from './supabase';

/** Who is signed in: null when nobody is, undefined while it loads. */
export type Account = { role: Role; email: string } | null | undefined;

// One account for the whole page, fetched once per sign-in or sign-out and shared by every caller.
let current: Account = undefined;
const listeners = new Set<(account: Account) => void>();
let watching = false;

function publish(account: Account) {
  current = account;
  for (const listener of listeners) listener(account);
}

async function load(): Promise<Account> {
  const role = await fetchRole();
  if (role === null) return null;
  const { data } = await supabase.auth.getSession();
  return { role, email: data.session?.user.email ?? '' };
}

function watch() {
  if (watching) return;
  watching = true;
  supabase.auth.onAuthStateChange(() => {
    // Not awaited inside the callback: supabase-js waits for it, and fetchRole reads the session.
    setTimeout(() => {
      load().then(publish, () => publish(null));
    });
  });
}

/** The signed-in account. Follows sign-in and sign-out. */
export function useAccount(): Account {
  const [account, setAccount] = useState<Account>(current);
  useEffect(() => {
    watch();
    listeners.add(setAccount);
    setAccount(current);
    return () => {
      listeners.delete(setAccount);
    };
  }, []);
  return account;
}

/** The signed-in user's role, null when signed out, undefined while it loads. */
export function useRole(): Role | null | undefined {
  const account = useAccount();
  return account === undefined || account === null ? account : account.role;
}
