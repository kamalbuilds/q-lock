"use client";

import type { IChartApi, IPriceLine, ISeriesApi, ISeriesMarkersPluginApi, Time, UTCTimestamp } from "lightweight-charts";
import { useEffect, useRef, useState } from "react";
import type { Bar, Candle } from "@/lib/market";
import { barFor, placeMarks, type Mark } from "./chart-marks";
import { fmtPrice, fmtUsd } from "./format";
import { usePoll } from "./use-poll";

const BARS: Bar[] = ["1m", "5m", "15m", "1h", "4h", "1d"];
type Drawn = { chart: IChartApi; candles: ISeriesApi<"Candlestick">; volume: ISeriesApi<"Histogram">; marks: ISeriesMarkersPluginApi<Time>; price: IPriceLine; up: string; down: string; ice: string; steel: string };

/** The scale reaches below zero to make room for the volume, and those marks stay blank. */
const axis = (p: number) => (p < 1e-14 ? "" : fmtPrice(p).slice(1));

/** Real candles and volume, with every lock drawn on the candle it was made in. */
export function PriceChart({ address, symbol, ageSec, marks }: { address: string; symbol: string; ageSec: number | null; marks: Mark[] }) {
  const [bar, setBar] = useState<Bar>(() => barFor(ageSec));
  const box = useRef<HTMLDivElement>(null);
  const [drawn, setDrawn] = useState<Drawn | null>(null);
  const fitted = useRef<string>("");
  const data = usePoll<{ source: string | null; candles: Candle[] }>(`/api/candles/${address}?bar=${bar}`);
  const candles = data?.candles;
  const last = candles?.at(-1);
  const before = candles ? placeMarks(candles, marks).before : 0;

  useEffect(() => {
    let chart: IChartApi | undefined;
    let live = true;
    // the chart library is only needed here, so the rest of the page does not wait for it
    import("lightweight-charts").then((lib) => {
      if (!live || !box.current) return;
      const css = getComputedStyle(document.documentElement);
      const c = (name: string) => css.getPropertyValue(`--color-${name}`).trim();
      const [up, down] = [c("up"), c("down")];
      chart = lib.createChart(box.current, {
        autoSize: true,
        layout: { background: { color: c("ground") }, textColor: c("ink-3"), fontFamily: getComputedStyle(document.body).fontFamily, fontSize: 12 },
        grid: { vertLines: { color: c("raised") }, horzLines: { color: c("raised") } },
        rightPriceScale: { borderColor: c("line"), scaleMargins: { top: 0.1, bottom: 0.24 } },
        timeScale: { borderColor: c("line"), timeVisible: true, secondsVisible: false, rightOffset: 4 },
        crosshair: { mode: lib.CrosshairMode.Normal },
        // a page that scrolls must keep scrolling when a finger lands on the chart
        handleScroll: { vertTouchDrag: false },
        localization: { priceFormatter: axis },
      });
      const series = chart.addSeries(lib.CandlestickSeries, { upColor: up, downColor: down, wickUpColor: up, wickDownColor: down, borderVisible: false, lastValueVisible: false, priceLineVisible: false, priceFormat: { type: "custom", formatter: axis, minMove: 1e-12 } });
      const volume = chart.addSeries(lib.HistogramSeries, { priceScaleId: "volume", priceFormat: { type: "volume" }, lastValueVisible: false, priceLineVisible: false });
      chart.priceScale("volume").applyOptions({ scaleMargins: { top: 0.84, bottom: 0 } });
      setDrawn({ chart, candles: series, volume, marks: lib.createSeriesMarkers(series, []), price: series.createPriceLine({ price: 0, lineWidth: 1, lineStyle: lib.LineStyle.Dotted, axisLabelTextColor: c("ground") }), up, down, ice: c("ice"), steel: c("steel") });
    });
    return () => {
      live = false;
      chart?.remove();
      setDrawn(null);
    };
  }, []);

  useEffect(() => {
    if (!drawn || !candles) return;
    drawn.candles.setData(candles.map(([time, open, high, low, close]) => ({ time: time as UTCTimestamp, open, high, low, close })));
    drawn.volume.setData(candles.map(([time, open, , , close, v]) => ({ time: time as UTCTimestamp, value: v, color: `${close >= open ? drawn.up : drawn.down}66` })));
    const end = candles.at(-1);
    if (end) drawn.price.applyOptions({ price: end[4], color: end[4] >= end[1] ? drawn.up : drawn.down });
    const { placed } = placeMarks(candles, marks);
    drawn.marks.setMarkers(placed.map((m) => ({ time: m.time as UTCTimestamp, position: "belowBar", shape: "square", color: m.quantum ? drawn.ice : drawn.steel, text: m.n > 1 ? `${m.n} locks` : "Lock" })));
    // a refresh must not throw away the place someone scrolled to
    if (fitted.current !== bar) {
      // the last 120 candles, or further back when a lock was made earlier, with room for its label
      const first = placed.length ? candles.findIndex((c) => c[0] === placed[0].time) : candles.length;
      const from = Math.max(Math.min(candles.length - 120, first), 0);
      // half a label, in candles
      const label = Math.ceil((candles.length + 3 - from) * (24 / Math.max(drawn.chart.timeScale().width(), 200)));
      const newest = placed.length ? candles.findIndex((c) => c[0] === placed.at(-1)!.time) : 0;
      drawn.chart.timeScale().setVisibleLogicalRange({ from: Math.min(from, first - label), to: Math.max(candles.length + 3, newest + label) });
      fitted.current = bar;
    }
  }, [drawn, candles, marks, bar]);

  const failed = data === null || (data !== undefined && !data.candles.length);
  return (
    <section aria-label={`${symbol} price chart`} className="border-b border-line">
      <div className="gut flex min-h-11 flex-wrap items-center gap-x-4 border-b border-line">
        <div className="seg -ml-3" role="group" aria-label="Candle length">
          {BARS.map((b) => (
            <button key={b} type="button" aria-pressed={bar === b} onClick={() => setBar(b)}>
              {b}
            </button>
          ))}
        </div>
        {last && (
          <p className="flex gap-3 text-xs text-ink-3 max-sm:hidden">
            {(["O", "H", "L", "C"] as const).map((k, i) => (
              <span key={k}>
                {k} <span className={last[4] >= last[1] ? "text-up" : "text-down"}>{fmtPrice(last[i + 1])}</span>
              </span>
            ))}
            <span className="max-xl:hidden">
              Vol <span className="text-ink-2">{fmtUsd(last[5])}</span>
            </span>
          </p>
        )}
        <p className="ml-auto text-xs text-ink-3">{data?.source ? `${data.source}, UTC` : ""}</p>
      </div>
      <div className="relative h-72 md:h-110">
        <div ref={box} className="h-full" />
        {data === undefined && <div role="status" aria-label="Loading the chart" className="skeleton absolute inset-4" />}
        {failed && (
          <div className="absolute inset-0 grid place-items-center bg-ground px-4 text-center text-ink-2">
            <p>{data === null ? "The chart source did not answer. It is tried again every 30 seconds." : `No trades of ${symbol} in this view yet.`}</p>
          </div>
        )}
      </div>
      {before > 0 && !failed && (
        <p className="gut border-t border-line py-2 text-xs text-ink-3">{before === 1 ? "1 lock was made before this chart starts." : `${before} locks were made before this chart starts.`}</p>
      )}
    </section>
  );
}
