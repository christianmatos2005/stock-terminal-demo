import { useEffect, useRef, useState } from 'react';

// Colour signed figures such as +1.20% inside plain-text output.
const SIGNED = /((?<=\s|^)[+\u2212][\d,.]+%?)/;
const colour = (text) => text.split(SIGNED).map((part, i) => (
  i % 2 ? <span key={i} className={part[0] === '+' ? 'up' : 'down'}>{part}</span> : part));

export default function Console({ lines, onRun }) {
  const [text, setText] = useState('');
  const [history, setHistory] = useState([]);
  const [cursor, setCursor] = useState(0);
  const input = useRef(null);
  const output = useRef(null);

  useEffect(() => {
    output.current.scrollTop = output.current.scrollHeight;
  }, [lines]);

  useEffect(() => {
    input.current.focus();
    // Typing anywhere outside another field goes to the command line.
    const onKey = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.key.length !== 1 || e.key === ' ' || e.key === '/') return;
      if (e.target.closest?.('input, textarea')) return;
      input.current.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const recall = (index) => {
    const next = Math.max(0, Math.min(history.length, index));
    setCursor(next);
    setText(history[next] ?? '');
  };

  const onKeyDown = (e) => {
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      recall(cursor + (e.key === 'ArrowUp' ? -1 : 1));
    }
  };

  const submit = (e) => {
    e.preventDefault();
    if (!text.trim()) return;
    const next = [...history.filter((h) => h !== text), text].slice(-100);
    setHistory(next);
    setCursor(next.length);
    setText('');
    onRun(text);
  };

  return (
    <section className="console" aria-label="Command line" onClick={() => {
      if (!window.getSelection()?.toString()) input.current.focus();
    }}>
      <div className="output" ref={output} role="log" tabIndex={-1}>
        {lines.map((l) => (
          <pre key={l.id} className={l.kind}>{l.kind === 'input' ? `> ${l.text}` : l.kind === 'output' ? colour(l.text) : l.text}</pre>
        ))}
      </div>
      <form onSubmit={submit}>
        <label htmlFor="command" aria-hidden="true">&gt;</label>
        <input
          id="command"
          ref={input}
          aria-label="Command"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck="false"
          placeholder="Type a ticker or HELP"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKeyDown}
        />
      </form>
    </section>
  );
}
