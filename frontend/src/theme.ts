import { useEffect, useState } from "react";

/** Named themes. "system" follows the OS: Daylight when light, Aurora when dark. */
export type ThemeChoice = "system" | "aurora" | "daylight" | "terminal" | "blueprint";
const KEY = "linkflow-theme";

export interface ThemeInfo {
  id: ThemeChoice;
  label: string;
  description: string;
  /** Background, surface and two accent colours, for the picker's swatch. */
  swatch: [string, string, string, string];
}

export const THEMES: ThemeInfo[] = [
  { id: "system", label: "System", description: "Daylight or Aurora, following your device", swatch: ["#f6f7fb", "#070b17", "#4f46e5", "#7c8cff"] },
  { id: "aurora", label: "Aurora", description: "Deep night with indigo and teal glow", swatch: ["#070b17", "#121a31", "#7c8cff", "#2dd4bf"] },
  { id: "daylight", label: "Daylight", description: "Clean, bright and high contrast", swatch: ["#f6f7fb", "#ffffff", "#4f46e5", "#06b6d4"] },
  { id: "terminal", label: "Terminal", description: "Phosphor green on black, for hackers", swatch: ["#030603", "#0a120b", "#39ff88", "#ffb547"] },
  { id: "blueprint", label: "Blueprint", description: "Engineering drawing on blue paper", swatch: ["#0b2a4a", "#10365e", "#ffd166", "#7fd3ff"] },
];

const IDS = new Set<string>(THEMES.map((t) => t.id));
const LEGACY: Record<string, ThemeChoice> = { light: "daylight", dark: "aurora" };

/** A stored value to a valid theme: unknown values fall back to "system", old light/dark names are mapped. */
export function normalizeTheme(value: string | null | undefined): ThemeChoice {
  if (!value) return "system";
  if (IDS.has(value)) return value as ThemeChoice;
  return LEGACY[value] ?? "system";
}

export function loadTheme(): ThemeChoice {
  try {
    return normalizeTheme(localStorage.getItem(KEY));
  } catch {
    return "system"; // storage unavailable: fall back to the system preference
  }
}

export function applyTheme(choice: ThemeChoice): void {
  const root = document.documentElement;
  if (choice === "system") root.removeAttribute("data-theme");
  else root.setAttribute("data-theme", choice);
  try {
    localStorage.setItem(KEY, choice);
  } catch {
    /* not persisted; the choice still applies for this visit */
  }
}

/** Increments whenever the effective colour scheme may have changed (for canvas redraws). */
export function useThemeVersion(): number {
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const bump = () => setVersion((v) => v + 1);
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    media.addEventListener("change", bump);
    const observer = new MutationObserver(bump);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => {
      media.removeEventListener("change", bump);
      observer.disconnect();
    };
  }, []);
  return version;
}

/** Current value of a CSS custom property on :root. */
export function cssVar(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

/** "#rrggbb" plus alpha -> "rgba(...)" (other colour formats are returned unchanged). */
export function withAlpha(color: string, alpha: number): string {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(color);
  if (!m) return color;
  const [r, g, b] = [m[1], m[2], m[3]].map((h) => parseInt(h, 16));
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}
