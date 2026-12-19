import { useEffect, useState } from 'react';
import { supabase } from '@/auth/supabase';
import { Button } from '@/components/ui/button';

/** Google's own four-colour G. */
function GoogleMark() {
  return (
    <svg viewBox="0 0 24 24" className="size-4" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.4h6.5a5.6 5.6 0 0 1-2.4 3.6v3h3.9c2.3-2.1 3.5-5.2 3.5-8.7Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.2 0 6-1.1 8-2.9l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.1 0-5.8-2.1-6.7-5H1.3v3.1A12 12 0 0 0 12 24Z"
      />
      <path fill="#FBBC05" d="M5.3 14.3a7.2 7.2 0 0 1 0-4.6V6.6H1.3a12 12 0 0 0 0 10.8l4-3.1Z" />
      <path
        fill="#EA4335"
        d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4A12 12 0 0 0 1.3 6.6l4 3.1c.9-2.9 3.6-4.9 6.7-4.9Z"
      />
    </svg>
  );
}

/** Whether Google sign-in is switched on in Supabase; null until known. */
function useGoogleEnabled(): boolean | null {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  useEffect(() => {
    fetch(`${import.meta.env.VITE_SUPABASE_URL}/auth/v1/settings`, {
      headers: { apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY },
    })
      .then((response) => response.json())
      .then((settings: { external?: { google?: boolean } }) =>
        setEnabled(settings.external?.google === true),
      )
      .catch(() => setEnabled(false));
  }, []);
  return enabled;
}

/**
 * Continue with Google, and an "or" line under it. Shows nothing until Google is
 * switched on in Supabase. Supabase brings the user back to /login.
 */
export function GoogleButton({ onError }: { onError: (message: string) => void }) {
  const [busy, setBusy] = useState(false);
  const enabled = useGoogleEnabled();

  async function start() {
    setBusy(true);
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: `${window.location.origin}/login` },
    });
    if (error) {
      setBusy(false);
      onError('Could not open Google sign-in. Try again.');
    }
  }

  if (!enabled) return null;

  return (
    <>
      <Button
        type="button"
        variant="outline"
        className="h-11 w-full gap-2.5 text-[15px]"
        disabled={busy}
        onClick={() => void start()}
      >
        <GoogleMark />
        Continue with Google
      </Button>
      <div className="flex items-center gap-3 text-xs text-muted-foreground">
        <span className="h-px flex-1 bg-border" />
        or with email
        <span className="h-px flex-1 bg-border" />
      </div>
    </>
  );
}
