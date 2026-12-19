import { useState } from 'react';
import type { FormEvent } from 'react';
import { useNavigate } from 'react-router';
import type { Role } from '../../shared/roles';
import { fetchRole, supabase } from '../auth/supabase';
import { Logo } from '../Logo';
import { field, filledButton, outlinedButton } from '../ui';

const HOME: Record<Role, string> = {
  PASSENGER: '/wallet',
  OWNER: '/owner',
  ADMIN: '/admin',
};

export function Login() {
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const credentials = {
      email: String(form.get('email')),
      password: String(form.get('password')),
    };
    const { submitter } = event.nativeEvent as SubmitEvent;
    const creating = submitter?.getAttribute('value') === 'create';

    setBusy(true);
    setMessage('');
    try {
      const { data, error } = creating
        ? await supabase.auth.signUp(credentials)
        : await supabase.auth.signInWithPassword(credentials);
      if (error) {
        setMessage(error.message);
      } else if (data.session === null) {
        setMessage('Check your email to confirm your account, then sign in.');
      } else {
        const role = await fetchRole();
        if (role === null) setMessage('The server did not accept this login.');
        else navigate(HOME[role]);
      }
    } catch {
      setMessage('Could not reach the server. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-md">
      <div className="space-y-6 rounded-3xl bg-surface p-8 shadow-sm ring-1 ring-outline-variant/60 sm:p-10">
        <div className="space-y-3">
          <Logo className="size-12" />
          <h1 className="text-3xl font-normal tracking-tight">Log in</h1>
          <p className="text-on-surface-variant">
            Use your EkTap account to see your wallet or your buses.
          </p>
        </div>
        <form onSubmit={submit} className="space-y-4">
          <label className="block space-y-1.5">
            <span className="text-sm font-medium text-on-surface-variant">Email</span>
            <input name="email" type="email" autoComplete="email" required className={field} />
          </label>
          <label className="block space-y-1.5">
            <span className="text-sm font-medium text-on-surface-variant">Password</span>
            <input
              name="password"
              type="password"
              autoComplete="current-password"
              required
              className={field}
            />
          </label>
          <div className="flex flex-row-reverse flex-wrap justify-start gap-3 pt-2">
            {/* Sign in comes first so Enter signs in; row-reverse still shows it on the right. */}
            <button type="submit" value="sign-in" disabled={busy} className={filledButton}>
              Sign in
            </button>
            <button type="submit" value="create" disabled={busy} className={outlinedButton}>
              Create account
            </button>
          </div>
        </form>
        <p
          role="status"
          className={
            message === ''
              ? 'hidden'
              : 'rounded-xl bg-surface-container-high px-4 py-3 text-sm text-on-surface'
          }
        >
          {message}
        </p>
      </div>
    </div>
  );
}
