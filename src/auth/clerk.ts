import type { Role } from '../../shared/roles';

// The Clerk instance ClerkProvider puts on window, so code outside React can ask for a token.
declare global {
  interface Window {
    Clerk?: { session?: { getToken(): Promise<string | null> } | null };
  }
}

/** The signed-in user's session token for our API, or null when nobody is signed in. */
export async function sessionToken(): Promise<string | null> {
  return (await window.Clerk?.session?.getToken()) ?? null;
}

/** The signed-in user's role, or null when nobody is signed in. */
export async function fetchRole(): Promise<Role | null> {
  const token = await sessionToken();
  if (token === null) return null;
  const response = await fetch('/api/me', { headers: { Authorization: `Bearer ${token}` } });
  if (response.status === 401) return null;
  if (!response.ok) throw new Error(`could not load your account (${response.status})`);
  const me: { role: Role } = await response.json();
  return me.role;
}
