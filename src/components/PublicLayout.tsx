import { Link, NavLink, Outlet } from 'react-router';
import type { Role } from '../../shared/roles';
import { useAccount } from '@/auth/useRole';
import { AccountMenu } from '@/components/AreaLayout';
import { Button } from '@/components/Button';
import { LanguageToggle } from '@/components/LanguageToggle';
import { ThemeToggle } from '@/components/ThemeToggle';
import { useLocale } from '@/i18n/lang';
import type { Lang } from '@/i18n/lang';
import { Logo } from '@/Logo';

/** Each role's own pages. */
export const HOME: Record<Role, { path: string; label: Record<Lang, string> }> = {
  PASSENGER: { path: '/wallet', label: { en: 'My cards', ne: 'मेरा कार्डहरू' } },
  OWNER: { path: '/owner', label: { en: 'My buses', ne: 'मेरा बसहरू' } },
  ADMIN: { path: '/admin', label: { en: 'Admin', ne: 'एडमिन' } },
};

const FOOTER_LINK = 'inline-flex min-h-11 items-center font-medium hover:text-foreground';

/** The pages anyone can open. */
export function PublicLayout() {
  const account = useAccount();
  const { lang, t } = useLocale();
  return (
    <>
      <header className="bar-glass sticky top-0 z-40">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-1.5 px-4 sm:gap-2 sm:px-8">
          <Link
            to="/"
            aria-label="EkTap"
            className="mr-auto flex min-h-11 items-center gap-2.5 font-display text-xl font-bold"
          >
            <Logo className="size-8" />
            <span className="max-[25rem]:hidden">EkTap</span>
          </Link>
          <NavLink
            to="/reader"
            className="flex h-11 items-center rounded-xl px-4 text-sm font-semibold hover:bg-secondary max-sm:hidden"
          >
            {t('For drivers', 'चालकका लागि')}
          </NavLink>
          <LanguageToggle />
          <ThemeToggle className="max-sm:hidden" />
          {account === null && (
            <>
              <Button asChild variant="ghost" className="max-sm:px-2.5">
                <Link to="/login">{t('Sign in', 'साइन इन')}</Link>
              </Button>
              <Button asChild>
                <Link to="/login?mode=signup">{t('Get a card', 'कार्ड लिनुहोस्')}</Link>
              </Button>
            </>
          )}
          {account && (
            <>
              <Button asChild variant="outline">
                <Link to={HOME[account.role].path}>{HOME[account.role].label[lang]}</Link>
              </Button>
              <AccountMenu />
            </>
          )}
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 pb-16 sm:px-8">
        <Outlet />
      </main>
      <footer className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 border-t px-4 py-6 text-sm text-muted-foreground sm:px-8">
        <span className="mr-auto py-2">
          {t('EkTap. एक means one.', 'EkTap। एक भनेको एउटा हो।')}
        </span>
        <Link to="/reader" className={FOOTER_LINK}>
          {t('For drivers', 'चालकका लागि')}
        </Link>
        <Link to="/login" className={FOOTER_LINK}>
          {t('Sign in', 'साइन इन')}
        </Link>
        <ThemeToggle className="sm:hidden" />
      </footer>
    </>
  );
}
