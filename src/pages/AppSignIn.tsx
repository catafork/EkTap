import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { SignIn, SignUp, useAuth } from '@clerk/react';
import { Loader2 } from 'lucide-react';
import { post } from '@/api';
import { Button } from '@/components/ui/button';
import { Logo } from '@/Logo';

/** The app's package; its manifest takes np.ektap.customer://signed-in. */
const APP_PACKAGE = 'np.ektap.customer';
const STATE = /^[A-Za-z0-9_-]{16,64}$/;
/** A ticket lasts 120 seconds on the server; fetch a fresh one before that. */
const TICKET_REFRESH_MS = 100_000;

/**
 * An Android intent link: Chrome opens exactly the EkTap app with
 * np.ektap.customer://signed-in?ticket=…&state=…
 */
function appLink(ticket: string, state: string): string {
  const query = `ticket=${encodeURIComponent(ticket)}&state=${encodeURIComponent(state)}`;
  return `intent://signed-in?${query}#Intent;scheme=${APP_PACKAGE};package=${APP_PACKAGE};end`;
}

/**
 * Sign in for the EkTap app. The app opens this page in the browser; once signed
 * in, Open EkTap hands the app a one-time ticket for the same login. The ticket is
 * fetched ahead, so the tap itself opens the app: Chrome opens an app only on a tap.
 */
export function AppSignIn() {
  const { isLoaded, isSignedIn } = useAuth();
  const [params] = useSearchParams();
  const [link, setLink] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const state = params.get('state') ?? '';
  const here = `/app-sign-in?state=${encodeURIComponent(state)}`;
  const validState = STATE.test(state);

  useEffect(() => {
    if (!isSignedIn || !validState) return;
    let current = true;
    const fetchTicket = () =>
      post<{ ticket: string }>('/app-ticket', {}).then(
        ({ ticket }) => {
          if (!current) return;
          setLink(appLink(ticket, state));
          setFailed(false);
        },
        () => current && setFailed(true),
      );
    void fetchTicket();
    const timer = setInterval(() => void fetchTicket(), TICKET_REFRESH_MS);
    return () => {
      current = false;
      clearInterval(timer);
    };
  }, [isSignedIn, validState, state]);

  if (!validState) {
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
          {link === null ? (
            <Button size="lg" className="w-full" disabled>
              <Loader2 className="animate-spin" />
              Open EkTap
            </Button>
          ) : (
            <Button asChild size="lg" className="w-full">
              <a href={link}>Open EkTap</a>
            </Button>
          )}
          {failed && (
            <p role="alert" className="text-destructive">
              Couldn't get your sign-in for the app. Check your internet and reload this page.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
