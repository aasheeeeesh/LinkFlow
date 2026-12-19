import { useEffect, useRef, useState } from "react";
import { applyTheme, loadTheme, THEMES, type ThemeChoice } from "../theme";

function Swatch({ colors }: { colors: [string, string, string, string] }) {
  const [bg, surface, a, b] = colors;
  return (
    <span className="swatch" aria-hidden="true" style={{ background: `linear-gradient(135deg, ${bg} 0 50%, ${surface} 50%)` }}>
      <i style={{ background: a }} />
      <i style={{ background: b }} />
    </span>
  );
}

/** Theme picker: a button that opens a small menu of named themes. */
export function ThemeToggle() {
  const [choice, setChoice] = useState<ThemeChoice>(loadTheme);
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const current = THEMES.find((t) => t.id === choice) ?? THEMES[0];

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    root.current?.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus();
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const pick = (id: ThemeChoice) => {
    applyTheme(id);
    setChoice(id);
    setOpen(false);
  };

  return (
    <div className="theme-toggle" ref={root}>
      <button
        type="button"
        className="ghost-button"
        aria-haspopup="true"
        aria-expanded={open}
        aria-label={`Theme: ${current.label}. Change theme.`}
        onClick={() => setOpen((o) => !o)}
      >
        <Swatch colors={current.swatch} />
        <span className="theme-name">{current.label}</span>
      </button>
      {open && (
        <div className="theme-menu" role="radiogroup" aria-label="Theme">
          {THEMES.map((t) => (
            <button
              key={t.id}
              type="button"
              role="radio"
              aria-checked={t.id === choice}
              className="theme-option"
              onClick={() => pick(t.id)}
            >
              <Swatch colors={t.swatch} />
              <span>
                <strong>{t.label}</strong>
                <span className="small muted">{t.description}</span>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
