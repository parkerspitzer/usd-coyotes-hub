import { useCallback, useEffect, useState } from 'react';

export const THEME_STORAGE_KEY = 'usd-coyotes-theme';

export function isValidTheme(value) {
  return value === 'light' || value === 'dark';
}

export function resolveInitialTheme({ stored, prefersDark = false } = {}) {
  if (isValidTheme(stored)) return stored;
  return prefersDark ? 'dark' : 'light';
}

function readStoredTheme() {
  if (typeof window === 'undefined') return null;
  try {
    const val = window.localStorage.getItem(THEME_STORAGE_KEY);
    return isValidTheme(val) ? val : null;
  } catch {
    return null;
  }
}

function writeStoredTheme(theme) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Ignore storage write errors in restricted browsing contexts
  }
}

function getSystemPrefersDark() {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export function applyThemeToDocument(theme, doc = typeof document !== 'undefined' ? document : null) {
  if (!doc?.documentElement || !isValidTheme(theme)) return;
  doc.documentElement.dataset.theme = theme;
  doc.documentElement.style.colorScheme = theme;
}

export function useTheme() {
  const [theme, setThemeState] = useState(() =>
    resolveInitialTheme({
      stored: readStoredTheme(),
      prefersDark: getSystemPrefersDark(),
    })
  );

  useEffect(() => {
    applyThemeToDocument(theme);
  }, [theme]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return undefined;
    }
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (event) => {
      if (readStoredTheme() !== null) return;
      setThemeState(event.matches ? 'dark' : 'light');
    };
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    }
    if (typeof mq.addListener === 'function') {
      mq.addListener(onChange);
      return () => mq.removeListener(onChange);
    }
    return undefined;
  }, []);

  const setTheme = useCallback((nextTheme) => {
    if (!isValidTheme(nextTheme)) return;
    writeStoredTheme(nextTheme);
    setThemeState(nextTheme);
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeState((prev) => {
      const next = prev === 'dark' ? 'light' : 'dark';
      writeStoredTheme(next);
      return next;
    });
  }, []);

  return {
    theme,
    isDark: theme === 'dark',
    setTheme,
    toggleTheme,
  };
}

export default useTheme;
