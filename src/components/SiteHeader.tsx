import { Link, NavLink, useNavigate } from 'react-router';
import { LogOut } from 'lucide-react';
import type { Role } from '../../shared/roles';
import { supabase } from '@/auth/supabase';
import { useAccount } from '@/auth/useRole';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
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
  const account = useAccount();
  const navigate = useNavigate();
  const role = account?.role;

  async function signOut() {
    await supabase.auth.signOut();
    navigate('/login');
  }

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
        {account === null && (
          <div className="flex shrink-0 items-center gap-2">
            <Button asChild variant="ghost" className="hidden sm:inline-flex">
              <Link to="/login">Log in</Link>
            </Button>
            <Button asChild>
              <Link to="/login?mode=signup">Get started</Link>
            </Button>
          </div>
        )}
        {account && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" aria-label="Account" className="shrink-0 rounded-full">
                <Avatar className="size-9">
                  <AvatarFallback className="bg-accent font-medium text-accent-foreground">
                    {account.email.charAt(0).toUpperCase() || 'E'}
                  </AvatarFallback>
                </Avatar>
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-60">
              <DropdownMenuLabel className="font-normal">
                <span className="block truncate text-sm font-medium">{account.email}</span>
                <span className="text-xs text-muted-foreground">{ROLE_NAME[account.role]}</span>
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => void signOut()}>
                <LogOut />
                Sign out
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
    </header>
  );
}
