import { Link, NavLink, Outlet } from 'react-router';
import type { Role } from '../../shared/roles';
import { useAccount } from '@/auth/useRole';
import { AccountMenu } from '@/components/AreaLayout';
import { Button } from '@/components/Button';
import { ThemeToggle } from '@/components/ThemeToggle';
import { Logo } from '@/Logo';

/** Each role's own pages. */
export const HOME: Record<Role, { path: string; label: string }> = {
  PASSENGER: { path: '/wallet', label: 'My cards' },
  OWNER: { path: '/owner', label: 'My buses' },
  ADMIN: { path: '/admin', label: 'Admin' },
};

/** The pages anyone can open. */
export function PublicLayout() {
  const account = useAccount();
  return (
    <>
      <header className="bar-glass sticky top-0 z-40">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-1.5 px-4 sm:gap-2 sm:px-8">
          <Link to="/" className="mr-auto flex items-center gap-2.5 font-display text-xl font-bold">
            <Logo className="size-8" />
            EkTap
          </Link>
          <NavLink
            to="/reader"
            className="flex h-11 items-center rounded-full px-4 text-sm font-medium hover:bg-secondary max-sm:hidden"
          >
            For drivers
          </NavLink>
          <ThemeToggle />
          {account === null && (
            <>
              <Button asChild variant="ghost">
                <Link to="/login">Sign in</Link>
              </Button>
              <Button asChild>
                <Link to="/login?mode=signup">Get a card</Link>
              </Button>
            </>
          )}
          {account && (
            <>
              <Button asChild variant="outline">
                <Link to={HOME[account.role].path}>{HOME[account.role].label}</Link>
              </Button>
              <AccountMenu />
            </>
          )}
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 pb-16 sm:px-8">
        <Outlet />
      </main>
      <footer className="mx-auto flex max-w-6xl flex-wrap gap-x-6 gap-y-2 border-t px-4 py-8 text-sm text-muted-foreground sm:px-8">
        <span className="mr-auto">EkTap. एक means one.</span>
        <Link to="/reader" className="hover:text-foreground">
          For drivers
        </Link>
        <Link to="/login" className="hover:text-foreground">
          Sign in
        </Link>
      </footer>
    </>
  );
}
