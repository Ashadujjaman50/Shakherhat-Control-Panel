import React, { useState, useEffect } from 'react';
import {
  useTheme, ThemeColors, DEFAULT_LIGHT_COLORS, DEFAULT_DARK_COLORS, Theme, ThemePreference, sanitizeThemeColors,
} from '../context/ThemeContext.js';
import Button from '../components/ui/Button.js';
import Icon from '../components/ui/Icon.js';
import {
  Badge, Card, CardHeader, EmptyState, Field, InlineAlert, PageHeader, SegmentedControl, Switch, Tabs, cx,
} from '../components/ui/primitives.js';
import { useFeedback } from '../components/ui/feedback.js';
import { MoneyField } from '../components/ui/inputs.js';

export default function Settings() {
  const {
    theme, preference, setPreference, lightColors, darkColors,
    saveThemeColors, resetThemeColors, previewThemeColors,
  } = useTheme();
  const { toast } = useFeedback();

  const [section, setSection] = useState<'integrations' | 'appearance' | 'activity'>('integrations');
  const [showCustomizer, setShowCustomizer] = useState(false);
  const [activeTab, setActiveTab] = useState<Theme>(theme || 'light');
  const [isSandbox, setIsSandbox] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isSavingTheme, setIsSavingTheme] = useState(false);
  const [isResettingTheme, setIsResettingTheme] = useState(false);
  
  const [clientId, setClientId] = useState('');
  const [secretKey, setSecretKey] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [storeId, setStoreId] = useState('');
  const [logs, setLogs] = useState<any[]>([]);

  // Steadfast, SMS & Operational Defaults UI State
  const [steadfastBaseUrl, setSteadfastBaseUrl] = useState('https://portal.packzy.com/api/v1');
  const [steadfastApiKey, setSteadfastApiKey] = useState('');
  const [steadfastSecretKey, setSteadfastSecretKey] = useState('');
  const [defaultPackagingCost, setDefaultPackagingCost] = useState('15');
  const [smsGatewayUrl, setSmsGatewayUrl] = useState('');
  const [smsApiKey, setSmsApiKey] = useState('');
  const [smsSenderId, setSmsSenderId] = useState('');
  const [isSavingSteadfast, setIsSavingSteadfast] = useState(false);
  const [isSavingSms, setIsSavingSms] = useState(false);
  const [isSavingDefaults, setIsSavingDefaults] = useState(false);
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

  const showToast = (msg: string) => toast(msg);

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
          setSteadfastBaseUrl(data.steadfast?.base_url || 'https://portal.packzy.com/api/v1');
          setSteadfastApiKey(data.steadfast?.api_key || '');
          setSteadfastSecretKey(data.steadfast?.has_secret ? '********' : '');
          setDefaultPackagingCost(String(data.defaults?.default_packaging_cost ?? 15));
          setSmsGatewayUrl(data.defaults?.sms_gateway_url || 'https://api.shakherhat.com');
          setSmsApiKey(data.defaults?.has_sms_api_key ? '********' : '');
          setSmsSenderId(data.defaults?.sms_sender_id || '');
        }
      })
      .catch(() => {});

    fetchLogs();
  }, []);

  const saveConfigSection = async (
    payload: Record<string, any>,
    setLoadingFlag: (v: boolean) => void,
    successMessage: string
  ) => {
    setLoadingFlag(true);
    try {
      const res = await fetch('/api/settings/steadfast', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save');
      showToast(successMessage);
      fetchLogs();
    } catch (e: any) {
      showToast('Error: ' + e.message);
    } finally {
      setLoadingFlag(false);
    }
  };

  const handleSaveSteadfast = () =>
    saveConfigSection(
      { base_url: steadfastBaseUrl, api_key: steadfastApiKey, secret_key: steadfastSecretKey },
      setIsSavingSteadfast,
      'Steadfast API credentials saved to .env.'
    );

  const handleSaveSms = () =>
    saveConfigSection(
      { sms_gateway_url: smsGatewayUrl, sms_api_key: smsApiKey, sms_sender_id: smsSenderId },
      setIsSavingSms,
      'SMS Gateway API credentials saved to .env.'
    );

  const handleSaveDefaults = () =>
    saveConfigSection(
      { default_packaging_cost: Number(defaultPackagingCost) || 15 },
      setIsSavingDefaults,
      'Operational packaging defaults saved.'
    );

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

  const isCustomized = colorFields.some(
    (f) => (currentFormColors[f.key] || '').toLowerCase() !== currentDefaults[f.key].toLowerCase()
  );

  const THEME_CHOICES: { key: ThemePreference; label: string; hint: string; icon: string }[] = [
    { key: 'light', label: 'Light', hint: 'Soft lavender canvas, white cards', icon: 'light_mode' },
    { key: 'dark', label: 'Dark', hint: 'Deep plum surfaces, easy at night', icon: 'dark_mode' },
    { key: 'system', label: 'System', hint: 'Follows your device setting', icon: 'system_mode' },
  ];

  const credentialInput = (
    id: string,
    label: string,
    value: string,
    onChange: (v: string) => void,
    opts: { type?: string; placeholder?: string; mono?: boolean; onFocus?: () => void; className?: string; autoComplete?: string } = {}
  ) => (
    <Field label={label} htmlFor={id} className={opts.className}>
      <input
        id={id}
        type={opts.type || 'text'}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onFocus={opts.onFocus}
        placeholder={opts.placeholder}
        autoComplete={opts.autoComplete || 'off'}
        className={cx('ui-input', opts.mono && 'ui-kbd-id')}
      />
    </Field>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Settings"
        description="Courier integrations, operational defaults, appearance and API activity."
      />

      <div className="border-b border-outline-variant">
        <Tabs
          value={section}
          onChange={setSection}
          tabs={[
            { key: 'integrations', label: 'Integrations', icon: 'api' },
            { key: 'appearance', label: 'Appearance', icon: 'palette' },
            { key: 'activity', label: 'API activity', icon: 'analytics', count: logs.length },
          ] as const}
        />
      </div>

      {/* ---------------- Integrations ---------------- */}
      {section === 'integrations' && (
        <div className="space-y-8">
          {/* Category 1: Courier APIs */}
          <section className="space-y-4">
            <div className="flex items-center justify-between border-b border-outline-variant pb-2">
              <div>
                <h2 className="text-base font-bold text-on-surface">Courier APIs</h2>
                <p className="text-xs text-on-surface-variant">Configure Pathao and Steadfast delivery credentials independently.</p>
              </div>
              <Badge tone="primary">2 Couriers</Badge>
            </div>

            <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
              <Card>
                <CardHeader
                  icon="local_shipping"
                  title="Pathao Courier API"
                  description="Stored in .env (Production / Sandbox)"
                  actions={
                    <div className="flex items-center gap-2.5 text-[13px]">
                      <span className={cx(!isSandbox ? 'font-semibold text-on-surface' : 'text-on-surface-variant')}>Production</span>
                      <Switch checked={isSandbox} onChange={() => handleSandboxToggle()} label="Use Pathao sandbox" />
                      <span className={cx(isSandbox ? 'font-semibold text-on-surface' : 'text-on-surface-variant')}>Sandbox</span>
                    </div>
                  }
                />
                <div className="space-y-5 p-5">
                  {isSandbox && <InlineAlert tone="warning">Sandbox mode — bookings will not reach real riders.</InlineAlert>}
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    {credentialInput('p-client', 'Client ID', clientId, setClientId, { placeholder: 'P_2938481', mono: true })}
                    {credentialInput('p-secret', 'Secret key', secretKey, setSecretKey, {
                      type: 'password',
                      placeholder: '••••••••',
                      mono: true,
                      autoComplete: 'new-password',
                      onFocus: () => {
                        if (secretKey === '********') setSecretKey('');
                      },
                    })}
                    {credentialInput('p-user', 'Username', username, setUsername, { placeholder: 'admin_pathao_hq' })}
                    {credentialInput('p-pass', 'Password', password, setPassword, {
                      type: 'password',
                      placeholder: '••••••••',
                      autoComplete: 'new-password',
                      onFocus: () => {
                        if (password === '********') setPassword('');
                      },
                    })}
                    {credentialInput('p-store', 'Store ID', storeId, setStoreId, { placeholder: 'e.g. Dhaka_Central_01', className: 'md:col-span-2' })}
                  </div>
                  <div className="flex flex-col-reverse gap-2 border-t border-outline-variant pt-4 sm:flex-row sm:justify-between">
                    <Button variant="outline" iconLeft="api" onClick={handleTestAPI} isLoading={isTesting} loadingText="Testing…">
                      Test Pathao
                    </Button>
                    <Button variant="primary" iconLeft="save" onClick={handleSaveCredentials} isLoading={isSaving} loadingText="Saving…">
                      Save Pathao API
                    </Button>
                  </div>
                </div>
              </Card>

              <Card>
                <CardHeader
                  icon="delivery_dining"
                  title="Steadfast Courier API"
                  description="Stored in .env (Packzy Portal v1)"
                />
                <div className="space-y-5 p-5">
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    {credentialInput('s-url', 'Base URL', steadfastBaseUrl, setSteadfastBaseUrl, {
                      placeholder: 'https://portal.packzy.com/api/v1',
                      mono: true,
                      className: 'md:col-span-2',
                    })}
                    {credentialInput('s-key', 'API key', steadfastApiKey, setSteadfastApiKey, {
                      placeholder: 'Api-Key',
                      mono: true,
                      className: 'md:col-span-2',
                    })}
                    {credentialInput('s-secret', 'Secret key', steadfastSecretKey, setSteadfastSecretKey, {
                      type: 'password',
                      placeholder: 'Secret-Key',
                      mono: true,
                      autoComplete: 'new-password',
                      className: 'md:col-span-2',
                      onFocus: () => {
                        if (steadfastSecretKey === '********') setSteadfastSecretKey('');
                      },
                    })}
                  </div>
                  <div className="flex flex-col-reverse gap-2 border-t border-outline-variant pt-4 sm:flex-row sm:justify-between">
                    <Button variant="outline" iconLeft="api" isLoading={isTestingSteadfast} loadingText="Testing…" onClick={handleTestSteadfast}>
                      Test Steadfast
                    </Button>
                    <Button variant="primary" iconLeft="save" isLoading={isSavingSteadfast} loadingText="Saving…" onClick={handleSaveSteadfast}>
                      Save Steadfast API
                    </Button>
                  </div>
                </div>
              </Card>
            </div>
          </section>

          {/* Category 2: Messaging & SMS API + Operational Defaults */}
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
            <section className="space-y-4">
              <div className="flex items-center justify-between border-b border-outline-variant pb-2">
                <div>
                  <h2 className="text-base font-bold text-on-surface">SMS Gateway API</h2>
                  <p className="text-xs text-on-surface-variant">Used by Customers & SMS campaigns (`/sms/sendSms`).</p>
                </div>
                <Badge tone="info">SMS</Badge>
              </div>

              <Card>
                <CardHeader
                  icon="sms"
                  title="Shakherhat SMS Gateway"
                  description="Stored in .env (`SMS_GATEWAY_URL`, `SMS_API_KEY`)"
                />
                <div className="space-y-5 p-5">
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    {credentialInput('s-gw', 'SMS gateway base URL', smsGatewayUrl, setSmsGatewayUrl, {
                      placeholder: 'https://api.shakherhat.com',
                      mono: true,
                      className: 'md:col-span-2',
                    })}
                    {credentialInput('s-sms-key', 'API key (X-API-KEY)', smsApiKey, setSmsApiKey, {
                      type: 'password',
                      placeholder: 'sk_live_...',
                      mono: true,
                      autoComplete: 'new-password',
                      onFocus: () => {
                        if (smsApiKey === '********') setSmsApiKey('');
                      },
                    })}
                    {credentialInput('s-sender', 'Sender ID / masking', smsSenderId, setSmsSenderId, {
                      placeholder: 'e.g. SHAKHERHAT',
                    })}
                  </div>
                  <div className="flex justify-end border-t border-outline-variant pt-4">
                    <Button variant="primary" iconLeft="save" isLoading={isSavingSms} loadingText="Saving…" onClick={handleSaveSms}>
                      Save SMS API
                    </Button>
                  </div>
                </div>
              </Card>
            </section>

            <section className="space-y-4">
              <div className="flex items-center justify-between border-b border-outline-variant pb-2">
                <div>
                  <h2 className="text-base font-bold text-on-surface">Operational Defaults</h2>
                  <p className="text-xs text-on-surface-variant">Accounting & per-order cost defaults stored in SQLite.</p>
                </div>
                <Badge tone="neutral">Accounting</Badge>
              </div>

              <Card>
                <CardHeader
                  icon="inventory_2"
                  title="Packaging & Order Costs"
                  description="Applied automatically in Accounts & P&L calculations"
                />
                <div className="space-y-5 p-5">
                  <MoneyField
                    id="s-pack"
                    label="Default packaging cost per order"
                    value={defaultPackagingCost}
                    onChange={setDefaultPackagingCost}
                  />
                  <div className="flex justify-end border-t border-outline-variant pt-4">
                    <Button variant="primary" iconLeft="save" isLoading={isSavingDefaults} loadingText="Saving…" onClick={handleSaveDefaults}>
                      Save defaults
                    </Button>
                  </div>
                </div>
              </Card>
            </section>
          </div>
        </div>
      )}

      {/* ---------------- Appearance ---------------- */}
      {section === 'appearance' && (
        <div className="space-y-6">
          <Card>
            <CardHeader icon="palette" title="Theme" description="Saved on this device and applied instantly." />
            <div role="radiogroup" aria-label="Theme" className="grid grid-cols-1 gap-4 p-5 sm:grid-cols-3">
              {THEME_CHOICES.map((c) => {
                const active = preference === c.key;
                return (
                  <button
                    key={c.key}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => setPreference(c.key)}
                    className={cx(
                      'group rounded-2xl border p-2 text-left transition-[border-color,box-shadow] duration-150',
                      active ? 'border-primary ring-2 ring-primary/25' : 'border-outline-variant hover:border-outline'
                    )}
                  >
                    <ThemePreview kind={c.key} />
                    <div className="flex items-start justify-between gap-3 px-2 pb-1.5 pt-3">
                      <div>
                        <p className="flex items-center gap-2 text-sm font-semibold text-on-surface">
                          <Icon name={c.icon} size={15} className="text-on-surface-variant" />
                          {c.label}
                        </p>
                        <p className="mt-0.5 text-xs text-on-surface-variant">{c.hint}</p>
                      </div>
                      <span
                        aria-hidden="true"
                        className={cx(
                          'mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border',
                          active ? 'border-brand bg-brand text-on-brand' : 'border-outline'
                        )}
                      >
                        {active && <Icon name="check" size={12} strokeWidth={3} />}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </Card>

          <Card>
            <button
              type="button"
              onClick={() => setShowCustomizer((v) => !v)}
              aria-expanded={showCustomizer}
              className="flex w-full items-center justify-between gap-3 px-5 py-4 text-left"
            >
              <span className="flex items-center gap-3">
                <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary-soft text-primary">
                  <Icon name="palette" size={18} />
                </span>
                <span>
                  <span className="block text-[15px] font-semibold text-on-surface">Advanced: custom colors</span>
                  <span className="block text-[13px] text-on-surface-variant">
                    Override individual tokens. The Shakherhat brand palette is the default.
                  </span>
                </span>
              </span>
              <Icon name="chevron_down" size={18} className={cx('text-on-surface-variant transition-transform', showCustomizer && 'rotate-180')} />
            </button>

            {showCustomizer && (
              <div className="border-t border-outline-variant">
                <div className="flex flex-col gap-3 px-5 pt-4 sm:flex-row sm:items-center sm:justify-between">
                  <SegmentedControl
                    ariaLabel="Theme to customize"
                    value={activeTab}
                    onChange={setActiveTab}
                    options={[
                      { key: 'light', label: 'Light theme', icon: 'light_mode' },
                      { key: 'dark', label: 'Dark theme', icon: 'dark_mode' },
                    ] as const}
                  />
                  {isCustomized ? <Badge tone="accent" dot>Customized</Badge> : <Badge tone="primary" dot>Brand default</Badge>}
                </div>
                {activeTab !== theme && (
                  <div className="px-5 pt-4">
                    <InlineAlert tone="info">
                      Live preview shows when the {activeTab} theme is active. Switch the theme above to preview these colors.
                    </InlineAlert>
                  </div>
                )}
                <div className="grid grid-cols-1 gap-x-5 gap-y-4 p-5 sm:grid-cols-2 xl:grid-cols-3">
                  {colorFields.map((field) => {
                    const currentValue = currentFormColors[field.key] || currentDefaults[field.key];
                    const changed = currentValue.toLowerCase() !== currentDefaults[field.key].toLowerCase();
                    return (
                      <div key={field.key}>
                        <label className="ui-label flex items-center justify-between" htmlFor={`clr-${field.key}`}>
                          <span>{field.label}</span>
                          {changed && <span className="text-[11px] font-semibold text-accent-fg">edited</span>}
                        </label>
                        <div className="flex items-center gap-2">
                          <input
                            type="color"
                            value={/^#([A-Fa-f0-9]{6})$/.test(currentValue) ? currentValue : currentDefaults[field.key]}
                            onChange={(e) => handleColorChange(activeTab, field.key, e.target.value)}
                            aria-label={`Pick ${field.label}`}
                            className="h-10 w-10 shrink-0 cursor-pointer overflow-hidden rounded-lg border border-outline bg-transparent p-0.5"
                          />
                          <input
                            id={`clr-${field.key}`}
                            type="text"
                            value={currentValue}
                            onChange={(e) => handleColorChange(activeTab, field.key, e.target.value)}
                            className="ui-input ui-kbd-id uppercase"
                            placeholder="#000000"
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
                <div className="flex flex-col-reverse gap-2 border-t border-outline-variant bg-surface-container-low px-5 py-3.5 sm:flex-row sm:justify-between">
                  <Button variant="outline" iconLeft="restart_alt" onClick={() => handleResetTheme(activeTab)} isLoading={isResettingTheme} loadingText="Resetting…">
                    Reset to brand defaults
                  </Button>
                  <Button variant="primary" iconLeft="save" onClick={() => handleSaveTheme(activeTab)} isLoading={isSavingTheme} loadingText="Saving…">
                    Save {activeTab} theme
                  </Button>
                </div>
              </div>
            )}
          </Card>
        </div>
      )}

      {/* ---------------- Activity log ---------------- */}
      {section === 'activity' && (
        <Card>
          <CardHeader
            icon="analytics"
            title="Courier API activity"
            description="Most recent Pathao & Steadfast calls and settings changes"
            actions={
              <Button variant="outline" size="sm" iconLeft="refresh" onClick={fetchLogs}>
                Refresh
              </Button>
            }
          />
          {logs.length === 0 ? (
            <EmptyState icon="analytics" title="No activity yet" description="Test a connection or save credentials to see entries here." />
          ) : (
            <ol className="custom-scrollbar max-h-[70vh] overflow-y-auto p-5">
              {logs.map((log, index) => {
                const isError = log.status === 'ERROR';
                return (
                  <li key={log.id || index} className="relative flex gap-4 pb-6 last:pb-0">
                    {index < logs.length - 1 && <span aria-hidden="true" className="absolute left-[11px] top-7 bottom-0 w-px bg-outline-variant" />}
                    <span
                      className={cx(
                        'relative z-10 mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full',
                        isError ? 'bg-error/12 text-error' : 'bg-success/12 text-success'
                      )}
                    >
                      <Icon name={isError ? 'error' : 'check'} size={13} strokeWidth={2.5} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="flex items-center gap-2 text-[13px] font-semibold text-on-surface">
                          {humanizeAction(log.action)}
                          <Badge tone={isError ? 'error' : 'success'}>{isError ? 'Error' : 'Success'}</Badge>
                        </p>
                        <time className="text-xs tabular-nums text-on-surface-variant" dateTime={log.created_at}>
                          {parseSqliteDate(log.created_at).toLocaleString()}
                        </time>
                      </div>
                      {log.details && (
                        <pre className="custom-scrollbar mt-2 max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-surface-container-low p-3 font-mono text-[11.5px] leading-relaxed text-on-surface-variant">
                          {log.details}
                        </pre>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </Card>
      )}
    </div>
  );
}

/** Miniature UI used in the theme picker. */
function ThemePreview({ kind }: { kind: ThemePreference }) {
  const light = (
    <div className="flex h-full w-full gap-1.5 bg-[#F7F5FA] p-2">
      <div className="w-1/4 space-y-1 rounded-md bg-white p-1.5 ring-1 ring-[#E8E2ED]">
        <div className="h-1.5 w-full rounded-full bg-[#6F3E9E]" />
        <div className="h-1.5 w-3/4 rounded-full bg-[#E9E2F0]" />
        <div className="h-1.5 w-2/3 rounded-full bg-[#E9E2F0]" />
      </div>
      <div className="flex-1 space-y-1.5">
        <div className="flex gap-1.5">
          <div className="h-6 flex-1 rounded-md bg-white ring-1 ring-[#E8E2ED]" />
          <div className="h-6 flex-1 rounded-md bg-white ring-1 ring-[#E8E2ED]" />
        </div>
        <div className="flex h-10 items-end gap-1 rounded-md bg-white p-1.5 ring-1 ring-[#E8E2ED]">
          {[40, 70, 55, 90, 65].map((h, i) => (
            <span key={i} className="flex-1 rounded-t-sm bg-[#6F3E9E]" style={{ height: `${h}%` }} />
          ))}
        </div>
        <div className="ml-auto h-2.5 w-10 rounded-full bg-[#FF6B0B]" />
      </div>
    </div>
  );
  const dark = (
    <div className="flex h-full w-full gap-1.5 bg-[#17141C] p-2">
      <div className="w-1/4 space-y-1 rounded-md bg-[#211D27] p-1.5 ring-1 ring-[#39313F]">
        <div className="h-1.5 w-full rounded-full bg-[#C7A4EA]" />
        <div className="h-1.5 w-3/4 rounded-full bg-[#352640]" />
        <div className="h-1.5 w-2/3 rounded-full bg-[#352640]" />
      </div>
      <div className="flex-1 space-y-1.5">
        <div className="flex gap-1.5">
          <div className="h-6 flex-1 rounded-md bg-[#211D27] ring-1 ring-[#39313F]" />
          <div className="h-6 flex-1 rounded-md bg-[#211D27] ring-1 ring-[#39313F]" />
        </div>
        <div className="flex h-10 items-end gap-1 rounded-md bg-[#211D27] p-1.5 ring-1 ring-[#39313F]">
          {[40, 70, 55, 90, 65].map((h, i) => (
            <span key={i} className="flex-1 rounded-t-sm bg-[#7C49AE]" style={{ height: `${h}%` }} />
          ))}
        </div>
        <div className="ml-auto h-2.5 w-10 rounded-full bg-[#FF6B0B]" />
      </div>
    </div>
  );
  return (
    <div aria-hidden="true" className="relative h-24 overflow-hidden rounded-xl ring-1 ring-outline-variant">
      {kind === 'light' && light}
      {kind === 'dark' && dark}
      {kind === 'system' && (
        <>
          {light}
          <div className="absolute inset-0" style={{ clipPath: 'polygon(55% 0, 100% 0, 100% 100%, 45% 100%)' }}>
            {dark}
          </div>
        </>
      )}
    </div>
  );
}

/** "SAVE_STEADFAST_DEFAULTS" → "Save steadfast defaults" */
function humanizeAction(action: string) {
  const s = String(action || '').replace(/_/g, ' ').toLowerCase().trim();
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : 'Activity';
}

/** SQLite CURRENT_TIMESTAMP is UTC without a zone marker; mark it as UTC so local time is correct. */
function parseSqliteDate(value: string) {
  if (!value) return new Date(NaN);
  const hasZone = /[zZ]|[+-]\d{2}:?\d{2}$/.test(value);
  return new Date(hasZone ? value : `${value.replace(' ', 'T')}Z`);
}
