import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.js';
import { useTheme, ThemePreference } from '../context/ThemeContext.js';
import Button from './ui/Button.js';
import Icon from './ui/Icon.js';
import { Avatar, cx } from './ui/primitives.js';

interface NavItem {
  to: string;
  label: string;
  short: string;
  icon: string;
  title: string;
}

interface NavGroup {
  title: string;
  items: NavItem[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    title: 'Operations',
    items: [
      { to: '/dashboard', label: 'Dashboard', short: 'Home', icon: 'dashboard', title: 'Dashboard' },
      { to: '/orders', label: 'Orders & Courier', short: 'Orders', icon: 'package_2', title: 'Orders & Courier' },
      { to: '/pos', label: 'POS & Quick Order', short: 'POS', icon: 'point_of_sale', title: 'POS & Quick Order' },
    ],
  },
  {
    title: 'Inventory & Finance',
    items: [
      { to: '/purchases', label: 'Purchases & Stock', short: 'Stock', icon: 'inventory_2', title: 'Purchases & Stock' },
      { to: '/accounts', label: 'Accounts & P&L', short: 'P&L', icon: 'account_balance_wallet', title: 'Accounts & P&L' },
    ],
  },
  {
    title: 'Marketing & System',
    items: [
      { to: '/customers', label: 'Customers & SMS', short: 'Customers', icon: 'groups', title: 'Customers & SMS' },
      { to: '/settings', label: 'Settings', short: 'Settings', icon: 'settings', title: 'Settings' },
    ],
  },
];

const ALL_ITEMS = NAV_GROUPS.flatMap((g) => g.items.map((i) => ({ ...i, group: g.title })));
const MOBILE_TABS = ['/dashboard', '/orders', '/pos', '/accounts'];

const THEME_OPTIONS: { key: ThemePreference; label: string; icon: string }[] = [
  { key: 'light', label: 'Light', icon: 'light_mode' },
  { key: 'dark', label: 'Dark', icon: 'dark_mode' },
  { key: 'system', label: 'System', icon: 'system_mode' },
];

/** Small popover menu with outside-click + Escape handling. */
function useDismiss(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) close();
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, close]);
  return ref;
}

function BrandMark({ compact = false }: { compact?: boolean }) {
  return (
    <Link to="/dashboard" className="flex min-w-0 items-center gap-3 rounded-lg" aria-label="Shakherhat — go to dashboard">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white ring-1 ring-outline-variant dark:bg-white/95">
        <img src="/logo.png" alt="" className="h-7 w-7 object-contain" />
      </span>
      {!compact && (
        <span className="min-w-0 leading-tight">
          <span className="block truncate text-[15px] font-bold tracking-[-0.01em] text-on-surface">Shakherhat</span>
          <span className="block truncate text-xs text-on-surface-variant">
            <span lang="bn" className="font-bangla">শখেরহাট</span> · Control Panel
          </span>
        </span>
      )}
    </Link>
  );
}

