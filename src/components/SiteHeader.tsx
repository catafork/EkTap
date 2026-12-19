import { Link, NavLink } from 'react-router';
import { UserButton } from '@clerk/react';
import type { Role } from '../../shared/roles';
import { useRole } from '@/auth/useRole';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { Logo } from '@/Logo';

/** Menu links; a page for one role shows only to that role. */
const LINKS: { path: string; label: string; role?: Role }[] = [
  { path: '/', label: 'Home' },
  { path: '/reader', label: 'Conductor app' },
  { path: '/wallet', label: 'Wallet', role: 'PASSENGER' },
  { path: '/owner', label: 'My buses', role: 'OWNER' },
  { path: '/admin', label: 'Admin', role: 'ADMIN' },
];

const ROLE_NAME: Record<Role, string> = {
  PASSENGER: 'Passenger',
  OWNER: 'Bus owner',
  ADMIN: 'Admin',
};

export function SiteHeader() {
  const role = useRole();

  return (
    <header className="sticky top-0 z-40 border-b bg-background/80 backdrop-blur-lg">
      <div className="mx-auto flex h-16 max-w-6xl items-center gap-6 px-4">
        <Link to="/" className="flex items-center gap-2.5 text-lg font-semibold tracking-tight">
          <Logo className="size-8" />
          EkTap
        </Link>
        <nav aria-label="Main" className="-mx-1 flex-1 overflow-x-auto [scrollbar-width:none]">
          <ul className="flex gap-1">
            {LINKS.filter((link) => link.role === undefined || link.role === role).map((link) => (
              <li key={link.path}>
                <NavLink
                  to={link.path}
                  end={link.path === '/'}
                  className={({ isActive }) =>
                    cn(
                      'block whitespace-nowrap rounded-md px-3 py-2 text-sm font-medium transition-colors',
                      isActive
                        ? 'bg-accent text-accent-foreground'
                        : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                    )
                  }
                >
                  {link.label}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
        {role === null && (
          <div className="flex shrink-0 items-center gap-2">
            <Button asChild variant="ghost" className="hidden sm:inline-flex">
              <Link to="/login">Log in</Link>
            </Button>
            <Button asChild>
              <Link to="/signup">Get started</Link>
            </Button>
          </div>
        )}
        {role && (
          <div className="flex shrink-0 items-center gap-3">
            <span className="hidden text-sm text-muted-foreground sm:inline">
              {ROLE_NAME[role]}
            </span>
            <UserButton />
          </div>
        )}
      </div>
    </header>
  );
}
