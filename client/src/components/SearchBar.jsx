import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';

export default function SearchBar({ onOpen, disabled }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState(null);
  const [error, setError] = useState(null);
  const [active, setActive] = useState(-1);
  const [open, setOpen] = useState(false);
  const input = useRef(null);
  const text = query.trim();

  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
      // The command line usually has focus: "/" works there while it is empty.
      const field = e.target.closest?.('input, textarea');
      if (field && !(field.id === 'command' && !field.value)) return;
      e.preventDefault();
      input.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    setResults(null);
    setError(null);
    setActive(-1);
    if (!text) return undefined;
    const controller = new AbortController();
    // Wait for a pause in typing: each search can cost a rate-limited call.
    const timer = setTimeout(() => {
      api.search(text, controller.signal).then(setResults).catch((e) => {
        if (e.name !== 'AbortError') setError(e.message);
      });
    }, 450);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [text]);

  const choose = (ticker) => {
    onOpen(ticker);
    setQuery('');
    setOpen(false);
    input.current?.blur();
  };

  const onKeyDown = (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!results?.length) return;
      e.preventDefault();
      const step = e.key === 'ArrowDown' ? 1 : -1;
      setActive((i) => (i + step + results.length) % results.length);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setQuery('');
      input.current?.blur();
    } else if (e.key === 'Enter' && text) {
      const exact = results?.find((r) => r.ticker === text.toUpperCase());
      const pick = results?.[active] ?? exact ?? results?.[0];
      if (pick) choose(pick.ticker);
      // Enter before results arrive: accept it if it looks like a ticker.
      else if (!results && /^[a-z0-9.\-/]{1,10}$/i.test(text)) choose(text.toUpperCase().replace(/[-/]/, '.'));
    }
  };

  const show = open && text !== '';
  return (
    <div className="search">
      <input
        ref={input}
        type="text"
        role="combobox"
        aria-label="Search tickers or company names"
        aria-expanded={show}
        aria-controls="search-results"
        aria-activedescendant={active >= 0 ? `result-${active}` : undefined}
        aria-autocomplete="list"
        autoComplete="off"
        spellCheck="false"
        placeholder="Search ticker or company"
        value={query}
        disabled={disabled}
        onChange={(e) => { setQuery(e.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={onKeyDown}
      />
      <kbd aria-hidden="true">/</kbd>
      {show && (
        <div className="results">
          <ul id="search-results" role="listbox" aria-label="Matches">
            {results?.map((r, i) => (
              <li
                key={r.ticker}
                id={`result-${i}`}
                role="option"
                aria-selected={i === active}
                onMouseDown={(e) => { e.preventDefault(); choose(r.ticker); }}
              >
                <span className="symbol">{r.ticker}</span>
                <span className="name">{r.name}</span>
                {r.type === 'ETF' && <span className="tag">ETF</span>}
              </li>
            ))}
          </ul>
          {!results?.length && (
            <p>{error ?? (results ? `No matches for “${text}”.` : 'Searching…')}</p>
          )}
        </div>
      )}
    </div>
  );
}
