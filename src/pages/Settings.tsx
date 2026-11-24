import React, { useState, useEffect } from 'react';
import { useTheme, ThemeColors, DEFAULT_LIGHT_COLORS, DEFAULT_DARK_COLORS, Theme, sanitizeThemeColors } from "../context/ThemeContext.js";
import Button from '../components/ui/Button.js';

export default function Settings() {
  const { 
    theme, lightColors, darkColors, 
    saveThemeColors, resetThemeColors, previewThemeColors 
  } = useTheme();
  
  const [activeTab, setActiveTab] = useState<Theme>(theme || 'light');
  const [isSandbox, setIsSandbox] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isSavingTheme, setIsSavingTheme] = useState(false);
  const [isResettingTheme, setIsResettingTheme] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  
  const [clientId, setClientId] = useState('');
  const [secretKey, setSecretKey] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [storeId, setStoreId] = useState('');
  const [logs, setLogs] = useState<any[]>([]);

  // Steadfast & Operational Defaults UI State
  const [steadfastApiKey, setSteadfastApiKey] = useState('');
  const [steadfastSecretKey, setSteadfastSecretKey] = useState('');
  const [defaultPackagingCost, setDefaultPackagingCost] = useState('15');
  const [smsGatewayUrl, setSmsGatewayUrl] = useState('');
  const [smsSenderId, setSmsSenderId] = useState('');
  const [isSavingSteadfast, setIsSavingSteadfast] = useState(false);
  const [isTestingSteadfast, setIsTestingSteadfast] = useState(false);

  // Local state for Light and Dark theme customization
  const [lightFormColors, setLightFormColors] = useState<ThemeColors>(() => sanitizeThemeColors(lightColors, DEFAULT_LIGHT_COLORS));
  const [darkFormColors, setDarkFormColors] = useState<ThemeColors>(() => sanitizeThemeColors(darkColors, DEFAULT_DARK_COLORS));

  useEffect(() => {
    setLightFormColors(sanitizeThemeColors(lightColors, DEFAULT_LIGHT_COLORS));
  }, [lightColors]);

  useEffect(() => {
    setDarkFormColors(sanitizeThemeColors(darkColors, DEFAULT_DARK_COLORS));
  }, [darkColors]);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage(null);
    }, 3500);
  };

  const colorFields: { key: keyof ThemeColors; label: string }[] = [
    { key: 'primary_color', label: 'Primary Color' },
    { key: 'secondary_color', label: 'Secondary Color' },
    { key: 'sidebar_color', label: 'Sidebar Color' },
    { key: 'header_color', label: 'Header Color' },
    { key: 'background_color', label: 'Background Color' },
    { key: 'surface_color', label: 'Card Color' },
    { key: 'card_border_color', label: 'Card Border Color' },
    { key: 'sidebar_border_color', label: 'Sidebar Border Color' },
    { key: 'header_border_color', label: 'Header Border Color' },
    { key: 'text_color', label: 'Text Color' },
    { key: 'success_color', label: 'Success Color' },
    { key: 'warning_color', label: 'Warning Color' },
    { key: 'danger_color', label: 'Danger Color' },
    { key: 'info_color', label: 'Info Color' },
  ];

  const handleColorChange = (mode: Theme, key: keyof ThemeColors, hex: string) => {
    if (mode === 'light') {
      const updated = { ...lightFormColors, [key]: hex };
      setLightFormColors(updated);
      if (/^#([A-Fa-f0-9]{6}|[A-Fa-f0-9]{3})$/i.test(hex)) {
        previewThemeColors('light', updated);
      }
    } else {
      const updated = { ...darkFormColors, [key]: hex };
      setDarkFormColors(updated);
      if (/^#([A-Fa-f0-9]{6}|[A-Fa-f0-9]{3})$/i.test(hex)) {
        previewThemeColors('dark', updated);
      }
    }
  };

  const handleSaveTheme = async (mode: Theme) => {
    const rawColors = mode === 'light' ? lightFormColors : darkFormColors;
    const defaults = mode === 'light' ? DEFAULT_LIGHT_COLORS : DEFAULT_DARK_COLORS;
    const targetColors = sanitizeThemeColors(rawColors, defaults);
    
    // Validate all hex codes
    for (const item of colorFields) {
      const val = targetColors[item.key];
      if (!val || !/^#([A-Fa-f0-9]{6}|[A-Fa-f0-9]{3})$/i.test(val)) {
        showToast(`Invalid HEX color for ${item.label}: ${val}`);
        return;
      }
    }

    setIsSavingTheme(true);
    const success = await saveThemeColors(mode, targetColors);
    setIsSavingTheme(false);

    if (success) {
      showToast(`${mode === 'light' ? 'Light' : 'Dark'} theme colors saved successfully!`);
    } else {
      showToast(`Failed to save ${mode} theme colors.`);
    }
  };

  const handleResetTheme = async (mode: Theme) => {
    setIsResettingTheme(true);
    const success = await resetThemeColors(mode);
    setIsResettingTheme(false);

    if (success) {
      if (mode === 'light') {
        setLightFormColors(DEFAULT_LIGHT_COLORS);
      } else {
        setDarkFormColors(DEFAULT_DARK_COLORS);
      }
      showToast(`Restored default ${mode} theme colors.`);
    } else {
      showToast(`Failed to reset ${mode} theme colors.`);
    }
  };

  const fetchLogs = () => {
    fetch('/api/settings/logs')
      .then(res => res.json())
      .then(data => {
        if (data.success) {
          setLogs(data.logs);
        }
      })
      .catch(err => console.error('Error fetching logs:', err));
  };

  useEffect(() => {
    fetch('/api/settings/credentials')
      .then(res => res.json())
      .then(data => {
        setClientId(data.client_id || '');
        setSecretKey('********');
        setUsername(data.username || '');
        setPassword('********');
        setStoreId(data.store_id || '');
        setIsSandbox(data.is_sandbox || false);
      })
      .catch(err => console.error('Error fetching credentials:', err));

    fetch('/api/settings/steadfast')
      .then(res => res.json())
      .then(data => {
        if (data.success) {
          setSteadfastApiKey(data.steadfast?.api_key || '');
          setSteadfastSecretKey(data.steadfast?.has_secret ? '********' : '');
          setDefaultPackagingCost(String(data.defaults?.default_packaging_cost ?? 15));
          setSmsGatewayUrl(data.defaults?.sms_gateway_url || '');
          setSmsSenderId(data.defaults?.sms_sender_id || '');
        }
      })
      .catch(() => {});

    fetchLogs();
  }, []);

  const handleSaveSteadfastDefaults = async () => {
    setIsSavingSteadfast(true);
    try {
      const res = await fetch('/api/settings/steadfast', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          api_key: steadfastApiKey,
          secret_key: steadfastSecretKey,
          default_packaging_cost: Number(defaultPackagingCost) || 15,
          sms_gateway_url: smsGatewayUrl,
          sms_sender_id: smsSenderId,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save');
      showToast('Steadfast & operational defaults saved to SQLite!');
      fetchLogs();
    } catch (e: any) {
      showToast('Error: ' + e.message);
    } finally {
      setIsSavingSteadfast(false);
    }
  };

  const handleTestSteadfast = async () => {
    setIsTestingSteadfast(true);
    try {
      const res = await fetch('/api/settings/test-steadfast', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Steadfast connection failed');
      showToast('Steadfast API Connected! Balance: ' + JSON.stringify(data.data?.current_balance ?? 'OK'));
      fetchLogs();
    } catch (e: any) {
      showToast('Steadfast Error: ' + e.message);
      fetchLogs();
    } finally {
      setIsTestingSteadfast(false);
    }
  };

  const handleSandboxToggle = () => {
    const nextSandbox = !isSandbox;
    setIsSandbox(nextSandbox);
    fetch(`/api/settings/credentials?is_sandbox=${nextSandbox}`)
      .then(res => res.json())
      .then(data => {
        setClientId(data.client_id || '');
        setSecretKey('********');
        setUsername(data.username || '');
        setPassword('********');
        setStoreId(data.store_id || '');
      })
      .catch(err => console.error('Error switching mode credentials:', err));
  };

  const handleSaveCredentials = () => {
    setIsSaving(true);
    fetch('/api/settings/credentials', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_id: clientId,
        secret_key: secretKey,
        username,
        password,
        store_id: storeId,
        is_sandbox: isSandbox
      })
    })
      .then(res => res.json())
      .then(data => {
        setIsSaving(false);
        if (data.success) {
          showToast(`Credentials saved for ${isSandbox ? 'Sandbox' : 'Production'}!`);
          fetchLogs();
        } else {
          showToast('Failed to save credentials: ' + data.error);
        }
      })
      .catch(err => {
        setIsSaving(false);
        showToast('Error saving credentials.');
      });
  };

  const handleTestAPI = () => {
    setIsTesting(true);
    fetch('/api/settings/test-pathao', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' }
    })
      .then(res => res.json())
      .then(data => {
        setIsTesting(false);
        if (data.success) {
          showToast('API Connection Successful!');
          fetchLogs();
        } else {
          showToast('API Connection Failed: ' + data.error);
          fetchLogs();
        }
      })
      .catch(err => {
        setIsTesting(false);
        showToast('Error connecting to Pathao API.');
        fetchLogs();
      });
  };

  const currentFormColors = activeTab === 'light' ? lightFormColors : darkFormColors;
  const currentDefaults = activeTab === 'light' ? DEFAULT_LIGHT_COLORS : DEFAULT_DARK_COLORS;

  return (
    <div className="p-4 md:p-5 lg:p-6 space-y-gutter relative">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed bottom-6 right-6 z-50 bg-inverse-surface text-inverse-on-surface px-md py-sm rounded-lg shadow-xl border border-outline-variant flex items-center gap-sm animate-bounce font-body-md">
          <span className="material-symbols-outlined text-primary text-[20px]">info</span>
          {toastMessage}
        </div>
      )}

      {/* Page Header */}
      <header className="flex flex-col md:flex-row md:items-center justify-between gap-md border-b border-outline-variant pb-md">
        <div>
          <h2 className="font-headline-lg text-headline-lg font-bold text-on-surface tracking-tight">
            Settings & Appearance
          </h2>
          <p className="font-body-md text-body-md text-on-surface-variant">
            Manage Pathao Courier API integration credentials and customize Light/Dark mode design themes.
          </p>
        </div>
      </header>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-gutter">
        <section className="lg:col-span-7 space-y-gutter">
          {/* Pathao Integration Card */}
          <div className="bg-surface-container-lowest border border-outline-variant rounded-xl shadow-sm overflow-hidden">
            <div>
              <div className="flex items-center justify-between bg-surface-container-low p-md border-b border-outline-variant">
                <div className="flex items-center gap-md">
                  <div className="w-10 h-10 bg-surface rounded-lg flex items-center justify-center border border-outline-variant">
                    <span className="material-symbols-outlined text-primary">local_shipping</span>
                  </div>
                  <div>
                    <h4 className="font-headline-md text-body-md font-bold text-on-surface">Pathao Integration</h4>
                    <p className="text-xs text-on-surface-variant">Configure your delivery service credentials</p>
                  </div>
                </div>
                <div className="flex items-center gap-sm">
                  <span className="font-label-md text-on-surface-variant">Production</span>
                  <button onClick={handleSandboxToggle} className={`w-10 h-5 rounded-full relative p-[2px] transition-colors ${isSandbox ? 'bg-primary' : 'bg-outline-variant'}`}>
                    <div className={`w-4 h-4 bg-white rounded-full transition-transform ${isSandbox ? 'translate-x-5' : ''}`}></div>
                  </button>
                  <span className="font-label-md text-on-surface-variant">Sandbox</span>
                </div>
              </div>
              <div className="p-lg space-y-lg">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-md">
                  <div className="space-y-base">
                    <label className="font-label-md text-on-surface-variant">Client ID</label>
                    <input value={clientId} onChange={e => setClientId(e.target.value)} className="w-full bg-surface text-on-surface border border-outline-variant rounded-lg p-sm font-data-mono text-data-mono focus:ring-2 focus:ring-primary" type="text" placeholder="P_2938481" />
                  </div>
                  <div className="space-y-base">
                    <label className="font-label-md text-on-surface-variant">Secret Key</label>
                    <input value={secretKey} onChange={e => setSecretKey(e.target.value)} onFocus={() => { if(secretKey === '********') setSecretKey('') }} className="w-full bg-surface text-on-surface border border-outline-variant rounded-lg p-sm font-data-mono text-data-mono focus:ring-2 focus:ring-primary" type="password" placeholder="********" />
                  </div>
                  <div className="space-y-base">
                    <label className="font-label-md text-on-surface-variant">Username</label>
                    <input value={username} onChange={e => setUsername(e.target.value)} className="w-full bg-surface text-on-surface border border-outline-variant rounded-lg p-sm font-body-md focus:ring-2 focus:ring-primary" type="text" placeholder="admin_pathao_hq" />
                  </div>
                  <div className="space-y-base">
                    <label className="font-label-md text-on-surface-variant">Password</label>
                    <input value={password} onChange={e => setPassword(e.target.value)} onFocus={() => { if(password === '********') setPassword('') }} className="w-full bg-surface text-on-surface border border-outline-variant rounded-lg p-sm font-body-md focus:ring-2 focus:ring-primary" type="password" placeholder="********" />
                  </div>
                  <div className="md:col-span-2 space-y-base">
                    <label className="font-label-md text-on-surface-variant">Store ID</label>
                    <input value={storeId} onChange={e => setStoreId(e.target.value)} className="w-full bg-surface text-on-surface border border-outline-variant rounded-lg p-sm font-body-md focus:ring-2 focus:ring-primary" placeholder="e.g. Dhaka_Central_01" type="text" />
                  </div>
                </div>
                <div className="flex justify-between items-center pt-md border-t border-outline-variant">
                  <Button 
                    variant="secondary"
                    size="md"
                    iconLeft="api"
                    onClick={handleTestAPI}
                    isLoading={isTesting}
                    loadingText="Testing..."
                  >
                    Test API
                  </Button>
                  <Button 
                    variant="primary"
                    size="md"
                    onClick={handleSaveCredentials}
                    isLoading={isSaving}
                    loadingText="Saving..."
                  >
                    Save Credentials
                  </Button>
                </div>
              </div>
            </div>
          </div>

          {/* Steadfast Courier & Operational Defaults Card */}
          <div className="bg-surface-container-lowest border border-outline-variant rounded-xl shadow-sm overflow-hidden">
            <div className="flex items-center justify-between bg-surface-container-low p-md border-b border-outline-variant">
              <div className="flex items-center gap-md">
                <div className="w-10 h-10 bg-surface rounded-lg flex items-center justify-center border border-outline-variant">
                  <span className="material-symbols-outlined text-blue-500">delivery_dining</span>
                </div>
                <div>
                  <h4 className="font-headline-md text-body-md font-bold text-on-surface">Steadfast Courier & Cost Defaults</h4>
                  <p className="text-xs text-on-surface-variant">Configure Steadfast API keys, default packaging cost, and SMS gateway (SQLite)</p>
                </div>
              </div>
              <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-blue-500/15 text-blue-500 uppercase">Steadfast + SMS</span>
            </div>
            <div className="p-lg space-y-md">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-md">
                <div>
                  <label className="font-label-md text-on-surface-variant text-xs">Steadfast API Key</label>
                  <input
                    value={steadfastApiKey}
                    onChange={(e) => setSteadfastApiKey(e.target.value)}
                    placeholder="Enter Steadfast Api-Key"
                    className="w-full mt-1 bg-surface text-on-surface border border-outline-variant rounded-lg p-sm font-data-mono text-sm"
                    type="text"
                  />
                </div>
                <div>
                  <label className="font-label-md text-on-surface-variant text-xs">Steadfast Secret Key</label>
                  <input
                    value={steadfastSecretKey}
                    onChange={(e) => setSteadfastSecretKey(e.target.value)}
                    placeholder="Enter Steadfast Secret-Key"
                    className="w-full mt-1 bg-surface text-on-surface border border-outline-variant rounded-lg p-sm font-data-mono text-sm"
                    type="password"
                  />
                </div>
                <div>
                  <label className="font-label-md text-on-surface-variant text-xs">Default Packaging Cost / Order (৳)</label>
                  <input
                    value={defaultPackagingCost}
                    onChange={(e) => setDefaultPackagingCost(e.target.value)}
                    className="w-full mt-1 bg-surface text-on-surface border border-outline-variant rounded-lg p-sm font-data-mono text-sm"
                    type="number"
                  />
                </div>
                <div>
                  <label className="font-label-md text-on-surface-variant text-xs">SMS Sender ID / Masking</label>
                  <input
                    value={smsSenderId}
                    onChange={(e) => setSmsSenderId(e.target.value)}
                    placeholder="e.g. SHAKHERHAT"
                    className="w-full mt-1 bg-surface text-on-surface border border-outline-variant rounded-lg p-sm text-sm"
                    type="text"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="font-label-md text-on-surface-variant text-xs">Bulk SMS Gateway Endpoint (Optional)</label>
                  <input
                    value={smsGatewayUrl}
                    onChange={(e) => setSmsGatewayUrl(e.target.value)}
                    placeholder="https://sms-gateway.example.com/api/send"
                    className="w-full mt-1 bg-surface text-on-surface border border-outline-variant rounded-lg p-sm font-data-mono text-sm"
                    type="text"
                  />
                </div>
              </div>
              <div className="flex justify-between items-center pt-md border-t border-outline-variant">
                <Button
                  variant="secondary"
                  size="sm"
                  iconLeft="api"
                  isLoading={isTestingSteadfast}
                  loadingText="Testing..."
                  onClick={handleTestSteadfast}
                >
                  Test Steadfast
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  iconLeft="save"
                  isLoading={isSavingSteadfast}
                  loadingText="Saving..."
                  onClick={handleSaveSteadfastDefaults}
                >
                  Save Defaults
                </Button>
              </div>
            </div>
          </div>

          {/* Appearance Section - Dual Theme (Light & Dark) Editor */}
          <div className="bg-surface-container-lowest border border-outline-variant rounded-xl shadow-sm overflow-hidden">
            <div className="flex items-center justify-between bg-surface-container-low p-md border-b border-outline-variant">
              <div className="flex items-center gap-md">
                <div className="w-10 h-10 bg-surface rounded-lg flex items-center justify-center border border-outline-variant">
                  <span className="material-symbols-outlined text-primary">palette</span>
                </div>
                <div>
                  <h4 className="font-headline-md text-body-md font-bold text-on-surface">Appearance & Themes</h4>
                  <p className="text-xs text-on-surface-variant">Customize Light and Dark mode color schemes with live preview</p>
                </div>
              </div>
              <span className="font-label-md px-sm py-[2px] rounded bg-primary/10 text-primary font-bold uppercase">
                {activeTab} Theme
              </span>
            </div>

            {/* Mode Tab Switcher */}
            <div className="flex border-b border-outline-variant bg-surface-container-low px-md pt-sm gap-sm">
              <button
                type="button"
                onClick={() => setActiveTab('light')}
                className={`flex items-center gap-2 px-md py-sm font-label-md rounded-t-lg transition-colors border-b-2 cursor-pointer ${
                  activeTab === 'light' 
                    ? 'border-primary text-primary bg-surface font-bold shadow-sm' 
                    : 'border-transparent text-on-surface-variant hover:text-on-surface'
                }`}
              >
                <span className="material-symbols-outlined text-[18px]">light_mode</span>
                Light Theme
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('dark')}
                className={`flex items-center gap-2 px-md py-sm font-label-md rounded-t-lg transition-colors border-b-2 cursor-pointer ${
                  activeTab === 'dark' 
                    ? 'border-primary text-primary bg-surface font-bold shadow-sm' 
                    : 'border-transparent text-on-surface-variant hover:text-on-surface'
                }`}
              >
                <span className="material-symbols-outlined text-[18px]">dark_mode</span>
                Dark Theme
              </button>
            </div>

            <div className="p-lg space-y-lg">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-md">
                {colorFields.map((field) => {
                  const currentValue = currentFormColors[field.key] || currentDefaults[field.key];
                  return (
                    <div key={field.key} className="space-y-xs">
                      <label className="font-label-md text-on-surface-variant flex items-center justify-between">
                        <span>{field.label}</span>
                        <span className="font-data-mono text-[11px] uppercase opacity-70">{currentValue}</span>
                      </label>
                      <div className="flex items-center gap-xs">
                        <div className="relative shrink-0">
                          <input
                            type="color"
                            value={currentValue}
                            onChange={(e) => handleColorChange(activeTab, field.key, e.target.value)}
                            className="w-10 h-10 rounded-lg cursor-pointer border border-outline-variant bg-transparent p-0 overflow-hidden"
                            title={`Pick ${field.label}`}
                          />
                        </div>
                        <input
                          type="text"
                          value={currentValue}
                          onChange={(e) => handleColorChange(activeTab, field.key, e.target.value)}
                          className="flex-1 bg-surface text-on-surface border border-outline-variant rounded-lg p-sm font-data-mono text-data-mono uppercase focus:ring-2 focus:ring-primary"
                          placeholder="#000000"
                        />
                        <div
                          className="w-8 h-8 rounded-lg border border-outline-variant shadow-inner shrink-0"
                          style={{ backgroundColor: currentValue }}
                          title="Live Swatch Preview"
                        />
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="flex justify-between items-center pt-md border-t border-outline-variant">
                <Button
                  type="button"
                  variant="secondary"
                  size="md"
                  iconLeft="restart_alt"
                  onClick={() => handleResetTheme(activeTab)}
                  isLoading={isResettingTheme}
                  loadingText="Resetting..."
                >
                  Reset {activeTab === 'light' ? 'Light' : 'Dark'} Theme
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  size="md"
                  onClick={() => handleSaveTheme(activeTab)}
                  isLoading={isSavingTheme}
                  loadingText="Saving Theme..."
                >
                  Save {activeTab === 'light' ? 'Light' : 'Dark'} Theme
                </Button>
              </div>
            </div>
          </div>

        </section>

        {/* Pathao Operational Logs Card */}
        <section className="lg:col-span-5 h-full flex flex-col">
          <div className="bg-surface-container-lowest border border-outline-variant rounded-xl shadow-sm flex flex-col flex-1 overflow-hidden max-h-[800px]">
            <div className="p-md border-b border-outline-variant flex items-center justify-between bg-surface-container-low">
              <h3 className="font-headline-md text-body-md font-bold flex items-center gap-sm text-on-surface">
                <span className="material-symbols-outlined text-primary">analytics</span>
                Pathao Api Operational
              </h3>
              <Button variant="ghost" size="sm" iconOnly iconLeft="refresh" onClick={fetchLogs} title="Refresh Logs" />
            </div>
            <div className="flex-1 overflow-y-auto custom-scrollbar p-lg space-y-xl relative">
              <div className="absolute left-lg top-lg bottom-lg w-px bg-outline-variant ml-[11px]"></div>
              
              {logs.length === 0 ? (
                <div className="text-center text-on-surface-variant py-xl relative z-10 bg-surface-container-lowest">
                  No logs found.
                </div>
              ) : logs.map((log, index) => (
                <div key={log.id || index} className="relative pl-xl">
                  <div className={`absolute left-0 top-1 w-6 h-6 rounded-full bg-surface border-2 flex items-center justify-center z-10 ${log.status === 'ERROR' ? 'border-error' : 'border-success'}`}>
                    <div className={`w-2 h-2 rounded-full ${log.status === 'ERROR' ? 'bg-error animate-pulse' : 'bg-success'}`}></div>
                  </div>
                  <div className="space-y-sm">
                    <div className="flex items-center justify-between">
                      <span className={`font-label-md px-sm py-[2px] rounded border ${log.status === 'ERROR' ? 'text-error bg-error-container/40 border-error/30' : 'text-success bg-success/10 dark:bg-success/20 border-success/20 dark:border-success/40'}`}>
                        {log.action}
                      </span>
                      <span className="font-data-mono text-xs text-on-surface-variant">
                        {new Date(log.created_at).toLocaleTimeString()}
                      </span>
                    </div>
                    <div className={`p-sm rounded-lg border overflow-x-auto ${log.status === 'ERROR' ? 'bg-error-container/20 border-error/20' : 'bg-surface-container-low border-outline-variant/50'}`}>
                      <p className={`text-xs font-body-md ${log.status === 'ERROR' ? 'text-error font-bold' : 'text-success font-bold'}`}>
                        {log.status === 'ERROR' ? 'Error' : 'Success'}
                      </p>
                      <pre className={`text-[10px] mt-xs whitespace-pre-wrap font-data-mono ${log.status === 'ERROR' ? 'text-on-error-container' : 'text-on-surface-variant'}`}>
                        {log.details}
                      </pre>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
