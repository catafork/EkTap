import { useEffect, useState } from 'react';
import { useAuth } from '@clerk/react';
import type { Role } from '../../shared/roles';
import { fetchRole } from './clerk';

// One /api/me call per signed-in user, shared by every caller on the page.
const roles = new Map<string, Promise<Role | null>>();

/** The signed-in user's role, null when signed out, undefined while it loads. */
export function useRole(): Role | null | undefined {
  const { isLoaded, userId } = useAuth();
  const [loaded, setLoaded] = useState<{ userId: string; role: Role | null }>();

  useEffect(() => {
    if (!userId) return;
    if (!roles.has(userId))
      roles.set(
        userId,
        fetchRole().catch(() => null),
      );
    let current = true;
    void roles.get(userId)!.then((role) => {
      if (current) setLoaded({ userId, role });
    });
    return () => {
      current = false;
    };
  }, [userId]);

  if (!isLoaded) return undefined;
  if (!userId) return null;
  return loaded?.userId === userId ? loaded.role : undefined;
}
