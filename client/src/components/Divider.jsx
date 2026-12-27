// A draggable edge between two panes. Arrow keys work too.
export default function Divider({ axis, value, min, max, label, onChange }) {
  const set = (next) => onChange(Math.round(Math.min(max, Math.max(min, next)) * 10) / 10);
  const vertical = axis === 'x';

  const drag = (e) => {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const box = e.currentTarget.parentElement.getBoundingClientRect();
    set(vertical ? ((e.clientX - box.left) / box.width) * 100 : ((box.bottom - e.clientY) / box.height) * 100);
  };
  const onKeyDown = (e) => {
    const step = { ArrowLeft: vertical && -2, ArrowRight: vertical && 2, ArrowUp: !vertical && 2, ArrowDown: !vertical && -2 }[e.key];
    if (!step) return;
    e.preventDefault();
    set(value + step);
  };
  return (
    <div
      className={`divider ${axis}`}
      role="separator"
      tabIndex={0}
      aria-label={label}
      aria-orientation={vertical ? 'vertical' : 'horizontal'}
      aria-valuenow={Math.round(value)}
      aria-valuemin={min}
      aria-valuemax={max}
      onPointerDown={(e) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); }}
      onPointerMove={drag}
      onKeyDown={onKeyDown}
    />
  );
}
