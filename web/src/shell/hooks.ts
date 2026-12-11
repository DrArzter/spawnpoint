import { useCallback, useEffect, useRef, useState } from "react";

import { AppRoute, ensureRoute, pushRoute, readRoute, replaceRoute } from "../routing";
import { applyAccent, DEFAULT_ACCENT } from "../styles/accent";
import { applyAmbient, getStoredAmbient, persistAmbient } from "../styles/ambient";
import { applyPalette, askedPalette, getStoredPalette, persistPalette, type Palette } from "../styles/palette";
import { applyTheme, getStoredAccent, getThemePreference, persistAccent, persistThemePreference, resolveTheme, subscribeToSystemTheme, Theme, ThemePreference } from "../telegram";
import { t } from "../i18n";

export function useRoute(): [AppRoute, (patch: Partial<AppRoute>, options?: { replace?: boolean }) => void] {
  const [route, setRoute] = useState(readRoute);
  // A route equal to the one shown keeps its object, so the hashchange after a navigate draws nothing again.
  const show = useCallback((next: AppRoute) => setRoute((current) => (JSON.stringify(current) === JSON.stringify(next) ? current : next)), []);
  useEffect(() => {
    ensureRoute();
    const onChange = () => show(readRoute());
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, []);
  const navigate = useCallback((patch: Partial<AppRoute>, options?: { replace?: boolean }) => {
    const next: AppRoute = { ...readRoute(), ...patch };
    if (options?.replace) replaceRoute(next);
    else pushRoute(next);
    // Shown in this same update, not when the hashchange task arrives: a caller that commits it at once (a tab's
    // transition) has the new view on screen when it returns.
    show(readRoute());
  }, [show]);
  return [route, navigate];
}

/**
 * Theme and accent together, because the accent has to be re-derived whenever
 * the theme changes: the same hue needs different lightness to stay readable on
 * white and on #333. Local storage paints immediately; the identity's stored
 * choice overrides it through `adopt` once the session answers.
 */
function afterOneTap(now: ThemePreference, showing: Theme): ThemePreference {
  if (now !== "system") return "system";
  return showing === "dark" ? "light" : "dark";
}

/** The whole preference the account keeps: theme, accent, palette and the ambient switch travel together. */
export type AppearanceChoice = { theme: ThemePreference; accent: string; palette: Palette; ambient: boolean };

/** What the control plane is told when the person changes something. */
export type AppearanceSync = (next: AppearanceChoice) => Promise<unknown>;

function themeLabel(preference: ThemePreference, theme: Theme): string {
  if (preference === "system") return t("shell.systemThemeTheme", { theme });
  return preference === "dark" ? t("shell.darkTheme") : t("shell.lightTheme");
}

/**
 * Theme and accent, painted at once and remembered twice: in this browser, so
 * the panel has its colours before the session answers, and against the
 * identity through `sync`, so the same choice meets the person on the next
 * device. Every setter here writes through — the app bar's toggle used to
 * change the theme locally and leave the account on the old one, which is a
 * choice that quietly fails to follow you.
 *
 * `sync` is absent where nobody is signed in (the front door) and on `adopt`,
 * which is the account speaking, not the person.
 */
export function useAppearance({ sync }: { sync?: AppearanceSync } = {}) {
  const [preference, setPreference] = useState<ThemePreference>(getThemePreference);
  const [accent, setAccent] = useState<string>(() => getStoredAccent() ?? DEFAULT_ACCENT);
  const [palette, setPalette] = useState<Palette>(getStoredPalette);
  const [ambient, setAmbient] = useState<boolean>(getStoredAmbient);
  const [theme, setTheme] = useState<Theme>(() => resolveTheme(getThemePreference()));
  // The latest values, readable inside stable callbacks: the account wants the
  // whole preference on every write, not the part that changed.
  const current = useRef({ preference, accent, palette, ambient, sync });
  current.current = { preference, accent, palette, ambient, sync };

  const push = useCallback((change: Partial<AppearanceChoice>): Promise<void> => {
    const send = current.current.sync;
    const next: AppearanceChoice = { theme: current.current.preference, accent: current.current.accent, palette: current.current.palette, ambient: current.current.ambient, ...change };
    return send === undefined ? Promise.resolve() : Promise.resolve(send(next)).then(() => undefined);
  }, []);

  const choosePreference = useCallback((next: ThemePreference): Promise<void> => {
    setPreference(next);
    return push({ theme: next });
  }, [push]);

  useEffect(() => {
    persistThemePreference(preference);
    setTheme(resolveTheme(preference));
    if (preference === "system") return subscribeToSystemTheme(setTheme);
  }, [preference]);

  // The palette first, so the chrome colours applyTheme reads are the palette's.
  useEffect(() => {
    applyPalette(document.documentElement, palette);
    applyTheme(theme);
  }, [palette, theme]);
  useEffect(() => { applyAccent(document.documentElement, accent, theme); }, [accent, theme]);
  useEffect(() => { applyAmbient(document.documentElement, ambient); }, [ambient]);

  const chooseAccent = useCallback((next: string): Promise<void> => {
    persistAccent(next);
    setAccent(next);
    return push({ accent: next });
  }, [push]);

  // Kept only when chosen here or by the account: a ?palette= on the address paints this visit and is not kept.
  const choosePalette = useCallback((next: Palette): Promise<void> => {
    persistPalette(next);
    setPalette(next);
    return push({ palette: next });
  }, [push]);

  const chooseAmbient = useCallback((next: boolean): Promise<void> => {
    persistAmbient(next);
    setAmbient(next);
    return push({ ambient: next });
  }, [push]);

  /** What the control plane holds, which outranks whatever this browser cached. */
  const adopt = useCallback((remote: AppearanceChoice) => {
    setPreference(remote.theme);
    persistAccent(remote.accent);
    setAccent(remote.accent);
    persistPalette(remote.palette);
    // A ?palette= on the address still paints this visit; the account's choice is what is kept.
    setPalette(askedPalette() ?? remote.palette);
    persistAmbient(remote.ambient);
    setAmbient(remote.ambient);
  }, []);

  // The bar's one-tap toggle. Its write to the account fails quietly: a palette
  // that did not travel is not worth a banner over the page somebody is using.
  const cycle = useCallback(() => {
    void choosePreference(afterOneTap(current.current.preference, theme)).catch(() => undefined);
  }, [theme, choosePreference]);

  const label = themeLabel(preference, theme);
  return { preference, setPreference: choosePreference, theme, accent, setAccent: chooseAccent, palette, setPalette: choosePalette, ambient, setAmbient: chooseAmbient, adopt, cycle, label };
}

export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const media = window.matchMedia(query);
    const onChange = (event: MediaQueryListEvent) => setMatches(event.matches);
    setMatches(media.matches);
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, [query]);
  return matches;
}

export function useStoredState<T extends string>(key: string, initial: T): [T, (value: T) => void] {
  const [value, setValue] = useState<T>(() => {
    try {
      return (window.localStorage.getItem(key) as T | null) ?? initial;
    } catch {
      return initial;
    }
  });
  const update = useCallback((next: T) => {
    setValue(next);
    try {
      window.localStorage.setItem(key, next);
    } catch {
      // Storage may be unavailable in a restricted embedded browser.
    }
  }, [key]);
  return [value, update];
}
