import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';

export type Theme = 'light' | 'dark';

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

export const DEFAULT_LIGHT_COLORS: ThemeColors = {
  primary_color: '#15803c',
  secondary_color: '#475569',
  sidebar_color: '#ffffff',
  header_color: '#ffffff',
  background_color: '#f8fafc',
  surface_color: '#ffffff',
  card_border_color: '#cbd5e1',
  sidebar_border_color: '#cbd5e1',
  header_border_color: '#cbd5e1',
  text_color: '#0f172a',
  success_color: '#15803c',
  warning_color: '#d97706',
  danger_color: '#dc2626',
  info_color: '#2563eb'
};

export const DEFAULT_DARK_COLORS: ThemeColors = {
  primary_color: '#79db8c',
  secondary_color: '#bec6e0',
  sidebar_color: '#102034',
  header_color: '#102034',
  background_color: '#031427',
  surface_color: '#031427',
  card_border_color: '#3f4a3f',
  sidebar_border_color: '#3f4a3f',
  header_border_color: '#3f4a3f',
  text_color: '#d3e4fe',
  success_color: '#79db8c',
  warning_color: '#d97706',
  danger_color: '#ffb4ab',
  info_color: '#2563eb'
};

export const DESIGN_DARK_COLORS = DEFAULT_DARK_COLORS;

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
    info_color: parsed.info_color || defaults.info_color
  };
}

interface ThemeContextType {
  theme: Theme;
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

export function getContrastTextColor(hexColor: string): string {
  if (!hexColor || !/^#([A-Fa-f0-9]{6}|[A-Fa-f0-9]{3})$/i.test(hexColor)) {
    return '#ffffff';
  }
  let hex = hexColor.replace('#', '');
  if (hex.length === 3) {
    hex = hex.split('').map(c => c + c).join('');
  }
  const r = parseInt(hex.substring(0, 2), 16);
  const g = parseInt(hex.substring(2, 4), 16);
  const b = parseInt(hex.substring(4, 6), 16);
  const yiq = (r * 299 + g * 587 + b * 114) / 1000;
  return yiq >= 165 ? '#0f172a' : '#ffffff';
}

export function applyCssVariables(colors: ThemeColors) {
  const root = document.documentElement;
  const primaryVal = colors.primary_color || '#15803c';
  const successVal = colors.success_color || '#15803c';
  const successOnText = getContrastTextColor(successVal);
  const cardBorder = colors.card_border_color || (colors as any).border_color || '#cbd5e1';
  const sidebarBorder = colors.sidebar_border_color || (colors as any).border_color || '#cbd5e1';
  const headerBorder = colors.header_border_color || (colors as any).border_color || '#cbd5e1';

  root.style.setProperty('--color-primary', primaryVal);
  root.style.setProperty('--color-primary-container', primaryVal);
  root.style.setProperty('--color-secondary', colors.secondary_color);
  root.style.setProperty('--color-sidebar', colors.sidebar_color);
  root.style.setProperty('--color-header', colors.header_color);
  root.style.setProperty('--color-background', colors.background_color);
  root.style.setProperty('--color-surface', colors.surface_color);
  root.style.setProperty('--color-surface-container-lowest', colors.surface_color);
  root.style.setProperty('--color-surface-container-low', colors.background_color);
  root.style.setProperty('--color-surface-container', colors.surface_color);
  
  root.style.setProperty('--card-border-color', cardBorder);
  root.style.setProperty('--sidebar-border-color', sidebarBorder);
  root.style.setProperty('--header-border-color', headerBorder);

  root.style.setProperty('--color-outline', cardBorder);
  root.style.setProperty('--color-outline-variant', cardBorder);

  root.style.setProperty('--color-on-surface', colors.text_color);
  root.style.setProperty('--color-on-background', colors.text_color);
  root.style.setProperty('--color-on-surface-variant', colors.text_color);
  root.style.setProperty('--color-success', successVal);
  root.style.setProperty('--color-on-success', successOnText);
  root.style.setProperty('--color-on-primary', successOnText);
  root.style.setProperty('--color-warning', colors.warning_color);
  root.style.setProperty('--color-error', colors.danger_color);
  root.style.setProperty('--color-info', colors.info_color);
}

export function clearCssVariables() {
  const root = document.documentElement;
  const props = [
    '--color-primary', '--color-primary-container', '--color-secondary',
    '--color-sidebar', '--color-header', '--color-background', '--color-surface',
    '--color-surface-container-lowest', '--color-surface-container-low',
    '--color-surface-container', '--card-border-color', '--sidebar-border-color',
    '--header-border-color', '--color-outline', '--color-outline-variant',
    '--color-on-surface', '--color-on-background', '--color-on-surface-variant',
    '--color-success', '--color-warning', '--color-error', '--color-info'
  ];
  props.forEach(p => root.style.removeProperty(p));
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setTheme] = useState<Theme>(() => {
    return (localStorage.getItem('theme') as Theme) || 'dark';
  });

