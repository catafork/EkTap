import { useEffect, useState } from 'react';
import { supabase } from '@/auth/supabase';
import { Button } from '@/components/Button';
import { useLang } from '@/i18n/lang';

async function isGoogleOn(): Promise<boolean> {
  const response = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/auth/v1/settings`, {
    headers: { apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY },
  });
  const settings = (await response.json()) as { external?: { google?: boolean } };
  return settings.external?.google === true;
}

export function GoogleButton({ onError }: { onError: (message: string) => void }) {
  const lang = useLang();
  const ne = lang === 'ne';
  const [isOn, setIsOn] = useState(false);
  useEffect(() => {
    isGoogleOn().then(setIsOn, () => setIsOn(false));
  }, []);
  if (!isOn) return null;

  async function start() {
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      // Keeps ?next=, so Google sign-in also goes on to the page that asked for it.
      options: { redirectTo: `${window.location.origin}/login${window.location.search}` },
    });
    if (error) {
      onError(
        ne
          ? 'गुगल साइन इन खोल्न सकिएन। फेरि प्रयास गर्नुहोस्।'
          : 'Could not open Google sign-in. Try again.',
      );
    }
  }

  return (
    <>
      <Button variant="secondary" size="lg" className="w-full" onClick={() => void start()}>
        {ne ? 'गुगलबाट जारी राख्नुहोस्' : 'Continue with Google'}
      </Button>
      <p className="text-center text-sm text-muted-foreground">
        {ne ? 'वा इमेलबाट' : 'or with your email'}
      </p>
    </>
  );
}
