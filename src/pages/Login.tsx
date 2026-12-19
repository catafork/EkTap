import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { Loader2 } from 'lucide-react';
import { fetchRole, supabase } from '@/auth/supabase';
import { Button } from '@/components/Button';
import { GoogleButton } from '@/components/GoogleButton';
import { Field, Notice, Segmented, textOf, TextInput } from '@/components/kit';
import { HOME } from '@/components/PublicLayout';

const MODES = [
  ['signin', 'Sign in'],
  ['signup', 'New account'],
] as const;
type Mode = (typeof MODES)[number][0];

const PASSWORD_MIN_LENGTH = 6;

/** Supabase's messages, in plain words that say what to do. */
function inPlainWords(message: string): string {
  if (/invalid login credentials/i.test(message)) return 'That email and password do not match.';
  if (/already registered|already exists/i.test(message)) {
    return 'That email already has an account. Choose Sign in.';
  }
  if (/email not confirmed/i.test(message)) return 'Open the link we sent to your email first.';
  return message;
}

export function Login() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [mode, setMode] = useState<Mode>(params.get('mode') === 'signup' ? 'signup' : 'signin');
  const [isShown, setIsShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [sentTo, setSentTo] = useState('');

  async function goHome() {
    const role = await fetchRole();
    if (role === null) setProblem('The server did not accept this login. Sign in again.');
    else navigate(HOME[role].path, { replace: true });
  }

  // Back from Google, or already signed in: there is nothing to fill in.
  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => {
      if (data.session === null) return;
      fetchRole().then(
        (role) => role !== null && navigate(HOME[role].path, { replace: true }),
        () => setProblem('Could not reach the server. Try again in a minute.'),
      );
    });
  }, [navigate]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const login = { email: textOf(form, 'email'), password: String(form.get('password')) };
    setBusy(true);
    setProblem('');
    setSentTo('');
    try {
      const { data, error } =
        mode === 'signup'
          ? await supabase.auth.signUp(login)
          : await supabase.auth.signInWithPassword(login);
      if (error) setProblem(inPlainWords(error.message));
      else if (data.session === null) setSentTo(login.email);
      else await goHome();
    } catch {
      setProblem('Could not reach the server. Try again in a minute.');
    } finally {
      setBusy(false);
    }
  }

  const isNew = mode === 'signup';
  return (
    <div className="mx-auto max-w-sm space-y-6 py-10 sm:py-16">
      <title>{isNew ? 'New account · EkTap' : 'Sign in · EkTap'}</title>
      <h1 className="text-3xl font-bold tracking-tight">{isNew ? 'Get your card' : 'Welcome back'}</h1>
      <Segmented
        label="Sign in or make an account"
        options={MODES}
        value={mode}
        onChange={(value) => {
          setMode(value);
          setProblem('');
        }}
      />
      <GoogleButton onError={setProblem} />
      <form onSubmit={submit} className="space-y-4">
        <Field label="Email">
          <TextInput id="email" name="email" type="email" autoComplete="email" required className="md:h-11" />
        </Field>
        <Field
          label="Password"
          hint={isNew ? `At least ${PASSWORD_MIN_LENGTH} characters.` : undefined}
        >
          <TextInput
            id="password"
            name="password"
            type={isShown ? 'text' : 'password'}
            autoComplete={isNew ? 'new-password' : 'current-password'}
            minLength={isNew ? PASSWORD_MIN_LENGTH : undefined}
            required
            className="md:h-11"
          />
        </Field>
        <label className="flex h-11 items-center gap-2.5 text-sm">
          <input
            type="checkbox"
            checked={isShown}
            onChange={(event) => setIsShown(event.target.checked)}
            className="size-5 accent-primary"
          />
          Show the password
        </label>
        <Button type="submit" size="lg" disabled={busy} className="w-full md:h-11">
          {busy && <Loader2 className="animate-spin" />}
          {isNew ? 'Make my account' : 'Sign in'}
        </Button>
      </form>
      {problem !== '' && <Notice tone="bad">{problem}</Notice>}
      {sentTo !== '' && (
        <Notice>We sent a link to {sentTo}. Open it, and then sign in here.</Notice>
      )}
      {isNew && (
        <p className="text-sm text-muted-foreground">
          Every account starts as a passenger’s. Bus owners: make one, and ask EkTap to set up your
          company.
        </p>
      )}
    </div>
  );
}