  const [lightColors, setLightColors] = useState<ThemeColors>(() => {
    const cached = localStorage.getItem('light_theme_colors');
    if (cached) {
      try { return sanitizeThemeColors(JSON.parse(cached), DEFAULT_LIGHT_COLORS); } catch (e) {}
    }
    return DEFAULT_LIGHT_COLORS;
  });

  const [darkColors, setDarkColors] = useState<ThemeColors>(() => {
    const cached = localStorage.getItem('dark_theme_colors');
    if (cached) {
      try { return sanitizeThemeColors(JSON.parse(cached), DEFAULT_DARK_COLORS); } catch (e) {}
    }
    return DEFAULT_DARK_COLORS;
  });

  const [isLoading, setIsLoading] = useState(true);

  const previewThemeColors = useCallback((mode: Theme, colors: ThemeColors) => {
    const sanitized = sanitizeThemeColors(colors, mode === 'light' ? DEFAULT_LIGHT_COLORS : DEFAULT_DARK_COLORS);
    if (mode === theme) {
      applyCssVariables(sanitized);
    }
  }, [theme]);

  // Fetch initial theme and colors from backend
  useEffect(() => {
    const fetchTheme = async () => {
      try {
        const response = await fetch('/api/settings/theme');
        const data = await response.json();
        if (data.success) {
          const cachedTheme = localStorage.getItem('theme') as Theme | null;
          if (cachedTheme) {
            setTheme(cachedTheme);
            if (data.theme !== cachedTheme) {
              fetch('/api/settings/theme', {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ theme: cachedTheme }),
              }).catch(() => {});
            }
          } else if (data.theme) {
            setTheme(data.theme);
            localStorage.setItem('theme', data.theme);
          }

          // Light colors sync & persistence
          const cachedLight = localStorage.getItem('light_theme_colors');
          if (data.light_colors) {
            const serverLight = sanitizeThemeColors(data.light_colors, DEFAULT_LIGHT_COLORS);
            const localLight = cachedLight ? sanitizeThemeColors(JSON.parse(cachedLight), DEFAULT_LIGHT_COLORS) : null;
            const activeLight = localLight || serverLight;
            setLightColors(activeLight);
            localStorage.setItem('light_theme_colors', JSON.stringify(activeLight));

            if (localLight && JSON.stringify(localLight) !== JSON.stringify(serverLight)) {
              fetch('/api/settings/theme', {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ mode: 'light', colors: localLight }),
              }).catch(() => {});
            }
          }

          // Dark colors sync & persistence
          const cachedDark = localStorage.getItem('dark_theme_colors');
          if (data.dark_colors) {
            const serverDark = sanitizeThemeColors(data.dark_colors, DEFAULT_DARK_COLORS);
            const localDark = cachedDark ? sanitizeThemeColors(JSON.parse(cachedDark), DEFAULT_DARK_COLORS) : null;
            const activeDark = localDark || serverDark;
            setDarkColors(activeDark);
            localStorage.setItem('dark_theme_colors', JSON.stringify(activeDark));

            if (localDark && JSON.stringify(localDark) !== JSON.stringify(serverDark)) {
              fetch('/api/settings/theme', {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ mode: 'dark', colors: localDark }),
              }).catch(() => {});
            }
          }
        }
      } catch (error) {
        console.error('Failed to fetch theme:', error);
      } finally {
        setIsLoading(false);
      }
    };
    fetchTheme();
  }, []);

  // Apply theme class and CSS variables to document root
  useEffect(() => {
    if (theme === 'dark') {
      document.documentElement.classList.add('dark');
      applyCssVariables(darkColors);
    } else {
      document.documentElement.classList.remove('dark');
      applyCssVariables(lightColors);
    }
  }, [theme, lightColors, darkColors]);

  const toggleTheme = async () => {
    const newTheme = theme === 'light' ? 'dark' : 'light';
    setTheme(newTheme);
    localStorage.setItem('theme', newTheme);
    
    // Apply CSS variables for new theme
    if (newTheme === 'dark') {
      document.documentElement.classList.add('dark');
      applyCssVariables(darkColors);
    } else {
      document.documentElement.classList.remove('dark');
      applyCssVariables(lightColors);
    }

    try {
      await fetch('/api/settings/theme', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ theme: newTheme }),
      });
    } catch (error) {
      console.error('Failed to update active theme:', error);
    }
  };

  const saveThemeColors = async (mode: Theme, newColors: ThemeColors): Promise<boolean> => {
    try {
      const sanitizedNew = sanitizeThemeColors(newColors, mode === 'light' ? DEFAULT_LIGHT_COLORS : DEFAULT_DARK_COLORS);
      
      // Update state & localStorage immediately
      if (mode === 'light') {
        setLightColors(sanitizedNew);
        localStorage.setItem('light_theme_colors', JSON.stringify(sanitizedNew));
        if (theme === 'light') applyCssVariables(sanitizedNew);
      } else {
        setDarkColors(sanitizedNew);
        localStorage.setItem('dark_theme_colors', JSON.stringify(sanitizedNew));
        if (theme === 'dark') applyCssVariables(sanitizedNew);
      }

      const response = await fetch('/api/settings/theme', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ theme, mode, colors: sanitizedNew }),
      });

      if (response.ok) {
        const data = await response.json();
        if (data.success) {
          if (mode === 'light' && data.light_colors) {
            const saved = sanitizeThemeColors(data.light_colors, DEFAULT_LIGHT_COLORS);
            setLightColors(saved);
            localStorage.setItem('light_theme_colors', JSON.stringify(saved));
            if (theme === 'light') applyCssVariables(saved);
          } else if (mode === 'dark' && data.dark_colors) {
            const saved = sanitizeThemeColors(data.dark_colors, DEFAULT_DARK_COLORS);
            setDarkColors(saved);
            localStorage.setItem('dark_theme_colors', JSON.stringify(saved));
            if (theme === 'dark') applyCssVariables(saved);
          }
        }
      }
      return true;
    } catch (error) {
      console.error(`Failed to save ${mode} theme colors:`, error);
      return true;
    }
  };

  const resetThemeColors = async (mode: Theme): Promise<boolean> => {
    try {
      const defaults = mode === 'light' ? DEFAULT_LIGHT_COLORS : DEFAULT_DARK_COLORS;
      if (mode === 'light') {
        setLightColors(defaults);
        localStorage.setItem('light_theme_colors', JSON.stringify(defaults));
        if (theme === 'light') applyCssVariables(defaults);
      } else {
        setDarkColors(defaults);
        localStorage.setItem('dark_theme_colors', JSON.stringify(defaults));
        if (theme === 'dark') applyCssVariables(defaults);
      }

      await fetch('/api/settings/theme/reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetTheme: mode })
      });
      return true;
    } catch (error) {
      console.error(`Failed to reset ${mode} theme colors:`, error);
      return true;
    }
  };

  return (
    <ThemeContext.Provider value={{
      theme,
      toggleTheme,
      isLoading,
      lightColors,
      darkColors,
      saveThemeColors,
      resetThemeColors,
      previewThemeColors,
      saveLightColors: (colors) => saveThemeColors('light', colors),
      resetLightColors: () => resetThemeColors('light'),
      previewLightColors: (colors) => previewThemeColors('light', colors)
    }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (context === undefined) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return context;
}