function NavList({ isActive, onNavigate }: { isActive: (to: string) => boolean; onNavigate?: () => void }) {
  return (
    <nav aria-label="Main" className="space-y-6">
      {NAV_GROUPS.map((group) => (
        <div key={group.title}>
          <p className="mb-1.5 px-3 text-[11px] font-semibold uppercase tracking-[0.06em] text-on-surface-muted">{group.title}</p>
          <ul className="space-y-0.5">
            {group.items.map((item) => {
              const active = isActive(item.to);
              return (
                <li key={item.to}>
                  <Link
                    to={item.to}
                    onClick={onNavigate}
                    aria-current={active ? 'page' : undefined}
                    className={cx(
                      'group relative flex h-10 items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors duration-150',
                      active
                        ? 'bg-primary-soft text-on-primary-soft dark:text-on-surface'
                        : 'text-on-surface-variant hover:bg-surface-container hover:text-on-surface'
                    )}
                  >
                    <Icon
                      name={item.icon}
                      size={18}
                      className={active ? 'text-primary' : 'text-on-surface-muted group-hover:text-on-surface-variant'}
                    />
                    <span className="truncate">{item.label}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

export default function Layout({ children }: { children: React.ReactNode }) {
  const location = useLocation();
  const navigate = useNavigate();
  const path = location.pathname;
  const { logout, user } = useAuth();
  const { preference, setPreference, theme } = useTheme();
  const [profileOpen, setProfileOpen] = useState(false);
  const [themeOpen, setThemeOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const profileRef = useDismiss(profileOpen, () => setProfileOpen(false));
  const themeRef = useDismiss(themeOpen, () => setThemeOpen(false));

  const isActive = (to: string) => (to === '/dashboard' ? path === '/dashboard' || path === '/' : path === to);
  const current = ALL_ITEMS.find((i) => isActive(i.to));

  // Close the drawer on navigation and lock scroll while open
  useEffect(() => setMobileMenuOpen(false), [path]);
  const drawerCloseRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!mobileMenuOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    drawerCloseRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setMobileMenuOpen(false);
    document.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      document.removeEventListener('keydown', onKey);
    };
  }, [mobileMenuOpen]);

  useEffect(() => {
    document.title = current ? `${current.title} · Shakherhat` : 'Shakherhat Control Panel';
  }, [current]);

  const themeIcon = preference === 'system' ? 'system_mode' : theme === 'dark' ? 'dark_mode' : 'light_mode';

  return (
    <div className="min-h-dvh bg-background text-on-surface">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[200] focus:rounded-lg focus:bg-surface focus:px-4 focus:py-2 focus:shadow-lg"
      >
        Skip to content
      </a>

      {/* ---------------- Desktop sidebar ---------------- */}
      <aside
        className="fixed inset-y-0 left-0 z-40 hidden w-[256px] flex-col border-r bg-sidebar lg:flex"
        style={{ borderColor: 'var(--sidebar-border-color, var(--color-outline-variant))' }}
      >
        <div className="flex h-16 items-center px-5">
          <BrandMark />
        </div>
        <div className="custom-scrollbar flex-1 overflow-y-auto px-3 pb-4 pt-4">
          <NavList isActive={isActive} />
        </div>
      </aside>

      {/* ---------------- Mobile drawer ---------------- */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-[90] lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation menu">
          <div className="absolute inset-0 animate-fade-in bg-[#110D16]/50" onClick={() => setMobileMenuOpen(false)} />
          <aside className="relative flex h-full w-[290px] max-w-[85vw] animate-drawer-in flex-col bg-sidebar shadow-lg">
            <div className="flex h-16 items-center justify-between gap-2 border-b border-outline-variant px-4">
              <BrandMark />
              <Button ref={drawerCloseRef} variant="ghost" size="sm" iconOnly iconLeft="close" title="Close menu" onClick={() => setMobileMenuOpen(false)} />
            </div>
            <div className="custom-scrollbar flex-1 overflow-y-auto px-3 py-4">
              <NavList isActive={isActive} onNavigate={() => setMobileMenuOpen(false)} />
            </div>
            <div className="border-t border-outline-variant p-4">
              <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.06em] text-on-surface-muted">Appearance</p>
              <div className="grid grid-cols-3 gap-1 rounded-lg border border-outline-variant bg-surface-container-low p-0.5">
                {THEME_OPTIONS.map((o) => (
                  <button
                    key={o.key}
                    type="button"
                    onClick={() => setPreference(o.key)}
                    aria-pressed={preference === o.key}
                    className={cx(
                      'flex h-9 items-center justify-center gap-1.5 rounded-md text-xs font-semibold',
                      preference === o.key ? 'bg-surface text-on-surface shadow-sm dark:bg-surface-container-highest' : 'text-on-surface-variant'
                    )}
                  >
                    <Icon name={o.icon} size={14} />
                    {o.label}
                  </button>
                ))}
              </div>
            </div>
          </aside>
        </div>
      )}

      {/* ---------------- Main column ---------------- */}
      <div className="flex min-h-dvh min-w-0 flex-col lg:pl-[256px]">
        <header
          className="sticky top-0 z-30 border-b bg-header backdrop-blur-md backdrop-saturate-150"
          style={{ borderColor: 'var(--header-border-color, var(--color-outline-variant))' }}
        >
          <div className="mx-auto flex h-16 max-w-[1440px] items-center gap-3 px-4 md:px-6 lg:px-8">
            <Button
              variant="ghost"
              size="sm"
              iconOnly
              iconLeft="menu"
              title="Open menu"
              onClick={() => setMobileMenuOpen(true)}
              className="-ml-1.5 lg:hidden"
            />
            <div className="lg:hidden">
              <img src="/logo.png" alt="Shakherhat" className="h-8 w-8 object-contain" />
            </div>

            <nav aria-label="Breadcrumb" className="min-w-0 flex-1">
              <ol className="flex min-w-0 items-center gap-1.5 text-sm">
                <li className="hidden shrink-0 text-on-surface-muted sm:block">{(current as any)?.group || 'Operations'}</li>
                <li aria-hidden="true" className="hidden text-on-surface-muted/60 sm:block">
                  <Icon name="chevron_right" size={14} />
                </li>
                <li className="truncate font-semibold text-on-surface" aria-current="page">
                  {current?.title || 'Dashboard'}
                </li>
              </ol>
            </nav>

            <div className="flex items-center gap-1.5 sm:gap-2">
              {path !== '/pos' && (
                <span className="hidden sm:block">
                  <Button variant="accent" size="sm" iconLeft="add_shopping_cart" onClick={() => navigate('/pos')}>
                    Quick POS
                  </Button>
                </span>
              )}

              {/* Theme menu */}
              <div className="relative" ref={themeRef}>
                <Button
                  variant="ghost"
                  size="sm"
                  iconOnly
                  iconLeft={themeIcon}
                  title="Change theme"
                  aria-haspopup="menu"
                  aria-expanded={themeOpen}
                  onClick={() => setThemeOpen((v) => !v)}
                />
                {themeOpen && (
                  <div role="menu" className="absolute right-0 top-full z-50 mt-2 w-44 animate-pop-in rounded-xl border border-outline-variant bg-surface-raised p-1 shadow-lg">
                    {THEME_OPTIONS.map((o) => (
                      <button
                        key={o.key}
                        type="button"
                        role="menuitemradio"
                        aria-checked={preference === o.key}
                        onClick={() => {
                          setPreference(o.key);
                          setThemeOpen(false);
                        }}
                        className={cx(
                          'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm transition-colors',
                          preference === o.key ? 'bg-primary-soft text-on-primary-soft dark:text-on-surface' : 'text-on-surface hover:bg-surface-container'
                        )}
                      >
                        <Icon name={o.icon} size={16} className={preference === o.key ? 'text-primary' : 'text-on-surface-variant'} />
                        <span className="flex-1 text-left">{o.label}</span>
                        {preference === o.key && <Icon name="check" size={15} className="text-primary" />}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Profile menu */}
              <div className="relative" ref={profileRef}>
                <button
                  type="button"
                  aria-haspopup="menu"
                  aria-expanded={profileOpen}
                  aria-label="Account menu"
                  onClick={() => setProfileOpen((v) => !v)}
                  className="flex items-center gap-2.5 rounded-full p-0.5 transition-colors hover:bg-surface-container lg:rounded-lg lg:py-1 lg:pl-1 lg:pr-2"
                >
                  <Avatar name={user?.name || 'Shakherhat Admin'} src={user?.avatar} size={32} />
                  <span className="hidden text-left leading-tight lg:block">
                    <span className="block max-w-[140px] truncate text-[13px] font-semibold text-on-surface">{user?.name || 'Shakherhat Admin'}</span>
                    <span className="block text-[11px] capitalize text-on-surface-variant">{user?.user_type || 'Admin'}</span>
                  </span>
                  <Icon name="chevron_down" size={14} className="hidden text-on-surface-muted lg:block" />
                </button>
                {profileOpen && (
                  <div role="menu" className="absolute right-0 top-full z-50 mt-2 w-60 animate-pop-in overflow-hidden rounded-xl border border-outline-variant bg-surface-raised shadow-lg">
                    <div className="flex items-center gap-3 border-b border-outline-variant px-3.5 py-3">
                      <Avatar name={user?.name || 'Shakherhat Admin'} src={user?.avatar} size={36} />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-on-surface">{user?.name || 'Shakherhat Admin'}</p>
                        <p className="truncate text-xs text-on-surface-variant">{user?.email || 'Administrator'}</p>
                      </div>
                    </div>
                    <div className="p-1">
                      <Link
                        role="menuitem"
                        to="/settings"
                        onClick={() => setProfileOpen(false)}
                        className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-on-surface hover:bg-surface-container"
                      >
                        <Icon name="settings" size={16} className="text-on-surface-variant" />
                        Settings & appearance
                      </Link>
                      <button
                        role="menuitem"
                        type="button"
                        onClick={logout}
                        className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-error hover:bg-error/8"
                      >
                        <Icon name="logout" size={16} />
                        Sign out
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </header>

        <main id="main-content" tabIndex={-1} className="flex-1 overflow-x-clip outline-none">
          <div key={path} className="mx-auto w-full max-w-[1440px] animate-page-in px-4 pb-28 pt-6 md:px-6 lg:px-8 lg:pb-10">
            {children}
          </div>
        </main>
      </div>

      {/* ---------------- Mobile bottom navigation ---------------- */}
      <nav
        aria-label="Quick navigation"
        className="safe-bottom fixed inset-x-0 bottom-0 z-40 border-t border-outline-variant bg-header backdrop-blur-md lg:hidden"
      >
        <ul className="mx-auto grid h-16 max-w-md grid-cols-5">
          {MOBILE_TABS.map((to) => {
            const item = ALL_ITEMS.find((i) => i.to === to)!;
            const active = isActive(to);
            const isPos = to === '/pos';
            return (
              <li key={to}>
                <Link
                  to={to}
                  aria-current={active ? 'page' : undefined}
                  className={cx(
                    'flex h-full flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors',
                    active ? 'text-primary' : 'text-on-surface-variant'
                  )}
                >
                  {isPos ? (
                    <span className={cx('flex h-8 w-12 items-center justify-center rounded-full', active ? 'bg-accent text-on-accent' : 'bg-accent-soft text-accent-fg')}>
                      <Icon name={item.icon} size={18} />
                    </span>
                  ) : (
                    <span className={cx('flex h-8 w-12 items-center justify-center rounded-full transition-colors', active && 'bg-primary-soft')}>
                      <Icon name={item.icon} size={19} />
                    </span>
                  )}
                  {item.short}
                </Link>
              </li>
            );
          })}
          <li>
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="flex h-full w-full flex-col items-center justify-center gap-1 text-[11px] font-medium text-on-surface-variant"
            >
              <span className="flex h-8 w-12 items-center justify-center rounded-full">
                <Icon name="more" size={19} />
              </span>
              More
            </button>
          </li>
        </ul>
      </nav>
    </div>
  );
}
