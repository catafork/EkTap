import { useCallback, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router';
import type { Role } from '../../shared/roles';
import { Button } from '@/components/Button';
import { Loading, Notice } from '@/components/kit';
import { HOME } from '@/components/PublicLayout';
import { useLocale } from '@/i18n/lang';
import { Logo } from '@/Logo';
import { fetchRole, supabase } from './supabase';

type State = { status: 'LOADING' } | { status: 'FAILED' } | { status: 'LOADED'; role: Role | null };

/** A page for someone who cannot go on: what is wrong, and the ways out. */
function Stopped({ problem, children }: { problem: string; children: ReactNode }) {
  const { t } = useLocale();
  const title = t('Your account', 'तपाईंको खाता');
  const navigate = useNavigate();
  return (
    <main className="mx-auto max-w-md space-y-6 px-4 py-6">
      <Link to="/" className="inline-flex items-center gap-2.5 font-display text-xl font-bold">
        <Logo className="size-8" />
        EkTap
      </Link>
      <title>{`${title} · EkTap`}</title>
      <h1 className="sign lettering-title w-fit px-5 py-3.5 ne:py-2">{title}</h1>
      <Notice tone="bad">{problem}</Notice>
      <div className="flex flex-wrap gap-2">
        {children}
        <Button
          variant="secondary"
          size="lg"
          onClick={() => void supabase.auth.signOut().then(() => navigate('/login'))}
        >
          {t('Sign out', 'साइन आउट')}
        </Button>
      </div>
    </main>
  );
}

/** Shows its children to one role. The server checks the role again on every request. */
export function RequireRole({ role, children }: { role: Role; children: ReactNode }) {
  const { t } = useLocale();
  const location = useLocation();
  const [state, setState] = useState<State>({ status: 'LOADING' });

  const load = useCallback(() => {
    setState({ status: 'LOADING' });
    fetchRole().then(
      (loaded) => setState({ status: 'LOADED', role: loaded }),
      () => setState({ status: 'FAILED' }),
    );
  }, []);
  useEffect(load, [load]);

  if (state.status === 'LOADING') {
    return (
      <div className="mx-auto max-w-5xl px-4 py-16">
        <Loading />
      </div>
    );
  }
  if (state.status === 'FAILED') {
    return (
      <Stopped
        problem={t(
          'Could not load your account. Check your connection and try again.',
          'तपाईंको खाता लोड भएन। इन्टरनेट जाँचेर फेरि प्रयास गर्नुहोस्।',
        )}
      >
        <Button size="lg" onClick={load}>
          {t('Try again', 'फेरि प्रयास गर्नुहोस्')}
        </Button>
      </Stopped>
    );
  }
  if (state.role === null) {
    // Back to this very page after signing in, such as the EkTap app's /wallet/link?card=….
    return <Navigate to={`/login?next=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  }
  if (state.role === role) return children;
  const own = HOME[state.role];
  return (
    <Stopped
      problem={t('Your account cannot open this page.', 'तपाईंको खाताबाट यो पेज खोल्न मिल्दैन।')}
    >
      <Button asChild size="lg">
        <Link to={own.path}>{t(`Go to ${own.label.en}`, `${own.label.ne} मा जानुहोस्`)}</Link>
      </Button>
    </Stopped>
  );
}
