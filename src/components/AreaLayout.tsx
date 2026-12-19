import { useEffect } from 'react';
import type { ComponentType } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router';
import { cn } from '@/lib/utils';

export type AreaLink = {
  path: string;
  label: string;
  icon: ComponentType<{ className?: string }>;
  /** A line above this link, for the first one of a group. */
  group?: string;
  /** Things waiting for someone. */
  count?: number;
};

/** One role's pages: a menu at the side, or along the top on a phone. */
export function AreaLayout({ name, links }: { name: string; links: AreaLink[] }) {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return (
    <div className="lg:grid lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-10">
      <nav
        aria-label={name}
        className="sticky top-16 z-30 -mx-4 mb-6 overflow-x-auto border-b bg-background/90 px-4 py-2 backdrop-blur-lg [scrollbar-width:none] lg:top-24 lg:mx-0 lg:mb-0 lg:self-start lg:overflow-visible lg:border-0 lg:bg-transparent lg:p-0"
      >
        <ul className="flex gap-1 lg:flex-col">
          {links.map(({ path, label, icon: Icon, group, count = 0 }) => (
            <li key={path}>
              {group && (
                <span className="hidden px-3 pt-4 pb-1 text-xs font-medium text-muted-foreground lg:block">
                  {group}
                </span>
              )}
              <NavLink
                to={path}
                // The area's first page is the start of every other path in it.
                end={path.split('/').length === 2}
                className={({ isActive }) =>
                  cn(
                    'flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium whitespace-nowrap transition-colors',
                    isActive
                      ? 'bg-accent text-accent-foreground'
                      : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                  )
                }
              >
                <Icon className="size-4 shrink-0" />
                {label}
                {count > 0 && (
                  <span className="ml-auto rounded-full bg-primary px-1.5 text-xs text-primary-foreground tabular-nums">
                    {count}
                  </span>
                )}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
      <div className="min-w-0 space-y-6">
        <Outlet />
      </div>
    </div>
  );
}
