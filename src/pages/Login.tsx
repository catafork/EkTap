import { useState } from 'react';
import type { FormEvent } from 'react';
import { useNavigate } from 'react-router';
import type { Role } from '../../shared/roles';
import { fetchRole, supabase } from '../auth/supabase';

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
    <>
      <h1>Log in</h1>
      <form onSubmit={submit}>
        <p>
          <label>
            Email <input name="email" type="email" autoComplete="email" required />
          </label>
        </p>
        <p>
          <label>
            Password{' '}
            <input name="password" type="password" autoComplete="current-password" required />
          </label>
        </p>
        <button type="submit" value="sign-in" disabled={busy}>
          Sign in
        </button>{' '}
        <button type="submit" value="create" disabled={busy}>
          Create account
        </button>
      </form>
      <p role="status">{message}</p>
    </>
  );
}
