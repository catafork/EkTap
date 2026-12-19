import { useEffect, useState } from 'react';
import type { ComponentType } from 'react';
import { Dialog, DropdownMenu } from 'radix-ui';
import { LogOut, Menu } from 'lucide-react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import type { Role } from '../../shared/roles';
import { supabase } from '@/auth/supabase';
import { useAccount } from '@/auth/useRole';
import { DialogWindow } from '@/components/kit';
import { LanguageToggle } from '@/components/LanguageToggle';
import { ThemeToggle } from '@/components/ThemeToggle';
import { useLocale } from '@/i18n/lang';
import type { Lang } from '@/i18n/lang';
import { cn } from '@/lib/utils';
import { Logo } from '@/Logo';

export type AreaLink = {
  path: string;
  label: string;
  icon: ComponentType<{ className?: string }>;
  /** A title above this link, for the first one of a group. */
  group?: string;
  /** Things waiting for someone. */
  count?: number;
  /** One word for the bar at the bottom of a phone. Links without one are under Menu. */
  tab?: string;
};

const ROLE_NAME: Record<Role, Record<Lang, string>> = {
  PASSENGER: { en: 'Passenger', ne: 'यात्रु' },
  OWNER: { en: 'Bus owner', ne: 'बस मालिक' },
  ADMIN: { en: 'Admin', ne: 'एडमिन' },
};

/** An area's first page is the start of every other path in it, so it must match whole. */
const isFirst = (path: string) => path.split('/').length === 2;

function Count({ number, className }: { number: number; className?: string }) {
  if (number === 0) return null;
  return (
    <span
      className={cn(
        'rounded-md bg-warning px-1.5 text-xs font-semibold text-warning-foreground tabular-nums',
        className,
      )}
    >
      {number}
    </span>
  );
}

export function AccountMenu() {
  const account = useAccount();
  const navigate = useNavigate();
  const { lang, t } = useLocale();
  if (!account) return null;
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger
        aria-label={t('Account', 'खाता')}
        className="flex size-11 items-center justify-center rounded-xl"
      >
        <span className="flex size-9 items-center justify-center rounded-xl bg-accent text-sm font-bold text-accent-foreground">
          {account.email.charAt(0).toUpperCase() || 'E'}
        </span>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          lang={lang}
          align="end"
          sideOffset={6}
          className="z-50 w-64 animate-fade rounded-2xl bg-popover p-1.5 shadow-xl ring-1 ring-border"
        >
          <div className="px-3 py-2">
            <p className="truncate text-sm font-medium">{account.email}</p>
            <p className="text-xs text-muted-foreground">{ROLE_NAME[account.role][lang]}</p>
          </div>
          <DropdownMenu.Item
            onSelect={() => void supabase.auth.signOut().then(() => navigate('/login'))}
            className="flex h-11 cursor-pointer items-center gap-2 rounded-xl px-3 text-sm outline-none data-highlighted:bg-muted"
          >
            <LogOut className="size-4" />
            {t('Sign out', 'साइन आउट')}
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

function SideLinks({ links, onGo }: { links: AreaLink[]; onGo?: () => void }) {
  return (
    <ul className="space-y-0.5">
      {links.map(({ path, label, icon: Icon, group, count = 0 }) => (
        <li key={path}>
          {group && (
            <p className="px-3 pt-5 pb-1.5 text-xs font-medium text-muted-foreground">{group}</p>
          )}
          <NavLink
            to={path}
            end={isFirst(path)}
            onClick={onGo}
            className={({ isActive }) =>
              cn(
                'flex h-11 items-center gap-3 rounded-xl px-3 text-sm font-semibold transition-colors lg:h-9',
                isActive ? 'bg-accent text-accent-foreground' : 'hover:bg-secondary',
              )
            }
          >
            <Icon className="size-4.5 shrink-0 text-accent-foreground dark:text-primary" />
            {label}
            <Count number={count} className="ml-auto" />
          </NavLink>
        </li>
      ))}
    </ul>
  );
}

const TAB =
  'relative flex h-13 min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-xl text-xs leading-none font-semibold text-muted-foreground';
const CHOSEN = 'bg-accent text-accent-foreground';

/** One role's pages: a sidebar on a wide screen, a bar along the bottom of a phone. */
export function AreaLayout({ name, links }: { name: string; links: AreaLink[] }) {
  const { pathname } = useLocation();
  const { lang, t } = useLocale();
  const [menuOpen, setMenuOpen] = useState(false);
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);

  const tabs = links.filter((link) => link.tab !== undefined);
  const others = links.filter((link) => link.tab === undefined);
  const isOnOther = others.some((link) => pathname.startsWith(link.path));
  const waiting = others.reduce((sum, link) => sum + (link.count ?? 0), 0);

  return (
    <div lang={lang} className="lg:grid lg:grid-cols-[16.5rem_minmax(0,1fr)]">
      <aside className="sticky top-0 hidden h-dvh flex-col overflow-y-auto border-r px-3 pb-6 lg:flex">
        <div className="flex h-18 shrink-0 items-center justify-between gap-2 pl-2">
          <Link to="/" className="flex min-h-11 items-center gap-2.5 font-display text-xl font-bold">
            <Logo className="size-8" />
            EkTap
          </Link>
          <AccountMenu />
        </div>
        <nav aria-label={name}>
          <SideLinks links={links} />
        </nav>
        <div className="mt-auto flex items-center gap-2 px-3 pt-6">
          <ThemeToggle />
          <LanguageToggle />
        </div>
      </aside>

      <div className="min-w-0">
        <header className="flex h-14 items-center justify-between px-4 sm:px-8 lg:hidden">
          <Link to="/" className="flex min-h-11 items-center gap-2 font-display text-lg font-bold">
            <Logo className="size-7" />
            EkTap
          </Link>
          <div className="flex items-center gap-1.5">
            <LanguageToggle />
            <ThemeToggle />
            <AccountMenu />
          </div>
        </header>
        <main className="mx-auto max-w-6xl space-y-6 px-4 pt-1 pb-28 sm:space-y-8 sm:px-8 lg:py-8">
          <Outlet />
        </main>
      </div>

      <nav
        aria-label={name}
        className="tab-bar bar-glass fixed inset-x-0 bottom-0 z-40 flex border-t px-2 pt-1 pb-[calc(0.25rem+env(safe-area-inset-bottom))] sm:px-6 lg:hidden"
      >
        {tabs.map(({ path, tab, label, icon: Icon, count = 0 }) => (
          <NavLink
            key={path}
            to={path}
            end={isFirst(path)}
            title={label}
            className={({ isActive }) => cn(TAB, isActive && CHOSEN)}
          >
            <Icon className="size-5" />
            {tab}
            <Count number={count} className="absolute top-0.5 left-1/2 ml-1" />
          </NavLink>
        ))}
        {others.length > 0 && (
          <Dialog.Root open={menuOpen} onOpenChange={setMenuOpen}>
            <Dialog.Trigger className={cn(TAB, isOnOther && CHOSEN)}>
              <Menu className="size-5" />
              {t('Menu', 'मेनु')}
              <Count number={waiting} className="absolute top-0.5 left-1/2 ml-1" />
            </Dialog.Trigger>
            <DialogWindow title={name}>
              <SideLinks links={links} onGo={() => setMenuOpen(false)} />
            </DialogWindow>
          </Dialog.Root>
        )}
      </nav>
    </div>
  );
}
