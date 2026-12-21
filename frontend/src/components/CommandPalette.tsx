import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { paletteResults } from "./palette";
import { useAgentEnabled } from "../useAgentEnabled";

const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

/** Ctrl/⌘+K (or "/") opens a quick switcher: pages, domain lookups, comparisons and agent questions. */
export function CommandPalette() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const opener = useRef<Element | null>(null);
  const navigate = useNavigate();
  const agent = useAgentEnabled();
  const items = useMemo(() => paletteResults(query, agent), [query, agent]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && (e.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName));
      if ((e.key === "k" || e.key === "K") && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        setOpen((o) => !o);
      } else if (e.key === "/" && !typing && !open) {
        e.preventDefault();
        setOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  useEffect(() => {
    if (open) {
      opener.current = document.activeElement;
      setQuery("");
      setActive(0);
      requestAnimationFrame(() => input.current?.focus());
    } else if (opener.current instanceof HTMLElement) {
      opener.current.focus();
    }
  }, [open]);

  useEffect(() => setActive(0), [query]);

  const run = (i: number) => {
    const item = items[i];
    if (!item) return;
    setOpen(false);
    navigate(item.to);
  };

  return (
    <>
      <button type="button" className="palette-trigger ghost-button" onClick={() => setOpen(true)} aria-label="Open quick search">
        <span aria-hidden="true">⌕</span>
        <span className="palette-trigger-text">Search or ask…</span>
        <kbd>{isMac ? "⌘" : "Ctrl"} K</kbd>
      </button>
      {open && (
        <div className="palette-backdrop" onMouseDown={() => setOpen(false)}>
          <div
            className="palette"
            role="dialog"
            aria-modal="true"
            aria-label="Quick search"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <input
              ref={input}
              className="palette-input"
              placeholder="Type a domain, several domains, a page, or a question…"
              value={query}
              role="combobox"
              aria-expanded="true"
              aria-controls="palette-list"
              aria-activedescendant={items[active] ? `pal-${items[active].id}` : undefined}
              spellCheck={false}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  setActive((a) => Math.min(a + 1, items.length - 1));
                } else if (e.key === "ArrowUp") {
                  e.preventDefault();
                  setActive((a) => Math.max(a - 1, 0));
                } else if (e.key === "Enter") {
                  e.preventDefault();
                  run(active);
                } else if (e.key === "Escape") {
                  setOpen(false);
                }
              }}
            />
            <ul id="palette-list" role="listbox" className="palette-list">
              {items.length === 0 && <li className="muted small palette-empty">No matches</li>}
              {items.map((it, i) => (
                <li
                  key={it.id}
                  id={`pal-${it.id}`}
                  role="option"
                  aria-selected={i === active}
                  className="palette-item"
                  onMouseEnter={() => setActive(i)}
                  onClick={() => run(i)}
                >
                  <span>{it.label}</span>
                  <span className="small muted">{it.hint}</span>
                </li>
              ))}
            </ul>
            <div className="palette-foot small muted">
              <span><kbd>↑</kbd> <kbd>↓</kbd> to move</span>
              <span><kbd>Enter</kbd> to open</span>
              <span><kbd>Esc</kbd> to close</span>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
