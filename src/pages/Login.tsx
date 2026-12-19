import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { Eye, EyeOff, Loader2 } from 'lucide-react';
import type { Role } from '../../shared/roles';
import { fetchRole, supabase } from '@/auth/supabase';
import { GoogleButton } from '@/components/GoogleButton';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Logo } from '@/Logo';

const HOME: Record<Role, string> = {
  PASSENGER: '/wallet',
  OWNER: '/owner',
  ADMIN: '/admin',
};

type Mode = 'signin' | 'signup';

/** Supabase's error messages, in plain words. */
function friendly(message: string): string {
  if (/invalid login credentials/i.test(message)) return 'Wrong email or password.';
  if (/already registered|already exists/i.test(message))
    return 'That email already has an account. Sign in instead.';
  if (/email not confirmed/i.test(message))
    return 'Confirm your email first: open the link we sent you.';
  if (/password/i.test(message) && /6|short|weak/i.test(message))
    return 'Use a password with at least 6 characters.';
  return message;
}

export function Login() {
  const [params] = useSearchParams();
  const [mode, setMode] = useState<Mode>(params.get('mode') === 'signup' ? 'signup' : 'signin');
  const [showPassword, setShowPassword] = useState(false);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();

  async function goHome() {
    const role = await fetchRole();
    if (role === null) setMessage('The server did not accept this login.');
    else navigate(HOME[role], { replace: true });
  }

  // Back from Google, or already signed in: go straight to this account's page.
  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => {
      if (data.session !== null)
        void goHome().catch(() => setMessage('Could not reach the server. Try again.'));
    });
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const credentials = {
      email: String(form.get('email')).trim(),
      password: String(form.get('password')),
    };
    setBusy(true);
    setMessage('');
    try {
      const { data, error } =
        mode === 'signup'
          ? await supabase.auth.signUp(credentials)
          : await supabase.auth.signInWithPassword(credentials);
      if (error) setMessage(friendly(error.message));
      else if (data.session === null)
        setMessage(`We sent a link to ${credentials.email}. Open it, then sign in here.`);
      else await goHome();
    } catch {
      setMessage('Could not reach the server. Try again.');
    } finally {
      setBusy(false);
    }
  }

  const creating = mode === 'signup';

  return (
    <div className="mx-auto flex max-w-sm flex-col items-center py-4 sm:py-10">
      <Link to="/" className="mb-8 flex items-center gap-2.5 text-xl font-semibold tracking-tight">
        <Logo className="size-9" />
        EkTap
      </Link>
      <Card className="w-full">
        <CardHeader className="text-center">
          <CardTitle className="text-2xl">
            {creating ? 'Create your account' : 'Welcome back'}
          </CardTitle>
          <CardDescription>
            {creating
              ? 'Top up your card and see every ride. It takes a few seconds.'
              : 'Sign in to your wallet, your buses or the admin console.'}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <Tabs
            value={mode}
            onValueChange={(value) => {
              setMode(value as Mode);
              setMessage('');
            }}
          >
            <TabsList className="grid w-full grid-cols-2">
              <TabsTrigger value="signin">Sign in</TabsTrigger>
              <TabsTrigger value="signup">Create account</TabsTrigger>
            </TabsList>
          </Tabs>

          <GoogleButton onError={setMessage} />

          <form onSubmit={submit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="email">Email</Label>
              <Input
                id="email"
                name="email"
                type="email"
                autoComplete="email"
                placeholder="you@example.com"
                required
                className="h-11"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="password">Password</Label>
              <div className="relative">
                <Input
                  id="password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={creating ? 'new-password' : 'current-password'}
                  minLength={creating ? 6 : undefined}
                  placeholder={creating ? 'At least 6 characters' : ''}
                  required
                  className="h-11 pr-11"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((shown) => !shown)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-muted-foreground hover:text-foreground"
                >
                  {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
            </div>
            <Button type="submit" disabled={busy} className="h-11 w-full text-[15px]">
              {busy && <Loader2 className="size-4 animate-spin" />}
              {creating ? 'Create account' : 'Sign in'}
            </Button>
          </form>

          {message !== '' && (
            <Alert role="status">
              <AlertDescription>{message}</AlertDescription>
            </Alert>
          )}
        </CardContent>
      </Card>
      <p className="mt-6 text-center text-sm text-muted-foreground">
        {creating ? 'Already have an account? ' : 'New to EkTap? '}
        <button
          type="button"
          onClick={() => {
            setMode(creating ? 'signin' : 'signup');
            setMessage('');
          }}
          className="font-medium text-primary underline-offset-4 hover:underline"
        >
          {creating ? 'Sign in' : 'Create an account'}
        </button>
      </p>
    </div>
  );
}
