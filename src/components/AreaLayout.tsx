import { useEffect, useState } from 'react';
import type { ComponentType } from 'react';
import { Dialog, DropdownMenu } from 'radix-ui';
import { LogOut, Menu } from 'lucide-react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import type { Role } from '../../shared/roles';
import { supabase } from '@/auth/supabase';
import { useAccount } from '@/auth/useRole';
import { DialogWindow } from '@/components/kit';
import { ThemeToggle } from '@/components/ThemeToggle';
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

const ROLE_NAME: Record<Role, string> = {
  PASSENGER: 'Passenger',
  OWNER: 'Bus owner',
  ADMIN: 'Admin',
};

/** An area's first page is the start of every other path in it, so it must match whole. */
const isFirst = (path: string) => path.split('/').length === 2;

function Count({ number, className }: { number: number; className?: string }) {
  if (number === 0) return null;
  return (
    <span
      className={cn(
        'rounded-full bg-warning px-1.5 text-xs font-semibold text-warning-foreground tabular-nums',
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
  if (!account) return null;
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger
        aria-label="Account"
        className="flex size-11 items-center justify-center rounded-full"
      >
        <span className="flex size-9 items-center justify-center rounded-full bg-accent text-sm font-semibold text-accent-foreground">
          {account.email.charAt(0).toUpperCase() || 'E'}
        </span>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={6}
          className="z-50 w-64 animate-fade rounded-2xl bg-popover p-1.5 shadow-xl ring-1 ring-border"
        >
          <div className="px-3 py-2">
            <p className="truncate text-sm font-medium">{account.email}</p>
            <p className="text-xs text-muted-foreground">{ROLE_NAME[account.role]}</p>
          </div>
          <DropdownMenu.Item
            onSelect={() => void supabase.auth.signOut().then(() => navigate('/login'))}
            className="flex h-11 cursor-pointer items-center gap-2 rounded-xl px-3 text-sm outline-none data-highlighted:bg-muted"
          >
            <LogOut className="size-4" />
            Sign out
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
                'flex h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium transition-colors lg:h-9',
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
  'relative flex h-13 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-full text-[0.6875rem] leading-none font-medium text-muted-foreground';
const CHOSEN = 'bg-accent text-accent-foreground';

/** One role's pages: a sidebar on a wide screen, a bar at the bottom of a phone. */
export function AreaLayout({ name, links }: { name: string; links: AreaLink[] }) {
  const { pathname } = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);

  const tabs = links.filter((link) => link.tab !== undefined);
  const others = links.filter((link) => link.tab === undefined);
  const isOnOther = others.some((link) => pathname.startsWith(link.path));
  const waiting = others.reduce((sum, link) => sum + (link.count ?? 0), 0);

  return (
    <div className="lg:grid lg:grid-cols-[15.5rem_minmax(0,1fr)]">
      <aside className="sticky top-0 hidden h-dvh flex-col overflow-y-auto border-r px-3 pb-6 lg:flex">
        <div className="flex h-18 shrink-0 items-center justify-between gap-2 pl-2">
          <Link to="/" className="flex items-center gap-2.5 font-display text-xl font-bold">
            <Logo className="size-8" />
            EkTap
          </Link>
          <div className="flex items-center gap-1">
            <ThemeToggle />
            <AccountMenu />
          </div>
        </div>
        <nav aria-label={name}>
          <SideLinks links={links} />
        </nav>
      </aside>

      <div className="min-w-0">
        <header className="flex h-14 items-center justify-between px-4 lg:hidden">
          <Link to="/" className="flex items-center gap-2 font-display text-lg font-bold">
            <Logo className="size-7" />
            EkTap
          </Link>
          <div className="flex items-center gap-1">
            <ThemeToggle />
            <AccountMenu />
          </div>
        </header>
        <main className="mx-auto max-w-5xl space-y-8 px-4 pt-2 pb-32 sm:px-8 lg:py-10">
          <Outlet />
        </main>
      </div>

      <nav
        aria-label={name}
        className="bar-glass fixed inset-x-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-40 mx-auto flex max-w-md rounded-full p-1 shadow-lg ring-1 ring-border lg:hidden"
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
              Menu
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
