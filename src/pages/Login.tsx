import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.js';
import Button from '../components/ui/Button.js';

export default function Login() {
  const navigate = useNavigate();
  const { login, logout } = useAuth();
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
        body: JSON.stringify({ email, password, rememberMe })
      });
      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error || 'Invalid email or password');
      }

      if (data.user.user_type !== "admin") {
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
    <div className="min-h-screen w-full flex bg-background text-on-surface font-body-md selection:bg-primary selection:text-white transition-colors duration-200">
      {/* Left Panel - Hero Branding (Centered 480px Container) */}
      <section className="hidden lg:flex w-[48%] bg-[#031427] text-white p-12 flex-col justify-between items-center relative overflow-hidden border-r border-white/10">
        {/* Header Branding */}
        <div className="w-full max-w-[480px] flex items-center gap-3">
          <div className="w-10 h-10 bg-white rounded-xl flex items-center justify-center shadow-md p-1.5 shrink-0">
            <img src="/logo.png" alt="Logo" className="w-full h-full object-contain" />
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight text-white">LogisticsPro</h1>
            <p className="text-xs text-gray-400">Enterprise Logistics Suite</p>
          </div>
        </div>

        {/* Center Hero Block (Vertically Centered, Left-Aligned Text inside 480px) */}
        <div className="w-full max-w-[480px] my-auto space-y-6 text-left">
          {/* Feature Showcase Card */}
          <div className="w-full bg-[#0b1c30] rounded-2xl p-6 border border-white/10 shadow-xl space-y-4">
            <div className="flex items-center justify-between border-b border-white/10 pb-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-primary/20 flex items-center justify-center text-primary shrink-0">
                  <span className="material-symbols-outlined text-[22px]">local_shipping</span>
                </div>
                <div>
                  <h4 className="text-sm font-bold text-white">Pathao Courier Integration</h4>
                  <p className="text-[11px] text-gray-400">Automated Dispatch Synchronization</p>
                </div>
              </div>
              <span className="px-2.5 py-1 rounded-full bg-primary/20 text-primary text-[11px] font-bold uppercase tracking-wider">
                Live Sync
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="bg-[#000f21] p-3.5 rounded-xl border border-white/5 space-y-1">
                <p className="text-[11px] text-gray-400 font-medium">Active Consignments</p>
                <p className="text-xl font-bold text-white font-data-mono">1,248</p>
              </div>
              <div className="bg-[#000f21] p-3.5 rounded-xl border border-white/5 space-y-1">
                <p className="text-[11px] text-gray-400 font-medium">Sync Success Rate</p>
                <p className="text-xl font-bold text-primary font-data-mono">99.8%</p>
              </div>
            </div>

            <div className="flex items-center gap-2 pt-1 text-[12px] text-gray-300">
              <span className="material-symbols-outlined text-primary text-[16px]">check_circle</span>
              <span>Real-time status updates & Pathao API logging active</span>
            </div>
          </div>

          {/* Typography */}
          <div className="space-y-3">
            <h2 className="text-[28px] font-bold tracking-tight leading-[1.3] text-white max-w-[460px]">
              Streamline your delivery operations with precision
            </h2>
            <p className="text-gray-400 text-[14px] leading-relaxed max-w-[420px]">
              Manage orders, track Pathao consignments, monitor dispatch logs, and optimize fulfillment workflows seamlessly.
            </p>
          </div>
        </div>

        {/* Footer Branding */}
        <div className="w-full max-w-[480px] flex items-center justify-between text-xs text-gray-400 border-t border-white/10 pt-4">
          <span>Courier Operations System</span>
          <span>Shakherhat Enterprise</span>
        </div>
      </section>

      {/* Right Panel - Login Form */}
      <section className="flex-1 flex flex-col justify-center items-center p-6 md:p-12 relative bg-surface">
        <div className="w-full max-w-[420px] flex flex-col items-center">
          {/* Mobile Logo Header */}
          <div className="lg:hidden flex items-center gap-3 mb-8">
            <div className="w-12 h-12 bg-surface-container border border-outline-variant rounded-xl flex items-center justify-center shadow-md p-2">
              <img src="/logo.png" alt="Logo" className="w-full h-full object-contain" />
            </div>
            <div className="text-left">
              <h1 className="text-xl font-bold tracking-tight text-on-surface">LogisticsPro</h1>
              <p className="text-xs text-on-surface-variant">System Management</p>
            </div>
          </div>

          <div className="w-full bg-surface-container-lowest p-8 rounded-2xl shadow-xl border border-outline-variant space-y-6">
            <header className="space-y-1 text-left">
              <h3 className="text-2xl font-bold tracking-tight text-on-surface">Welcome back</h3>
              <p className="text-sm text-on-surface-variant">Please enter your credentials to access your account</p>
            </header>

            <form onSubmit={handleLogin} className="space-y-5">
              {/* Email Field */}
              <div className="space-y-2">
                <label className="text-[13px] text-on-surface font-semibold" htmlFor="email">Email address</label>
                <div className="relative flex items-center bg-surface border border-outline-variant rounded-[10px] overflow-hidden focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/20 transition-all">
                  <div className="flex items-center justify-center w-12 h-[46px]">
                    <span className="material-symbols-outlined text-on-surface-variant opacity-70 text-[20px]">mail</span>
                  </div>
                  <div className="w-[1px] h-5 bg-outline-variant"></div>
                  <input value={email} onChange={(e) => setEmail(e.target.value)} className="flex-1 h-[46px] px-4 bg-transparent text-[15px] text-on-surface focus:outline-none placeholder:text-on-surface-variant/50" id="email" type="email" placeholder="admin@shakherhat.com" required />
                </div>
              </div>

              {/* Password Field */}
              <div className="space-y-2">
                <label className="text-[13px] text-on-surface font-semibold" htmlFor="password">Password</label>
                <div className="relative flex items-center bg-surface border border-outline-variant rounded-[10px] overflow-hidden focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/20 transition-all">
                  <div className="flex items-center justify-center w-12 h-[46px]">
                    <span className="material-symbols-outlined text-on-surface-variant opacity-70 text-[20px]">lock</span>
                  </div>
                  <div className="w-[1px] h-5 bg-outline-variant"></div>
                  <input value={password} onChange={(e) => setPassword(e.target.value)} className="flex-1 h-[46px] pl-4 pr-12 bg-transparent text-[15px] text-on-surface focus:outline-none placeholder:text-on-surface-variant/50" id="password" type={showPassword ? "text" : "password"} placeholder="••••••••" required />
                  <Button 
                    type="button" 
                    variant="ghost" 
                    size="sm"
                    iconOnly
                    onClick={() => setShowPassword(!showPassword)} 
                    className="absolute right-1 top-1 text-on-surface-variant opacity-70"
                    iconLeft={showPassword ? 'visibility_off' : 'visibility'}
                  />
                </div>
              </div>

              {/* Checkbox */}
              <div className="flex items-center pt-1">
                <input checked={rememberMe} onChange={(e) => setRememberMe(e.target.checked)} className="w-4 h-4 text-primary bg-surface border-outline-variant rounded focus:ring-2 focus:ring-primary/20 cursor-pointer" id="remember" type="checkbox" />
                <label className="ml-3 text-[14px] text-on-surface-variant select-none cursor-pointer" htmlFor="remember">Remember this device</label>
              </div>

              {/* Error State */}
              {error && (
                <div className="p-3 bg-error/10 text-error rounded-[10px] text-[13px] flex items-center gap-2 border border-error/30 font-semibold">
                  <span className="material-symbols-outlined text-[18px]">error</span>
                  {error}
                </div>
              )}

              {/* Submit Button */}
              <Button 
                type="submit" 
                variant="primary"
                size="lg"
                fullWidth
                isLoading={loading}
                loadingText="Authenticating..."
                iconRight="arrow_forward"
              >
                Login to Dashboard
              </Button>
            </form>
          </div>

          {/* Footer */}
          <footer className="mt-12 text-on-surface-variant opacity-70 text-[12px] font-medium tracking-wide">
            © 2024 LogisticsPro v12.4
          </footer>
        </div>
      </section>
    </div>
  );
}
