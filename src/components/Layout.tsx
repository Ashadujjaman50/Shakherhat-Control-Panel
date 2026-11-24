import React, { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.js';
import { useTheme } from '../context/ThemeContext.js';
import Button from './ui/Button.js';

interface NavItem {
  to: string;
  label: string;
  icon: string;
  badge?: string;
}

interface NavGroup {
  title: string;
  items: NavItem[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    title: 'Operations',
    items: [
      { to: '/dashboard', label: 'Dashboard', icon: 'dashboard' },
      { to: '/orders', label: 'Orders & Courier', icon: 'package_2' },
      { to: '/pos', label: 'POS & Quick Order', icon: 'point_of_sale', badge: 'New' },
    ],
  },
  {
    title: 'Inventory & Finance',
    items: [
      { to: '/purchases', label: 'Purchases & Stock', icon: 'inventory_2', badge: 'New' },
      { to: '/accounts', label: 'Accounts & P&L', icon: 'account_balance_wallet', badge: 'New' },
    ],
  },
  {
    title: 'Marketing & System',
    items: [
      { to: '/customers', label: 'Customers & SMS', icon: 'groups', badge: 'New' },
      { to: '/settings', label: 'Settings', icon: 'settings' },
    ],
  },
];

export default function Layout({ children }: { children: React.ReactNode }) {
  const location = useLocation();
  const path = location.pathname;
  const { logout, user } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const isActive = (to: string) => {
    if (to === '/dashboard') return path === '/dashboard' || path === '/';
    return path === to;
  };

  const getPageTitle = (currentPath: string) => {
    switch (currentPath) {
      case '/':
      case '/dashboard':
        return 'Operations & P&L Dashboard';
      case '/orders':
        return 'Orders & Courier Hub';
      case '/pos':
        return 'POS & Quick Order';
      case '/purchases':
        return 'Product Purchases & Stock';
      case '/accounts':
        return 'Accounts, Courier Cost & P&L';
      case '/customers':
        return 'Customers & SMS Campaigns';
      case '/settings':
        return 'Settings & Integrations';
      default: {
        const clean = currentPath.replace('/', '').replace(/-/g, ' ');
        return clean ? clean.charAt(0).toUpperCase() + clean.slice(1) : 'Dashboard';
      }
    }
  };

  return (
    <div className="bg-background text-on-surface font-body-md min-h-screen flex flex-col md:flex-row">
      {/* Desktop Sidebar Shell */}
      <aside
        className="fixed left-0 top-0 h-full w-[280px] bg-surface border-r border-outline-variant shadow-sm flex-col py-lg px-md z-50 hidden md:flex"
        style={{ backgroundColor: 'var(--color-sidebar)', borderColor: 'var(--sidebar-border-color)' }}
      >
        <div className="mb-lg px-sm flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl flex items-center justify-center border border-white/60 dark:border-white/10 shadow-sm bg-gradient-to-br from-[#6F3FA0]/10 to-[#FF6A13]/10 dark:from-[#6F3FA0]/20 dark:to-[#FF6A13]/20 p-1.5 shrink-0">
            <img src="/logo.png" alt="Logo" className="w-full h-full object-contain" />
          </div>
          <div className="flex flex-col">
            <h1 className="text-[20px] font-bold text-primary tracking-tight leading-tight">LogisticsPro</h1>
            <p className="text-[12px] text-on-surface-variant opacity-80 leading-tight">Commerce & Courier Suite</p>
          </div>
        </div>

        <nav className="flex-1 space-y-5 overflow-y-auto custom-scrollbar pr-1">
          {NAV_GROUPS.map((group) => (
            <div key={group.title} className="space-y-1">
              <p className="px-md text-[11px] font-bold uppercase tracking-wider text-on-surface-variant/60 mb-1.5">
                {group.title}
              </p>
              {group.items.map((item) => {
                const active = isActive(item.to);
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    className={`flex items-center justify-between gap-sm py-sm px-md rounded-lg transition-colors active:scale-95 duration-150 ${
                      active
                        ? 'text-primary bg-primary/10 border-l-4 border-primary font-bold'
                        : 'text-on-surface/80 hover:bg-primary/5 hover:text-primary'
                    }`}
                  >
                    <span className="flex items-center gap-md min-w-0">
                      <span
                        className="material-symbols-outlined shrink-0"
                        style={{ fontVariationSettings: active ? "'FILL' 1" : '' }}
                      >
                        {item.icon}
                      </span>
                      <span className="font-body-md text-[14.5px] truncate">{item.label}</span>
                    </span>
                    {item.badge && (
                      <span className="px-1.5 py-0.5 text-[10px] font-bold uppercase rounded bg-primary/15 text-primary shrink-0">
                        {item.badge}
                      </span>
                    )}
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="mt-auto px-sm pt-md border-t border-outline-variant/40">
          <div className="p-sm rounded-xl bg-surface-container-low/60 border border-outline-variant/30 flex flex-col gap-1">
            <div className="flex items-center justify-between text-[10.5px] text-on-surface-variant/80">
              <span>Database Mode</span>
              <span className="font-data-mono text-[10px] text-success font-semibold">MySQL + SQLite</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-on-surface/90">Software Version</span>
              <span className="text-[11px] font-data-mono font-bold text-primary bg-primary/10 px-1.5 py-0.5 rounded">v2.0 UI</span>
            </div>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer Overlay */}
      {mobileMenuOpen && (
        <div className="md:hidden fixed inset-0 z-[70] flex">
          <div className="fixed inset-0 bg-black/50 backdrop-blur-sm" onClick={() => setMobileMenuOpen(false)} />
          <aside
            className="relative w-72 max-w-[85vw] h-full bg-surface border-r border-outline-variant p-md flex flex-col z-10 shadow-2xl"
            style={{ backgroundColor: 'var(--color-sidebar)' }}
          >
            <div className="flex items-center justify-between mb-lg">
              <div className="flex items-center gap-2.5">
                <img src="/logo.png" alt="Logo" className="w-8 h-8 object-contain" />
                <span className="font-bold text-lg text-primary">LogisticsPro</span>
              </div>
              <Button variant="ghost" size="sm" iconOnly iconLeft="close" onClick={() => setMobileMenuOpen(false)} />
            </div>
            <nav className="flex-1 space-y-4 overflow-y-auto custom-scrollbar">
              {NAV_GROUPS.map((group) => (
                <div key={group.title} className="space-y-1">
                  <p className="px-sm text-[10px] font-bold uppercase tracking-wider text-on-surface-variant/60">
                    {group.title}
                  </p>
                  {group.items.map((item) => {
                    const active = isActive(item.to);
                    return (
                      <Link
                        key={item.to}
                        to={item.to}
                        onClick={() => setMobileMenuOpen(false)}
                        className={`flex items-center gap-3 py-2.5 px-3 rounded-lg ${
                          active ? 'bg-primary/10 text-primary font-bold' : 'text-on-surface/80'
                        }`}
                      >
                        <span className="material-symbols-outlined text-[20px]">{item.icon}</span>
                        <span className="text-sm">{item.label}</span>
                      </Link>
                    );
                  })}
                </div>
              ))}
            </nav>
          </aside>
        </div>
      )}

      {/* Mobile Bottom Quick Nav */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 h-16 bg-surface border-t border-outline-variant flex justify-around items-center z-50">
        <Link to="/dashboard" className={`flex flex-col items-center gap-1 ${isActive('/dashboard') ? 'text-primary' : 'text-on-surface-variant'}`}>
          <span className="material-symbols-outlined">dashboard</span>
          <span className="text-[10px] font-label-md">Home</span>
        </Link>
        <Link to="/orders" className={`flex flex-col items-center gap-1 ${isActive('/orders') ? 'text-primary' : 'text-on-surface-variant'}`}>
          <span className="material-symbols-outlined">package_2</span>
          <span className="text-[10px] font-label-md">Orders</span>
        </Link>
        <Link to="/pos" className={`flex flex-col items-center gap-1 ${isActive('/pos') ? 'text-primary' : 'text-on-surface-variant'}`}>
          <span className="material-symbols-outlined">point_of_sale</span>
          <span className="text-[10px] font-label-md">POS</span>
        </Link>
        <Link to="/accounts" className={`flex flex-col items-center gap-1 ${isActive('/accounts') ? 'text-primary' : 'text-on-surface-variant'}`}>
          <span className="material-symbols-outlined">account_balance_wallet</span>
          <span className="text-[10px] font-label-md">P&L</span>
        </Link>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(true)}
          className="flex flex-col items-center gap-1 text-on-surface-variant"
        >
          <span className="material-symbols-outlined">menu</span>
          <span className="text-[10px] font-label-md">More</span>
        </button>
      </nav>

      {/* Main Content Canvas */}
      <main className="md:ml-[280px] flex-1 min-h-screen bg-background pb-20 md:pb-6 min-w-0">
        {/* Top Navigation Bar */}
        <header
          className="flex justify-between items-center h-16 px-md md:px-lg sticky top-0 z-40 bg-surface dark:bg-surface-dim border-b border-outline-variant dark:border-outline shadow-sm backdrop-blur-md bg-opacity-90"
          style={{ backgroundColor: 'var(--color-header)', borderColor: 'var(--header-border-color)' }}
        >
          <div className="flex items-center gap-sm md:gap-md min-w-0">
            <Button
              variant="ghost"
              size="sm"
              iconOnly
              iconLeft="menu"
              onClick={() => setMobileMenuOpen(true)}
              className="md:hidden"
            />
            <h2 className="text-base md:text-xl font-bold text-on-surface tracking-tight truncate">
              {getPageTitle(path)}
            </h2>
          </div>
          <div className="flex items-center gap-sm md:gap-md ml-sm">
            <Link to="/pos" className="hidden sm:inline-flex">
              <Button variant="primary" size="sm" iconLeft="add_shopping_cart">
                Quick POS
              </Button>
            </Link>
            <Button
              variant="ghost"
              size="sm"
              iconOnly
              onClick={toggleTheme}
              title="Toggle Theme"
              iconLeft={theme === 'dark' ? 'light_mode' : 'dark_mode'}
            />
            <div className="relative">
              <Button
                variant="ghost"
                size="md"
                onClick={() => setShowProfileMenu(!showProfileMenu)}
                onBlur={() => setTimeout(() => setShowProfileMenu(false), 200)}
                className="flex items-center gap-md p-sm"
              >
                <div className="text-right hidden lg:block">
                  <p className="font-label-md text-label-md text-on-surface font-bold">{user?.name || 'Shakherhat Admin'}</p>
                  <p className="font-label-md text-label-md text-on-surface-variant opacity-70 capitalize">{user?.user_type || 'Super Admin'}</p>
                </div>
                <img
                  className="w-9 h-9 md:w-10 md:h-10 rounded-full border-2 border-primary object-cover"
                  alt={user?.name || 'Admin'}
                  src={user?.avatar || 'https://lh3.googleusercontent.com/aida-public/AB6AXuDNNRxKfrzngHHYvexIHQfBlxv88IqowXE5SfMeqBP9BXuXA25f5yBcq7vG-gkym9XCOLXme9R55PI9fTCMQtKDLNCUMzEXmXTBt44kuQsd11nw2QE306y0oUMpcuFNxN860PzKh0QQZzu35diMm46M_MCkWKGPfe2vCaqiBWaO6Xs-teeMIgMQrkccdGGixMf_dMQV4kACZz9Qn345WSzV6krXatenQ4eKjwY_G8kNGUu16ZGDswpx'}
                  onError={(e: any) => {
                    e.target.onerror = null;
                    e.target.src = 'https://lh3.googleusercontent.com/aida-public/AB6AXuDNNRxKfrzngHHYvexIHQfBlxv88IqowXE5SfMeqBP9BXuXA25f5yBcq7vG-gkym9XCOLXme9R55PI9fTCMQtKDLNCUMzEXmXTBt44kuQsd11nw2QE306y0oUMpcuFNxN860PzKh0QQZzu35diMm46M_MCkWKGPfe2vCaqiBWaO6Xs-teeMIgMQrkccdGGixMf_dMQV4kACZz9Qn345WSzV6krXatenQ4eKjwY_G8kNGUu16ZGDswpx';
                  }}
                />
              </Button>

              {showProfileMenu && (
                <div className="absolute right-0 top-full mt-1 w-48 bg-surface border border-outline-variant rounded-xl shadow-lg overflow-hidden z-50 p-1">
                  <Button
                    variant="danger"
                    size="sm"
                    fullWidth
                    iconLeft="logout"
                    onClick={logout}
                    className="justify-start"
                  >
                    Logout
                  </Button>
                </div>
              )}
            </div>
          </div>
        </header>

        {children}
      </main>
    </div>
  );
}
