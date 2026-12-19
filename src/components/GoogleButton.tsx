import { useEffect, useState } from 'react';
import { supabase } from '@/auth/supabase';
import { Button } from '@/components/Button';

/** Whether Google sign-in is switched on in Supabase. */
async function isGoogleOn(): Promise<boolean> {
  const response = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/auth/v1/settings`, {
    headers: { apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY },
  });
  const settings = (await response.json()) as { external?: { google?: boolean } };
  return settings.external?.google === true;
}

/** Sign in with Google. Not there at all until it is switched on in Supabase. */
export function GoogleButton({ onError }: { onError: (message: string) => void }) {
  const [isOn, setIsOn] = useState(false);
  useEffect(() => {
    isGoogleOn().then(setIsOn, () => setIsOn(false));
  }, []);
  if (!isOn) return null;

  async function start() {
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: `${window.location.origin}/login` },
    });
    if (error) onError('Could not open Google sign-in. Try again.');
  }

  return (
    <>
      <Button variant="secondary" size="lg" className="w-full" onClick={() => void start()}>
        Continue with Google
      </Button>
      <p className="text-center text-sm text-muted-foreground">or with your email</p>
    </>
  );
}
