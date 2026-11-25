import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.js';
import { useTheme } from '../context/ThemeContext.js';
import Button from '../components/ui/Button.js';
import Icon from '../components/ui/Icon.js';
import { InlineAlert } from '../components/ui/primitives.js';

const HIGHLIGHTS = [
  { icon: 'local_shipping', title: 'Pathao & Steadfast in one place', text: 'Book, track and sync courier status without leaving the panel.' },
  { icon: 'account_balance_wallet', title: 'Profit you can trust', text: 'Daily, weekly and monthly P&L with courier, packaging and return costs.' },
  { icon: 'groups', title: 'Know your customers', text: 'Phone directory, repeat-buyer segments and SMS offer campaigns.' },
];

export default function Login() {
  const navigate = useNavigate();
  const { login, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const errorMsg = sessionStorage.getItem('login_error');
    if (errorMsg) {
      setError(errorMsg);
      sessionStorage.removeItem('login_error');
    }
  }, []);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');

    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ email, password, rememberMe }),
      });
      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error || 'Invalid email or password');
      }

      if (data.user.user_type !== 'admin') {
        logout();
        sessionStorage.setItem('login_error', 'Access denied. Only Admin users can access this Admin Panel.');
        window.location.reload();
        return;
      }

      login(data.user, data.token, rememberMe);
      navigate('/dashboard');
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-dvh w-full bg-background text-on-surface">
      {/* ---------- Brand panel ---------- */}
      <section className="relative hidden w-[46%] max-w-[680px] flex-col justify-between overflow-hidden bg-[#2A1740] p-12 text-white lg:flex">
        {/* One restrained ring echoing the logo's peach circle — no glows or blurs. */}
        <div aria-hidden="true" className="pointer-events-none absolute -right-40 -top-40 h-[520px] w-[520px] rounded-full border-[56px] border-brand-peach/10" />

        <div className="relative flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-white shadow-sm">
            <img src="/logo.png" alt="" className="h-8 w-8 object-contain" />
          </span>
          <div className="leading-tight">
            <p className="text-lg font-bold tracking-[-0.01em]">Shakherhat</p>
            <p lang="bn" className="font-bangla text-sm text-white/70">শখেরহাট</p>
          </div>
        </div>

        <div className="relative max-w-[460px] space-y-10">
          <div className="space-y-4">
            <p className="text-xs font-semibold uppercase tracking-[0.08em] text-brand-peach">Commerce & courier control panel</p>
            <h2 className="text-[32px] font-bold leading-[1.15] tracking-[-0.02em]">
              Run every order, courier and taka from one calm place.
            </h2>
            <p className="text-[15px] leading-relaxed text-white/70">
              Built for the Shakherhat team — from the first POS sale to the final delivery and the monthly profit report.
            </p>
          </div>

          <ul className="space-y-5">
            {HIGHLIGHTS.map((h) => (
              <li key={h.title} className="flex gap-4">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/10 text-brand-peach ring-1 ring-inset ring-white/10">
                  <Icon name={h.icon} size={18} />
                </span>
                <div>
                  <p className="text-sm font-semibold">{h.title}</p>
                  <p className="mt-0.5 text-[13px] leading-relaxed text-white/60">{h.text}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>

        <p className="relative text-xs text-white/50">© {new Date().getFullYear()} Shakherhat. All rights reserved.</p>
      </section>

      {/* ---------- Sign-in form ---------- */}
      <section className="relative flex flex-1 flex-col items-center justify-center px-5 py-10 sm:px-8">
        <div className="absolute right-4 top-4">
          <Button
            variant="ghost"
            size="sm"
            iconOnly
            iconLeft={theme === 'dark' ? 'light_mode' : 'dark_mode'}
            title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            onClick={toggleTheme}
          />
        </div>

        <div className="w-full max-w-[400px]">
          <div className="mb-8 flex items-center gap-3 lg:hidden">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-white ring-1 ring-outline-variant">
              <img src="/logo.png" alt="" className="h-8 w-8 object-contain" />
            </span>
            <div className="leading-tight">
              <p className="text-lg font-bold">Shakherhat</p>
              <p className="text-xs text-on-surface-variant">Control Panel</p>
            </div>
          </div>

          <header className="mb-7">
            <h1 className="text-2xl font-bold tracking-[-0.02em] text-on-surface">Welcome back</h1>
            <p className="mt-1.5 text-sm text-on-surface-variant">Sign in with your admin account to continue.</p>
          </header>

          <form onSubmit={handleLogin} className="space-y-5" noValidate={false}>
            <div>
              <label className="ui-label" htmlFor="email">Email address</label>
              <div className="relative">
                <Icon name="mail" size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-on-surface-muted" />
                <input
                  id="email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="admin@shakherhat.com"
                  className="ui-input h-11 pl-10"
                />
              </div>
            </div>

            <div>
              <label className="ui-label" htmlFor="password">Password</label>
              <div className="relative">
                <Icon name="lock" size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-on-surface-muted" />
                <input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="ui-input h-11 pl-10 pr-11"
                />
                <span className="absolute right-1.5 top-1/2 -translate-y-1/2">
                  <Button
                    variant="ghost"
                    size="sm"
                    iconOnly
                    onClick={() => setShowPassword(!showPassword)}
                    title={showPassword ? 'Hide password' : 'Show password'}
                    aria-pressed={showPassword}
                    iconLeft={showPassword ? 'visibility_off' : 'visibility'}
                  />
                </span>
              </div>
            </div>

            <label className="flex w-fit items-center gap-2.5 text-sm text-on-surface-variant" htmlFor="remember">
              <input id="remember" type="checkbox" checked={rememberMe} onChange={(e) => setRememberMe(e.target.checked)} />
              Keep me signed in on this device
            </label>

            {error && <InlineAlert tone="error">{error}</InlineAlert>}

            <Button type="submit" variant="primary" size="lg" fullWidth isLoading={loading} loadingText="Signing in…" iconRight="arrow_forward">
              Sign in
            </Button>
          </form>

          <p className="mt-10 text-center text-xs text-on-surface-muted">
            Protected area · Admin access only
          </p>
        </div>
      </section>
    </div>
  );
}
