import { useEffect, useMemo, useRef, useState } from 'react';
import { AreaSeries, ColorType, CrosshairMode, HistogramSeries, createChart } from 'lightweight-charts';
import { compact, day, price } from '../format.js';

const RANGES = [
  { id: '1M', months: 1 }, { id: '3M', months: 3 }, { id: '6M', months: 6 }, { id: 'YTD' },
  { id: '1Y', months: 12 }, { id: '3Y', months: 36 }, { id: '5Y', months: 60 },
];
const COLORS = { surface: '#0b0d10', grid: '#1a1e24', text: '#8f98a3', line: '#c07a12', volume: '#3b4450' };

function firstIndex(bars, { months }) {
  const end = new Date(`${bars.at(-1).date}T00:00:00Z`);
  const start = months
    ? new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - months, end.getUTCDate()))
    : new Date(Date.UTC(end.getUTCFullYear() - 1, 11, 31));
  const from = start.toISOString().slice(0, 10);
  return Math.max(0, bars.findLastIndex((b) => b.date <= from));
}

export default function PriceChart({ bars, ticker, view, onView }) {
  const box = useRef(null);
  const chart = useRef(null);
  const { range, field } = view;
  const [hovered, setHovered] = useState(null);
  const byDate = useMemo(() => new Map(bars.map((b) => [b.date, b])), [bars]);
  const shown = hovered ?? bars.at(-1);

  useEffect(() => {
    const c = createChart(box.current, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: COLORS.surface },
        textColor: COLORS.text,
        fontFamily: '"IBM Plex Mono", monospace',
        fontSize: 11,
        panes: { separatorColor: COLORS.grid, enableResize: false },
      },
      grid: { vertLines: { visible: false }, horzLines: { color: COLORS.grid } },
      rightPriceScale: { borderVisible: false },
      timeScale: { borderColor: COLORS.grid, fixLeftEdge: true, fixRightEdge: true, minBarSpacing: 0.1 },
      crosshair: { mode: CrosshairMode.Magnet },
      // Let the page scroll when the pointer is over the chart.
      handleScroll: { mouseWheel: false, vertTouchDrag: false },
      handleScale: { mouseWheel: false },
    });
    const line = c.addSeries(AreaSeries, {
      lineColor: COLORS.line, lineWidth: 2,
      topColor: 'rgba(192, 122, 18, 0.22)', bottomColor: 'rgba(192, 122, 18, 0)',
      priceLineVisible: false,
    });
    if (bars.some((b) => b.volume > 0)) {
      const volume = c.addSeries(HistogramSeries, {
        color: COLORS.volume, priceFormat: { type: 'volume' }, priceLineVisible: false, lastValueVisible: false,
      }, 1);
      volume.setData(bars.map((b) => ({ time: b.date, value: b.volume ?? 0 })));
      volume.priceScale().applyOptions({ scaleMargins: { top: 0.25, bottom: 0 } });
      c.panes()[0].setStretchFactor(4);
      c.panes()[1].setStretchFactor(1);
    }
    c.subscribeCrosshairMove((p) => setHovered(p.time ? byDate.get(p.time) ?? null : null));
    chart.current = { c, line };
    return () => {
      chart.current = null;
      c.remove();
    };
  }, [bars, byDate]);

  useEffect(() => {
    chart.current.line.setData(bars.map((b) => ({ time: b.date, value: b[field] })));
  }, [bars, field]);

  useEffect(() => {
    const from = firstIndex(bars, RANGES.find((r) => r.id === range));
    chart.current.c.timeScale().setVisibleLogicalRange({ from, to: bars.length - 1 });
  }, [bars, field, range]);

  return (
    <div className="chart">
      <div className="controls">
        <div role="group" aria-label="Time range">
          {RANGES.map(({ id }) => (
            <button key={id} type="button" aria-pressed={range === id} onClick={() => onView({ range: id })}>{id}</button>
          ))}
        </div>
        <div role="group" aria-label="Price type">
          <button type="button" aria-pressed={field === 'close'} onClick={() => onView({ field: 'close' })}>Price</button>
          <button type="button" aria-pressed={field === 'adjClose'} title="Adjusted for splits and dividends" onClick={() => onView({ field: 'adjClose' })}>Adjusted</button>
        </div>
      </div>
      <p className="readout">
        <span>{day(shown.date)}</span>
        <span>O <b>{price(shown.open)}</b></span>
        <span>H <b>{price(shown.high)}</b></span>
        <span>L <b>{price(shown.low)}</b></span>
        <span>C <b>{price(shown.close)}</b></span>
        <span>Adj <b>{price(shown.adjClose)}</b></span>
        <span>Vol <b>{compact(shown.volume)}</b></span>
      </p>
      <div ref={box} className="plot" role="img" aria-label={`${ticker} daily ${field === 'close' ? 'closing price' : 'adjusted closing price'} and volume. The returns table below summarizes it.`} />
    </div>
  );
}
