import React, { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';

/** Resolved, painted theme. */
export type Theme = 'light' | 'dark';
/** What the user picked. "system" follows the OS setting. */
export type ThemePreference = 'light' | 'dark' | 'system';

export interface ThemeColors {
  primary_color: string;
  secondary_color: string;
  sidebar_color: string;
  header_color: string;
  background_color: string;
  surface_color: string;
  card_border_color: string;
  sidebar_border_color: string;
  header_border_color: string;
  text_color: string;
  success_color: string;
  warning_color: string;
  danger_color: string;
  info_color: string;
}

export type LightThemeColors = ThemeColors;

/* Shakherhat brand defaults — mirror the tokens in src/index.css */
export const DEFAULT_LIGHT_COLORS: ThemeColors = {
  primary_color: '#6F3E9E',
  secondary_color: '#FF6B0B',
  sidebar_color: '#FFFFFF',
  header_color: '#FFFFFF',
  background_color: '#F7F5FA',
  surface_color: '#FFFFFF',
  card_border_color: '#E8E2ED',
  sidebar_border_color: '#E8E2ED',
  header_border_color: '#E8E2ED',
  text_color: '#211A27',
  success_color: '#15803D',
  warning_color: '#B45309',
  danger_color: '#DC2626',
  info_color: '#2563EB',
};

export const DEFAULT_DARK_COLORS: ThemeColors = {
  primary_color: '#7C49AE',
  secondary_color: '#FF6B0B',
  sidebar_color: '#1B1820',
  header_color: '#17141C',
  background_color: '#17141C',
  surface_color: '#211D27',
  card_border_color: '#39313F',
  sidebar_border_color: '#39313F',
  header_border_color: '#39313F',
  text_color: '#F7F4FA',
  success_color: '#4ADE80',
  warning_color: '#FBBF24',
  danger_color: '#F87171',
  info_color: '#60A5FA',
};

export const DESIGN_DARK_COLORS = DEFAULT_DARK_COLORS;

const STORAGE = {
  preference: 'theme',
  light: 'light_theme_colors',
  dark: 'dark_theme_colors',
  version: 'sh_theme_version',
};
/** Bumped when the brand design system changed; older custom palettes are discarded once. */
const THEME_VERSION = '2';

export function sanitizeThemeColors(parsed: any, defaults: ThemeColors): ThemeColors {
  if (!parsed || typeof parsed !== 'object') return { ...defaults };
  const borderFallback = parsed.card_border_color || parsed.border_color || defaults.card_border_color;
  return {
    primary_color: parsed.primary_color || defaults.primary_color,
    secondary_color: parsed.secondary_color || defaults.secondary_color,
    sidebar_color: parsed.sidebar_color || defaults.sidebar_color,
    header_color: parsed.header_color || defaults.header_color,
    background_color: parsed.background_color || defaults.background_color,
    surface_color: parsed.surface_color || defaults.surface_color,
    card_border_color: parsed.card_border_color || borderFallback,
    sidebar_border_color: parsed.sidebar_border_color || borderFallback,
    header_border_color: parsed.header_border_color || borderFallback,
    text_color: parsed.text_color || defaults.text_color,
    success_color: parsed.success_color || defaults.success_color,
    warning_color: parsed.warning_color || defaults.warning_color,
    danger_color: parsed.danger_color || defaults.danger_color,
    info_color: parsed.info_color || defaults.info_color,
  };
}

export function getContrastTextColor(hexColor: string): string {
  if (!hexColor || !/^#([A-Fa-f0-9]{6}|[A-Fa-f0-9]{3})$/i.test(hexColor)) return '#ffffff';
  let hex = hexColor.replace('#', '');
  if (hex.length === 3) hex = hex.split('').map((c) => c + c).join('');
  // WCAG relative luminance: pick whichever ink gives the higher contrast ratio.
  const lin = (i: number) => {
    const v = parseInt(hex.substring(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  const L = 0.2126 * lin(0) + 0.7152 * lin(2) + 0.0722 * lin(4);
  const darkInk = 0.0123; // luminance of #211A27
  const contrastWhite = 1.05 / (L + 0.05);
  const contrastDark = (L + 0.05) / (darkInk + 0.05);
  return contrastDark > contrastWhite ? '#211A27' : '#ffffff';
}

/**
 * Which CSS tokens each customizable color drives. A field is only written
 * to the document when it differs from the brand default, so an untouched
 * theme always renders from the full design-system tokens in index.css.
 */
const FIELD_TOKENS: Record<keyof ThemeColors, string[]> = {
  primary_color: ['--color-brand', '--color-brand-hover', '--color-primary'],
  secondary_color: ['--color-accent', '--color-accent-hover'],
  sidebar_color: ['--color-sidebar'],
  header_color: ['--color-header'],
  background_color: ['--color-background'],
  surface_color: ['--color-surface', '--color-surface-container-lowest', '--color-surface-raised'],
  card_border_color: ['--color-outline-variant'],
  sidebar_border_color: ['--sidebar-border-color'],
  header_border_color: ['--header-border-color'],
  text_color: ['--color-on-surface', '--color-on-background'],
  success_color: ['--color-success'],
  warning_color: ['--color-warning'],
  danger_color: ['--color-error'],
  info_color: ['--color-info'],
};

const ALL_TOKENS = Array.from(
  new Set([...Object.values(FIELD_TOKENS).flat(), '--color-on-brand', '--color-on-accent'])
);

export function clearCssVariables() {
  const root = document.documentElement;
  ALL_TOKENS.forEach((p) => root.style.removeProperty(p));
}

export function applyCssVariables(colors: ThemeColors, mode: Theme = 'light') {
  const defaults = mode === 'dark' ? DEFAULT_DARK_COLORS : DEFAULT_LIGHT_COLORS;
  const root = document.documentElement;
  clearCssVariables();
  (Object.keys(FIELD_TOKENS) as (keyof ThemeColors)[]).forEach((key) => {
    const value = colors[key];
    if (!value || value.toLowerCase() === defaults[key].toLowerCase()) return;
    FIELD_TOKENS[key].forEach((token) => root.style.setProperty(token, value));
    if (key === 'primary_color') root.style.setProperty('--color-on-brand', getContrastTextColor(value));
    if (key === 'secondary_color') root.style.setProperty('--color-on-accent', getContrastTextColor(value));
  });
}

function readPreference(): ThemePreference {
  try {
    const v = localStorage.getItem(STORAGE.preference);
    if (v === 'light' || v === 'dark' || v === 'system') return v;
  } catch {}
  return 'system';
}

function systemTheme(): Theme {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function readColors(key: string, defaults: ThemeColors): ThemeColors {
  try {
    if (localStorage.getItem(STORAGE.version) !== THEME_VERSION) return defaults;
    const cached = localStorage.getItem(key);
    if (cached) return sanitizeThemeColors(JSON.parse(cached), defaults);
  } catch {}
  return defaults;
}

/**
 * One-time migration from the previous (green) design: stale custom palettes are
 * discarded locally and on the server so the Shakherhat brand tokens apply.
 * Shared promise so StrictMode's double effect run cannot race the reset.
 */
let migration: Promise<boolean> | null = null;
function migrateOnce(): Promise<boolean> {
  if (migration) return migration;
  try {
    if (localStorage.getItem(STORAGE.version) === THEME_VERSION) {
      migration = Promise.resolve(true);
      return migration;
    }
    localStorage.removeItem(STORAGE.light);
    localStorage.removeItem(STORAGE.dark);
  } catch {}
  migration = fetch('/api/settings/theme/reset', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  })
    .then((res) => {
      if (res.ok) localStorage.setItem(STORAGE.version, THEME_VERSION);
      return res.ok;
    })
    .catch(() => false);
  return migration;
}

interface ThemeContextType {
  /** Resolved theme currently painted. */
  theme: Theme;
  /** User preference (light / dark / system). */
  preference: ThemePreference;
  setPreference: (p: ThemePreference) => void;
  toggleTheme: () => void;
  isLoading: boolean;
  lightColors: ThemeColors;
  darkColors: ThemeColors;
  saveThemeColors: (mode: Theme, colors: ThemeColors) => Promise<boolean>;
  resetThemeColors: (mode: Theme) => Promise<boolean>;
  previewThemeColors: (mode: Theme, colors: ThemeColors) => void;
  saveLightColors?: (colors: ThemeColors) => Promise<boolean>;
  resetLightColors?: () => Promise<boolean>;
  previewLightColors?: (colors: ThemeColors) => void;
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [preference, setPreferenceState] = useState<ThemePreference>(readPreference);
  const [systemPref, setSystemPref] = useState<Theme>(systemTheme);
  const theme: Theme = preference === 'system' ? systemPref : preference;

  const [lightColors, setLightColors] = useState<ThemeColors>(() => readColors(STORAGE.light, DEFAULT_LIGHT_COLORS));
  const [darkColors, setDarkColors] = useState<ThemeColors>(() => readColors(STORAGE.dark, DEFAULT_DARK_COLORS));
  const [isLoading, setIsLoading] = useState(true);
  const firstPaint = useRef(true);

  // Follow OS changes while in "system" mode
  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    if (!mq) return;
    const onChange = () => setSystemPref(mq.matches ? 'dark' : 'light');
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  // Paint: dark class, color-scheme meta, custom overrides; animate only after first paint
  useEffect(() => {
    const root = document.documentElement;
    if (!firstPaint.current) {
      root.classList.add('theme-transition');
      window.setTimeout(() => root.classList.remove('theme-transition'), 260);
    }
    firstPaint.current = false;
    root.classList.toggle('dark', theme === 'dark');
    applyCssVariables(theme === 'dark' ? darkColors : lightColors, theme);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'dark' ? '#17141C' : '#F7F5FA');
  }, [theme, lightColors, darkColors]);

  // Initial sync with server-stored settings (SQLite)
  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      try {
        const migrated = await migrateOnce();

        const response = await fetch('/api/settings/theme');
        const data = await response.json();
        if (cancelled || !data?.success) return;
        if (!migrated) {
          // Server still holds the pre-redesign palette; keep brand tokens for now.
          data.light_colors = null;
          data.dark_colors = null;
        }

        if (data.light_colors) {
          const serverLight = sanitizeThemeColors(data.light_colors, DEFAULT_LIGHT_COLORS);
          setLightColors(serverLight);
          localStorage.setItem(STORAGE.light, JSON.stringify(serverLight));
        }
        if (data.dark_colors) {
          const serverDark = sanitizeThemeColors(data.dark_colors, DEFAULT_DARK_COLORS);
          setDarkColors(serverDark);
          localStorage.setItem(STORAGE.dark, JSON.stringify(serverDark));
        }
      } catch (error) {
        console.error('Failed to fetch theme:', error);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };
    run();
    return () => {
      cancelled = true;
    };
  }, []);

  const setPreference = useCallback((p: ThemePreference) => {
    setPreferenceState(p);
    try {
      localStorage.setItem(STORAGE.preference, p);
    } catch {}
    if (p === 'light' || p === 'dark') {
      fetch('/api/settings/theme', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ theme: p }),
      }).catch(() => {});
    }
  }, []);

  const toggleTheme = useCallback(() => {
    setPreference(theme === 'dark' ? 'light' : 'dark');
  }, [theme, setPreference]);

  const previewThemeColors = useCallback(
    (mode: Theme, colors: ThemeColors) => {
      const sanitized = sanitizeThemeColors(colors, mode === 'light' ? DEFAULT_LIGHT_COLORS : DEFAULT_DARK_COLORS);
      if (mode === theme) applyCssVariables(sanitized, mode);
    },
    [theme]
  );

  const saveThemeColors = async (mode: Theme, newColors: ThemeColors): Promise<boolean> => {
    const defaults = mode === 'light' ? DEFAULT_LIGHT_COLORS : DEFAULT_DARK_COLORS;
    const sanitizedNew = sanitizeThemeColors(newColors, defaults);
    if (mode === 'light') setLightColors(sanitizedNew);
    else setDarkColors(sanitizedNew);
    localStorage.setItem(mode === 'light' ? STORAGE.light : STORAGE.dark, JSON.stringify(sanitizedNew));

    try {
      const response = await fetch('/api/settings/theme', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode, colors: sanitizedNew }),
      });
      if (!response.ok) return false;
      const data = await response.json();
      const saved = mode === 'light' ? data.light_colors : data.dark_colors;
      if (data.success && saved) {
        const clean = sanitizeThemeColors(saved, defaults);
        if (mode === 'light') setLightColors(clean);
        else setDarkColors(clean);
        localStorage.setItem(mode === 'light' ? STORAGE.light : STORAGE.dark, JSON.stringify(clean));
      }
      return true;
    } catch (error) {
      console.error(`Failed to save ${mode} theme colors:`, error);
      return false;
    }
  };

  const resetThemeColors = async (mode: Theme): Promise<boolean> => {
    const defaults = mode === 'light' ? DEFAULT_LIGHT_COLORS : DEFAULT_DARK_COLORS;
    if (mode === 'light') setLightColors(defaults);
    else setDarkColors(defaults);
    localStorage.setItem(mode === 'light' ? STORAGE.light : STORAGE.dark, JSON.stringify(defaults));
    try {
      const res = await fetch('/api/settings/theme/reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetTheme: mode }),
      });
      return res.ok;
    } catch (error) {
      console.error(`Failed to reset ${mode} theme colors:`, error);
      return false;
    }
  };

  return (
    <ThemeContext.Provider
      value={{
        theme,
        preference,
        setPreference,
        toggleTheme,
        isLoading,
        lightColors,
        darkColors,
        saveThemeColors,
        resetThemeColors,
        previewThemeColors,
        saveLightColors: (colors) => saveThemeColors('light', colors),
        resetLightColors: () => resetThemeColors('light'),
        previewLightColors: (colors) => previewThemeColors('light', colors),
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (context === undefined) throw new Error('useTheme must be used within a ThemeProvider');
  return context;
}
