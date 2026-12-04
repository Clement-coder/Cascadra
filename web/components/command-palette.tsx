"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { CornerDownLeft, Search, X } from "lucide-react";

export type PaletteItem = {
  id: string;
  group: string;
  label: string;
  hint?: string;
  keywords?: string;
  icon?: React.ComponentType<{ size?: number }>;
  run: () => void;
};

export function useSearchShortcut(open: () => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.tagName === "SELECT" ||
        target?.isContentEditable;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        open();
      } else if (
        e.key === "/" &&
        !typing &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        !document.querySelector("dialog[open]")
      ) {
        e.preventDefault();
        open();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
}

export function SearchButton({ onOpen }: { onOpen: () => void }) {
  const [mac, setMac] = useState(false);
  useEffect(() => setMac(/Mac|iPhone|iPad/.test(navigator.platform)), []);
  return (
    <button className="search-trigger" onClick={onOpen} aria-label="Search">
      <Search size={15} />
      <span className="search-trigger-text">Search…</span>
      <kbd>{mac ? "⌘" : "Ctrl"} K</kbd>
    </button>
  );
}

export function CommandPalette({
  dialog,
  items,
}: {
  dialog: React.RefObject<HTMLDialogElement | null>;
  items: PaletteItem[];
}) {
  const [query, setQuery] = useState(""),
    [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null),
    list = useRef<HTMLDivElement>(null);

  const results = useMemo(() => {
    const terms = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
    if (!terms.length) return items;
    return items
      .map((item) => {
        const label = item.label.toLowerCase();
        const haystack =
          `${label} ${item.hint ?? ""} ${item.group} ${item.keywords ?? ""}`.toLowerCase();
        if (!terms.every((t) => haystack.includes(t))) return null;
        const score = label.startsWith(terms[0])
          ? 0
          : label.includes(terms[0])
            ? 1
            : 2;
        return { item, score };
      })
      .filter((r): r is { item: PaletteItem; score: number } => !!r)
      .sort((a, b) => a.score - b.score)
      .map((r) => r.item);
  }, [items, query]);

  useEffect(() => setActive(0), [query]);
  // Keep the active row valid when the item list shrinks (e.g. an incident is
  // removed while the palette is open).
  useEffect(() => {
    setActive((a) => Math.min(a, Math.max(results.length - 1, 0)));
  }, [results.length]);
  useEffect(() => {
    list.current
      ?.querySelector<HTMLElement>(`[data-index="${active}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [active]);
  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    const reset = () => {
      setQuery("");
      setActive(0);
    };
    d.addEventListener("close", reset);
    return () => d.removeEventListener("close", reset);
  }, [dialog]);

  const choose = (item?: PaletteItem) => {
    if (!item) return;
    dialog.current?.close();
    item.run();
  };

  const groups: {
    name: string;
    entries: { item: PaletteItem; index: number }[];
  }[] = [];
  results.forEach((item, index) => {
    const group = groups.find((g) => g.name === item.group);
    if (group) group.entries.push({ item, index });
    else groups.push({ name: item.group, entries: [{ item, index }] });
  });

  return (
    <dialog
      ref={dialog}
      className="palette"
      aria-label="Search Cascadra"
      onClick={(e) => {
        if (e.target === dialog.current) dialog.current?.close();
      }}
    >
      <div className="palette-input">
        <Search size={17} />
        <input
          ref={input}
          autoFocus
          role="combobox"
          aria-expanded="true"
          aria-controls="palette-results"
          aria-activedescendant={
            results[active] ? `palette-${results[active].id}` : undefined
          }
          aria-label="Search pages, markets, incidents and actions"
          placeholder="Search pages, markets, incidents…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActive((a) =>
                results.length ? Math.min(a + 1, results.length - 1) : 0,
              );
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((a) => (results.length ? Math.max(a - 1, 0) : 0));
            } else if (e.key === "Enter") {
              e.preventDefault();
              choose(results[active]);
            }
          }}
        />
        <button
          className="icon-button"
          aria-label="Close search"
          onClick={() => dialog.current?.close()}
        >
          <X size={16} />
        </button>
      </div>
      <div
        className="palette-results"
        id="palette-results"
        role="listbox"
        ref={list}
      >
        {!results.length ? (
          <div className="palette-empty">No results for “{query}”.</div>
        ) : (
          groups.map((group) => (
            <div key={group.name} role="group" aria-label={group.name}>
              <div className="palette-group">{group.name}</div>
              {group.entries.map(({ item, index }) => (
                <div
                  key={item.id}
                  id={`palette-${item.id}`}
                  role="option"
                  aria-selected={index === active}
                  data-index={index}
                  className={`palette-item ${index === active ? "active" : ""}`}
                  onMouseMove={() => setActive(index)}
                  onClick={() => choose(item)}
                >
                  {item.icon && (
                    <span className="palette-icon">
                      <item.icon size={15} />
                    </span>
                  )}
                  <span className="palette-label">{item.label}</span>
                  {item.hint && (
                    <span className="palette-hint">{item.hint}</span>
                  )}
                  {index === active && (
                    <CornerDownLeft size={14} className="palette-enter" />
                  )}
                </div>
              ))}
            </div>
          ))
        )}
      </div>
      <div className="palette-footer">
        <span>
          <kbd>↑</kbd>
          <kbd>↓</kbd> navigate
        </span>
        <span>
          <kbd>↵</kbd> open
        </span>
        <span>
          <kbd>esc</kbd> close
        </span>
      </div>
    </dialog>
  );
}
