import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { SignIn, SignUp, useAuth } from '@clerk/react';
import { Loader2 } from 'lucide-react';
import { post } from '@/api';
import { Button } from '@/components/ui/button';
import { Logo } from '@/Logo';

/** Where the app's sign-in lands; the app opens this page with a random state. */
const APP_RETURN = 'np.ektap.customer://signed-in';
const STATE = /^[A-Za-z0-9_-]{16,64}$/;

/**
 * Sign in for the EkTap app. The app opens this page in the browser; once signed
 * in, Open EkTap hands the app a one-time ticket for the same login. It is a button
 * because the browser only opens an app after a tap.
 */
export function AppSignIn() {
  const { isLoaded, isSignedIn } = useAuth();
  const [params] = useSearchParams();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const state = params.get('state') ?? '';
  const here = `/app-sign-in?state=${encodeURIComponent(state)}`;

  async function openApp() {
    setBusy(true);
    setFailed(false);
    try {
      const { ticket } = await post<{ ticket: string }>('/app-ticket', {});
      window.location.href = `${APP_RETURN}?ticket=${encodeURIComponent(ticket)}&state=${encodeURIComponent(state)}`;
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  if (!STATE.test(state)) {
    return <p role="alert">Open this page from the EkTap app: tap Sign in there.</p>;
  }
  if (!isLoaded) return <p className="text-muted-foreground">Loading…</p>;

  return (
    <div className="flex flex-col items-center gap-6 py-4 text-center">
      <span className="flex items-center gap-2.5 text-xl font-semibold tracking-tight">
        <Logo className="size-9" />
        EkTap
      </span>
      {!isSignedIn && params.get('mode') === 'signup' && (
        <SignUp routing="hash" forceRedirectUrl={here} signInForceRedirectUrl={here} />
      )}
      {!isSignedIn && params.get('mode') !== 'signup' && (
        <SignIn routing="hash" forceRedirectUrl={here} signUpForceRedirectUrl={here} />
      )}
      {isSignedIn && (
        <div className="flex max-w-sm flex-col items-center gap-4">
          <h1 className="text-2xl font-semibold tracking-tight">You're signed in</h1>
          <p className="text-muted-foreground">Go back to the app to top up your card.</p>
          <Button size="lg" className="w-full" onClick={() => void openApp()} disabled={busy}>
            {busy && <Loader2 className="animate-spin" />}
            Open EkTap
          </Button>
          {failed && (
            <p role="alert" className="text-destructive">
              Couldn't open the app. Check your internet and try again.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
