import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { Loader2 } from 'lucide-react';
import { fetchRole, supabase } from '@/auth/supabase';
import { Button } from '@/components/Button';
import { GoogleButton } from '@/components/GoogleButton';
import { Field, Notice, Segmented, textOf, TextInput } from '@/components/kit';
import { HOME } from '@/components/PublicLayout';
import { formatNumber, useLang, type Lang } from '@/i18n/lang';

const MODES_EN = [
  ['signin', 'Sign in'],
  ['signup', 'New account'],
] as const;

const MODES_NE = [
  ['signin', 'साइन इन'],
  ['signup', 'नयाँ खाता'],
] as const;

type Mode = (typeof MODES_EN)[number][0];

const PASSWORD_MIN_LENGTH = 6;

function inPlainWords(message: string, lang: Lang): string {
  const ne = lang === 'ne';
  if (/invalid login credentials/i.test(message)) {
    return ne ? 'इमेल र पासवर्ड मिलेन।' : 'That email and password do not match.';
  }
  if (/already registered|already exists/i.test(message)) {
    return ne
      ? 'यो इमेलबाट पहिले नै खाता छ। साइन इन छान्नुहोस्।'
      : 'That email already has an account. Choose Sign in.';
  }
  if (/email not confirmed/i.test(message)) {
    return ne
      ? 'पहिले हामीले तपाईंको इमेलमा पठाएको लिङ्क खोल्नुहोस्।'
      : 'Open the link we sent to your email first.';
  }
  return message;
}

/** A page of this site to go on to after signing in, from ?next=; never another site. */
function nextPage(params: URLSearchParams): string | null {
  const next = params.get('next');
  return next !== null && next.startsWith('/') && !next.startsWith('//') ? next : null;
}

export function Login() {
  const [params] = useSearchParams();
  const next = nextPage(params);
  const navigate = useNavigate();
  const lang = useLang();
  const ne = lang === 'ne';
  const [mode, setMode] = useState<Mode>(params.get('mode') === 'signup' ? 'signup' : 'signin');
  const [isShown, setIsShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [sentTo, setSentTo] = useState('');

  async function goHome() {
    const role = await fetchRole();
    if (role === null) {
      setProblem(
        ne
          ? 'सर्भरले यो लगइन स्वीकार गरेन। फेरि साइन इन गर्नुहोस्।'
          : 'The server did not accept this login. Sign in again.',
      );
    } else navigate(next ?? HOME[role].path, { replace: true });
  }

  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => {
      if (data.session === null) return;
      fetchRole().then(
        (role) => role !== null && navigate(next ?? HOME[role].path, { replace: true }),
        () =>
          setProblem(
            ne
              ? 'सर्भरसँग सम्पर्क हुन सकेन। एकछिनपछि फेरि प्रयास गर्नुहोस्।'
              : 'Could not reach the server. Try again in a minute.',
          ),
      );
    });
  }, [navigate, ne, next]);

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
      if (error) setProblem(inPlainWords(error.message, lang));
      else if (data.session === null) setSentTo(login.email);
      else await goHome();
    } catch {
      setProblem(
        ne
          ? 'सर्भरसँग सम्पर्क हुन सकेन। एकछिनपछि फेरि प्रयास गर्नुहोस्।'
          : 'Could not reach the server. Try again in a minute.',
      );
    } finally {
      setBusy(false);
    }
  }

  const isNew = mode === 'signup';
  const minLenText = formatNumber(PASSWORD_MIN_LENGTH, lang);

  return (
    <div className="mx-auto max-w-sm space-y-5 py-6 sm:py-14">
      <title>
        {isNew
          ? ne
            ? 'नयाँ खाता · EkTap'
            : 'New account · EkTap'
          : ne
            ? 'साइन इन · EkTap'
            : 'Sign in · EkTap'}
      </title>
      <h1 className="sign lettering-title w-fit px-6 py-3.5 ne:py-2">
        {isNew ? (ne ? 'आफ्नो कार्ड लिनुहोस्' : 'Get your card') : ne ? 'फेरि स्वागत छ' : 'Welcome back'}
      </h1>
      <Segmented
        label={ne ? 'साइन इन गर्नुहोस् वा नयाँ खाता बनाउनुहोस्' : 'Sign in or make an account'}
        options={ne ? MODES_NE : MODES_EN}
        value={mode}
        onChange={(value) => {
          setMode(value);
          setProblem('');
        }}
      />
      <GoogleButton onError={setProblem} />
      <form onSubmit={submit} className="space-y-4">
        <Field label={ne ? 'इमेल' : 'Email'}>
          <TextInput id="email" name="email" type="email" autoComplete="email" required className="md:h-11" />
        </Field>
        <Field
          label={ne ? 'पासवर्ड' : 'Password'}
          hint={
            isNew
              ? ne
                ? `कम्तीमा ${minLenText} अक्षर।`
                : `At least ${PASSWORD_MIN_LENGTH} characters.`
              : undefined
          }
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
          {ne ? 'पासवर्ड देखाउनुहोस्' : 'Show the password'}
        </label>
        {problem !== '' && <Notice tone="bad">{problem}</Notice>}
        <Button type="submit" size="lg" disabled={busy} className="w-full text-base md:h-11">
          {busy && <Loader2 className="animate-spin" />}
          {isNew ? (ne ? 'मेरो खाता बनाउनुहोस्' : 'Make my account') : ne ? 'साइन इन' : 'Sign in'}
        </Button>
      </form>
      {sentTo !== '' && (
        <Notice tone="good">
          {ne
            ? `हामीले ${sentTo} मा लिङ्क पठाएका छौं। त्यो खोलेर यहाँ साइन इन गर्नुहोस्।`
            : `We sent a link to ${sentTo}. Open it, and then sign in here.`}
        </Notice>
      )}
      {isNew && (
        <p className="text-sm text-muted-foreground">
          {ne
            ? 'हरेक खाता यात्रु खाताको रूपमा सुरु हुन्छ। बस मालिकहरू: पहिले खाता बनाउनुहोस्, अनि EkTap लाई आफ्नो कम्पनी सेटअप गर्न अनुरोध गर्नुहोस्।'
            : 'Every account starts as a passenger’s. Bus owners: make one, and ask EkTap to set up your company.'}
        </p>
      )}
    </div>
  );
}
