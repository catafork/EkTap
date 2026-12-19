import { createClient } from '@supabase/supabase-js';
import type { Role } from '../../shared/roles';

/** Used for login only. Every table is read and written through Express. */
export const supabase = createClient(
  import.meta.env.VITE_SUPABASE_URL,
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
);

/** The signed-in user's role, or null when nobody is signed in. */
export async function fetchRole(): Promise<Role | null> {
  const { data } = await supabase.auth.getSession();
  if (data.session === null) return null;
  const response = await fetch('/api/me', {
    headers: { Authorization: `Bearer ${data.session.access_token}` },
  });
  if (response.status === 401) return null;
  if (!response.ok) throw new Error(`could not load your account (${response.status})`);
  const me: { role: Role } = await response.json();
  return me.role;
}
