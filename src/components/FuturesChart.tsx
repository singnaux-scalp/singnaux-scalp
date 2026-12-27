import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CandlestickChart,
  Crosshair,
  LineChart,
  Maximize2,
  Minimize2,
  RotateCcw,
  SlidersHorizontal,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  AppSettings,
  Candle,
  InstrumentSymbol,
  MarketMeta,
  SignalRecord,
  StrategyAnalysisResult,
  StrategyDefinition,
  Timeframe,
} from '../shared/types';
import {
  formatChartAxisTime,
  formatPrice,
  formatShortDateTime,
  getDecimals,
} from '../utils/format';

type OverlayToggleKey =
  | 'showZones'
  | 'showOrderBlocks'
  | 'showFvg'
  | 'showStructure'
  | 'showLiquidity'
  | 'showPdhPdl'
  | 'showSignalLevels';

const STRATEGY_OVERLAY_CONFIG: Record<
  'ict' | 'smc' | 'second_entry',
  {
    options: Array<{ key: OverlayToggleKey; label: string }>;
    legend: Array<{ label: string; colorClass: string; dashed?: boolean }>;
  }
> = {
  ict: {
    options: [
      { key: 'showOrderBlocks', label: 'Order Blocks / Breakers' },
      { key: 'showFvg', label: 'Fair Value Gaps (FVG)' },
      { key: 'showStructure', label: 'Structure (MSS / BOS / CHoCH)' },
      { key: 'showLiquidity', label: 'Liquidity Sweeps (SSL / BSL)' },
      { key: 'showPdhPdl', label: 'PDH / PDL / PWH / PWL & EQ 50%' },
      { key: 'showSignalLevels', label: 'Niveaux Entrée / SL / TP' },
    ],
    legend: [
      { label: 'Order Blocks', colorClass: 'bg-cyan-400' },
      { label: 'FVG', colorClass: 'border-emerald-400', dashed: true },
      { label: 'PDH / PDL', colorClass: 'border-sky-400', dashed: true },
    ],
  },
  smc: {
    options: [
      { key: 'showZones', label: 'Zones Supply / Demand' },
      { key: 'showFvg', label: 'Fair Value Gaps (FVG)' },
      { key: 'showStructure', label: 'Structure (BOS / CHoCH / IDM)' },
      { key: 'showLiquidity', label: 'Liquidité (EQH / EQL)' },
      { key: 'showSignalLevels', label: 'Niveaux Entrée / SL / TP' },
    ],
    legend: [
      { label: 'Supply / Demand', colorClass: 'bg-blue-500' },
      { label: 'FVG', colorClass: 'border-cyan-400', dashed: true },
      { label: 'EQH / EQL', colorClass: 'border-amber-400', dashed: true },
    ],
  },
  second_entry: {
    options: [
      { key: 'showStructure', label: 'Tendance EMA & Pullbacks (1E / 2E)' },
      { key: 'showSignalLevels', label: 'Niveaux Entrée / SL / TP' },
    ],
    legend: [
      { label: 'EMA Tendance', colorClass: 'border-cyan-400', dashed: true },
      { label: '2EL / 2ES', colorClass: 'bg-emerald-400' },
    ],
  },
};

interface FuturesChartProps {
  symbol: InstrumentSymbol;
  timeframe: Timeframe;
  timeframes: Timeframe[];
  onTimeframeChange: (tf: Timeframe) => void;
  candles: Candle[];
  meta: MarketMeta | null;
  analysis: StrategyAnalysisResult | null;
  activeStrategy: StrategyDefinition | null;
  settings: AppSettings;
  onSettingsPatch: (patch: Partial<AppSettings>) => void;
  selectedSignal: SignalRecord | null;
  onSelectSignal: (signal: SignalRecord) => void;
  loading: boolean;
}

export const FuturesChart: React.FC<FuturesChartProps> = ({
  symbol,
  timeframe,
  timeframes,
  onTimeframeChange,
  candles,
  meta,
  analysis,
  activeStrategy,
  settings,
  onSettingsPatch,
  selectedSignal,
  onSelectSignal,
  loading,
}) => {
  const engineKey: 'ict' | 'smc' | 'second_entry' =
    activeStrategy?.id === 'smc'
      ? 'smc'
      : activeStrategy?.id === 'second_entry'
      ? 'second_entry'
      : activeStrategy?.spec?.baseEngine === 'smc'
      ? 'smc'
      : activeStrategy?.spec?.baseEngine === 'second_entry'
      ? 'second_entry'
      : 'ict';
  const overlayConfig = STRATEGY_OVERLAY_CONFIG[engineKey];
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const [chartType, setChartType] = useState<'candles' | 'line'>('candles');
  const [showCrosshair, setShowCrosshair] = useState(true);
  const [showOverlayMenu, setShowOverlayMenu] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [canvasSize, setCanvasSize] = useState({ width: 900, height: 420 });

  // Viewport window over candles[]
  const [visibleCount, setVisibleCount] = useState(90);
  const [endOffset, setEndOffset] = useState(0); // 0 = anchored to rightmost latest bar

  // Pointer drag / crosshair state
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [hoverY, setHoverY] = useState<number | null>(null);
  const dragState = useRef<{ active: boolean; startX: number; startOffset: number }>({
    active: false,
    startX: 0,
    startOffset: 0,
  });

  // Reset scroll offset on instrument/timeframe switch
  useEffect(() => {
    setEndOffset(0);
    setVisibleCount(Math.min(Math.max(candles.length || 90, 40), 100));
  }, [symbol, timeframe]);

  // Responsive canvas resize observer
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const obs = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect && rect.width > 0 && rect.height > 0) {
        setCanvasSize({ width: Math.floor(rect.width), height: Math.floor(rect.height) });
      }
    });
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  const visibleSlice = useMemo(() => {
    if (!candles.length) return { data: [] as Candle[], startIdx: 0, endIdx: 0 };
    const count = Math.max(25, Math.min(candles.length, visibleCount));
    const maxOffset = Math.max(0, candles.length - count);
    const safeOffset = Math.max(0, Math.min(maxOffset, endOffset));
    const endIdx = candles.length - safeOffset;
    const startIdx = Math.max(0, endIdx - count);
    return { data: candles.slice(startIdx, endIdx), startIdx, endIdx };
  }, [candles, visibleCount, endOffset]);

  const activeCandle = useMemo(() => {
    if (hoverIdx !== null && visibleSlice.data[hoverIdx]) return visibleSlice.data[hoverIdx];
    return candles[candles.length - 1] || null;
  }, [hoverIdx, visibleSlice.data, candles]);

  const priceDelta = useMemo(() => {
    if (!activeCandle) return { diff: 0, pct: 0 };
    const diff = activeCandle.close - activeCandle.open;
    const pct = activeCandle.open ? (diff / activeCandle.open) * 100 : 0;
    return { diff, pct };
  }, [activeCandle]);

  // Active signal for Entry/SL/TP projection
  const focusSignal = useMemo(() => {
    if (selectedSignal && selectedSignal.instrument === symbol) return selectedSignal;
    if (!analysis?.signals.length) return null;
    return analysis.signals[analysis.signals.length - 1];
  }, [selectedSignal, symbol, analysis?.signals]);

  // Click detection on signal markers
  const signalHitboxesRef = useRef<Array<{ x: number; y: number; w: number; h: number; signal: SignalRecord }>>([]);

  // ======================== MAIN CANVAS DRAW ========================
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const W = canvasSize.width;
    const H = canvasSize.height;
    canvas.width = Math.floor(W * dpr);
    canvas.height = Math.floor(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Clear with deep midnight navy gradient
    const bgGrad = ctx.createLinearGradient(0, 0, 0, H);
    bgGrad.addColorStop(0, '#071024');
    bgGrad.addColorStop(1, '#040a16');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    const data = visibleSlice.data;
    if (data.length === 0) {
      ctx.fillStyle = '#94a3b8';
      ctx.font = '500 13px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(
        loading ? 'Chargement des chandeliers réels...' : 'Aucune donnée de marché disponible pour cette sélection.',
        W / 2,
        H / 2
      );
      return;
    }

    const padRight = 76;
    const padLeft = 10;
    const padTop = 26;
    const padBottom = 26;
    const volHeight = Math.max(54, Math.floor((H - padTop - padBottom) * 0.2));
    const priceHeight = H - padTop - padBottom - volHeight - 10;
    const plotW = W - padLeft - padRight;
    const priceBottom = padTop + priceHeight;
    const volTop = priceBottom + 10;
    const volBottom = H - padBottom;

    // Price scale bounds
    let minP = Math.min(...data.map((c) => c.low));
    let maxP = Math.max(...data.map((c) => c.high));

    // Include focusSignal SL/TP if reasonably close
    if (settings.showSignalLevels && focusSignal) {
      const prices = [focusSignal.entryPrice, focusSignal.stopLoss, focusSignal.tp1];
      for (const p of prices) {
        if (Math.abs(p - (minP + maxP) / 2) <= (maxP - minP) * 1.4) {
          minP = Math.min(minP, p);
          maxP = Math.max(maxP, p);
        }
      }
    }

    const range = Math.max(0.0001, maxP - minP);
    minP -= range * 0.08;
    maxP += range * 0.08;
    const totalRange = maxP - minP;

    const maxVol = Math.max(1, ...data.map((c) => c.volume));
    const stepX = plotW / data.length;
    const candleW = Math.max(2, Math.min(14, stepX * 0.64));

    const yForPrice = (p: number) => padTop + ((maxP - p) / totalRange) * priceHeight;
    const xForIdx = (i: number) => padLeft + (i + 0.5) * stepX;

    // Helper: map unix time to x coordinate (clamped to plot)
    const timeToX = (t: number) => {
      if (t <= data[0].time) return padLeft;
      if (t >= data[data.length - 1].time) return padLeft + plotW;
      let lo = 0;
      let hi = data.length - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (data[mid].time < t) lo = mid + 1;
        else hi = mid;
      }
      return xForIdx(lo);
    };

    // Grid lines
    ctx.strokeStyle = 'rgba(56, 130, 246, 0.09)';
    ctx.lineWidth = 1;
    const hSteps = 6;
    const decimals = getDecimals(symbol);
    ctx.font = '500 11px "JetBrains Mono", monospace';
    ctx.textAlign = 'left';

    for (let i = 0; i <= hSteps; i++) {
      const y = padTop + (priceHeight / hSteps) * i;
      const priceVal = maxP - (totalRange / hSteps) * i;
      ctx.beginPath();
      ctx.moveTo(padLeft, y);
      ctx.lineTo(padLeft + plotW, y);
      ctx.stroke();

      ctx.fillStyle = '#8aa1c7';
      ctx.fillText(priceVal.toFixed(decimals), padLeft + plotW + 8, y + 4);
    }

    // Vertical time grid
    const vSteps = Math.max(4, Math.min(8, Math.floor(plotW / 120)));
    const stride = Math.max(1, Math.floor(data.length / vSteps));
    ctx.textAlign = 'center';
    for (let i = 0; i < data.length; i += stride) {
      const x = xForIdx(i);
      ctx.beginPath();
      ctx.moveTo(x, padTop);
      ctx.lineTo(x, volBottom);
      ctx.stroke();

      const isHigherTf = timeframe === '4h' || timeframe === '1h' || timeframe === '30m';
      const label = formatChartAxisTime(data[i].time, isHigherTf);
      ctx.fillStyle = '#8aa1c7';
      ctx.fillText(label, x, H - 8);
    }

    // Separator between price & volume
    ctx.strokeStyle = 'rgba(56, 130, 246, 0.16)';
    ctx.beginPath();
    ctx.moveTo(padLeft, volTop - 5);
    ctx.lineTo(padLeft + plotW, volTop - 5);
    ctx.stroke();

    // Volume axis labels
    ctx.textAlign = 'left';
    ctx.fillStyle = '#6f87ad';
    const volLabel = maxVol >= 1000 ? `${(maxVol / 1000).toFixed(1)}K` : String(maxVol);
    ctx.fillText(volLabel, padLeft + plotW + 8, volTop + 10);
    ctx.fillText('0', padLeft + plotW + 8, volBottom - 2);

    // ======================== STRATEGY OVERLAYS (INDEPENDENT TOGGLES) ========================
    if (analysis) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(padLeft, padTop, plotW, priceHeight);
      ctx.clip();

      const occupiedLabels: Array<{ x1: number; x2: number; y1: number; y2: number }> = [];
      const canPlaceLabel = (x1: number, x2: number, y1: number, y2: number) => {
        for (const r of occupiedLabels) {
          if (x1 < r.x2 && x2 > r.x1 && y1 < r.y2 && y2 > r.y1) return false;
        }
        occupiedLabels.push({ x1, x2, y1, y2 });
        return true;
      };

      // Zones: each category gated independently so hiding Supply/Demand never hides OB or FVG
      for (const z of analysis.zones) {
        const isOb = z.kind.startsWith('order_block') || z.kind.startsWith('breaker');
        const isFvg = z.kind.startsWith('fvg');
        const isSD = z.kind === 'supply_zone' || z.kind === 'demand_zone';
        if (isOb && !settings.showOrderBlocks) continue;
        if (isFvg && !settings.showFvg) continue;
        if (isSD && !settings.showZones) continue;
        if (!isOb && !isFvg && !isSD && !settings.showZones) continue;

        if (z.endTime < data[0].time || z.startTime > data[data.length - 1].time) continue;
        const x1 = Math.max(padLeft, timeToX(z.startTime));
        const x2 = Math.min(padLeft + plotW, timeToX(z.endTime));
        const yTop = yForPrice(z.topPrice);
        const yBot = yForPrice(z.bottomPrice);
        const h = Math.max(4, yBot - yTop);
        const w = Math.max(12, x2 - x1);

        ctx.fillStyle = z.color;
        ctx.fillRect(x1, yTop, w, h);

        ctx.strokeStyle = z.borderColor;
        ctx.lineWidth = 1;
        ctx.setLineDash(z.dashed ? [4, 3] : []);
        ctx.strokeRect(x1, yTop, w, h);
        ctx.setLineDash([]);

        if (w > 54 && h >= 12) {
          ctx.font = '600 10px "Plus Jakarta Sans", sans-serif';
          const tw = ctx.measureText(z.label).width;
          const lx2 = x1 + w - 6;
          const lx1 = lx2 - tw;
          const ly = yTop + Math.min(h - 3, 12);
          if (canPlaceLabel(lx1 - 2, lx2 + 2, ly - 10, ly + 2)) {
            ctx.fillStyle = z.borderColor;
            ctx.textAlign = 'right';
            ctx.fillText(z.label, lx2, ly);
          }
        }
      }

      // Lines: PDH/PDL/PWH/PWL + EQ 50%, EQH/EQL, EMA — each independently controlled
      for (const ln of analysis.lines) {
        const isPdh =
          ln.kind === 'pdh' ||
          ln.kind === 'pdl' ||
          ln.kind === 'pwh' ||
          ln.kind === 'pwl' ||
          ln.kind === 'premium_discount';
        const isLiq = ln.kind === 'liquidity_sweep_high' || ln.kind === 'liquidity_sweep_low';
        const isTrend = ln.kind === 'trend_line';
        if (isPdh && !settings.showPdhPdl) continue;
        if (isLiq && !settings.showLiquidity) continue;
        if (isTrend && !settings.showStructure) continue;
        if (!isPdh && !isLiq && !isTrend && !settings.showZones) continue;
        if (ln.price < minP || ln.price > maxP) continue;

        const y = yForPrice(ln.price);
        const x1 = Math.max(padLeft, timeToX(ln.startTime));
        const x2 = Math.min(padLeft + plotW, timeToX(ln.endTime));
        ctx.strokeStyle = ln.color;
        ctx.lineWidth = 1;
        ctx.setLineDash(ln.dashed ? [5, 4] : []);
        ctx.beginPath();
        ctx.moveTo(x1, y);
        ctx.lineTo(x2, y);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.font = '600 10px "JetBrains Mono", monospace';
        const tw = ctx.measureText(ln.label).width;
        if (canPlaceLabel(x1 + 2, x1 + 6 + tw, y - 13, y - 1)) {
          ctx.fillStyle = ln.color;
          ctx.textAlign = 'left';
          ctx.fillText(ln.label, x1 + 4, y - 4);
        }
      }

      ctx.restore();
    }

    // ======================== FOCUS SIGNAL ENTRY / SL / TP ========================
    if (settings.showSignalLevels && focusSignal) {
      const levels = [
        { p: focusSignal.entryPrice, color: '#38bdf8', label: `Entrée ${formatPrice(focusSignal.entryPrice, symbol)}` },
        { p: focusSignal.stopLoss, color: '#ef4444', label: `SL ${formatPrice(focusSignal.stopLoss, symbol)}` },
        { p: focusSignal.tp1, color: '#10b981', label: `TP1 ${formatPrice(focusSignal.tp1, symbol)}` },
        { p: focusSignal.tp2, color: '#059669', label: `TP2 ${formatPrice(focusSignal.tp2, symbol)}` },
      ];
      ctx.save();
      ctx.beginPath();
      ctx.rect(padLeft, padTop, plotW, priceHeight);
      ctx.clip();
      const startX = Math.max(padLeft, timeToX(focusSignal.timestamp));
      for (const lv of levels) {
        if (lv.p < minP || lv.p > maxP) continue;
        const y = yForPrice(lv.p);
        ctx.strokeStyle = lv.color;
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(startX, y);
        ctx.lineTo(padLeft + plotW, y);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.fillStyle = lv.color;
        ctx.font = '600 10px "JetBrains Mono", monospace';
        ctx.textAlign = 'right';
        ctx.fillText(lv.label, padLeft + plotW - 6, y - 3);
      }
      ctx.restore();
    }

    // ======================== VOLUME BARS ========================
    for (let i = 0; i < data.length; i++) {
      const c = data[i];
      const x = xForIdx(i);
      const isUp = c.close >= c.open;
      const barH = Math.max(1, (c.volume / maxVol) * (volBottom - volTop - 4));
      ctx.fillStyle = isUp ? 'rgba(0, 200, 150, 0.52)' : 'rgba(240, 68, 82, 0.52)';
      ctx.fillRect(x - candleW / 2, volBottom - barH, candleW, barH);
    }

    // ======================== CANDLESTICKS OR LINE ========================
    if (chartType === 'candles') {
      for (let i = 0; i < data.length; i++) {
        const c = data[i];
        const x = xForIdx(i);
        const isUp = c.close >= c.open;
        const col = isUp ? '#00c896' : '#f04452';
        const yHigh = yForPrice(c.high);
        const yLow = yForPrice(c.low);
        const yOpen = yForPrice(c.open);
        const yClose = yForPrice(c.close);

        // Wick
        ctx.strokeStyle = col;
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        ctx.moveTo(x, yHigh);
        ctx.lineTo(x, yLow);
        ctx.stroke();

        // Body
        const bodyTop = Math.min(yOpen, yClose);
        const bodyH = Math.max(1.5, Math.abs(yClose - yOpen));
        ctx.fillStyle = col;
        ctx.fillRect(x - candleW / 2, bodyTop, candleW, bodyH);
      }
    } else {
      ctx.strokeStyle = '#22d3ee';
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let i = 0; i < data.length; i++) {
        const x = xForIdx(i);
        const y = yForPrice(data[i].close);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }

    // ======================== STRUCTURE & SWEEP MARKERS (INDEPENDENT + ANTI-OVERLAP) ========================
    if (analysis && (settings.showStructure || settings.showLiquidity)) {
      const markerBoxes: Array<{ x1: number; x2: number; y1: number; y2: number }> = [];
      ctx.font = '700 9px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      for (const m of analysis.markers) {
        if (m.time < data[0].time || m.time > data[data.length - 1].time) continue;
        const isLiq = m.kind.startsWith('liquidity');
        if (isLiq && !settings.showLiquidity) continue;
        if (!isLiq && !settings.showStructure) continue;
        const x = timeToX(m.time);
        const y = yForPrice(m.price) + (m.direction === 'up' ? 14 : -10);
        if (y < padTop + 8 || y > priceBottom - 6) continue;

        const halfW = ctx.measureText(m.label).width / 2 + 3;
        const box = { x1: x - halfW, x2: x + halfW, y1: y - 9, y2: y + 2 };
        const overlaps = markerBoxes.some(
          (r) => box.x1 < r.x2 && box.x2 > r.x1 && box.y1 < r.y2 && box.y2 > r.y1
        );
        if (overlaps) continue;
        markerBoxes.push(box);

        ctx.fillStyle = m.color;
        ctx.fillText(m.label, x, y);
      }
    }

    // ======================== BUY / SELL SIGNAL BADGES ========================
    const hitboxes: typeof signalHitboxesRef.current = [];
    if (analysis) {
      for (const sig of analysis.signals) {
        if (sig.timestamp < data[0].time || sig.timestamp > data[data.length - 1].time) continue;
        const idx = data.findIndex((c) => c.time >= sig.timestamp);
        if (idx === -1) continue;
        const c = data[idx];
        const x = xForIdx(idx);
        const isBuy = sig.direction === 'BUY';
        const anchorY = isBuy ? yForPrice(c.low) + 8 : yForPrice(c.high) - 8;

        // Arrow triangle
        ctx.fillStyle = isBuy ? '#10b981' : '#ef4444';
        ctx.beginPath();
        if (isBuy) {
          ctx.moveTo(x, anchorY - 4);
          ctx.lineTo(x - 6, anchorY + 7);
          ctx.lineTo(x + 6, anchorY + 7);
        } else {
          ctx.moveTo(x, anchorY + 4);
          ctx.lineTo(x - 6, anchorY - 7);
          ctx.lineTo(x + 6, anchorY - 7);
        }
        ctx.closePath();
        ctx.fill();

        // Rounded signal label matching reference image
        const label = isBuy ? 'Buy Signal' : 'Sell Signal';
        ctx.font = '700 10px "Plus Jakarta Sans", sans-serif';
        const tw = ctx.measureText(label).width;
        const bw = tw + 14;
        const bh = 18;
        const bx = Math.max(padLeft + 2, Math.min(padLeft + plotW - bw - 2, x - bw / 2));
        const by = isBuy
          ? Math.min(priceBottom - bh - 2, anchorY + 9)
          : Math.max(padTop + 2, anchorY - bh - 9);

        ctx.fillStyle = isBuy ? 'rgba(6, 95, 70, 0.94)' : 'rgba(127, 29, 29, 0.94)';
        ctx.strokeStyle = isBuy ? '#10b981' : '#ef4444';
        ctx.lineWidth = focusSignal?.id === sig.id ? 2 : 1;
        ctx.beginPath();
        ctx.roundRect(bx, by, bw, bh, 4);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#f8fafc';
        ctx.textAlign = 'center';
        ctx.fillText(label, bx + bw / 2, by + 12.5);

        hitboxes.push({ x: bx, y: by, w: bw, h: bh, signal: sig });
      }
    }
    signalHitboxesRef.current = hitboxes;

    // ======================== CURRENT PRICE LINE & BADGE ========================
    const lastPrice = meta?.lastPrice ?? data[data.length - 1].close;
    if (lastPrice >= minP && lastPrice <= maxP) {
      const py = yForPrice(lastPrice);
      ctx.strokeStyle = '#00c896';
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(padLeft, py);
      ctx.lineTo(padLeft + plotW, py);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = '#00b386';
      ctx.beginPath();
      ctx.roundRect(padLeft + plotW + 2, py - 10, padRight - 6, 20, 4);
      ctx.fill();
      ctx.fillStyle = '#04120e';
      ctx.font = '700 11px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(lastPrice.toFixed(decimals), padLeft + plotW + (padRight - 2) / 2, py + 4);
    }

    // ======================== CROSSHAIR ========================
    if (showCrosshair && hoverIdx !== null && data[hoverIdx] && hoverY !== null) {
      const hx = xForIdx(hoverIdx);
      const hy = Math.max(padTop, Math.min(volBottom, hoverY));
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(hx, padTop);
      ctx.lineTo(hx, volBottom);
      ctx.moveTo(padLeft, hy);
      ctx.lineTo(padLeft + plotW, hy);
      ctx.stroke();
      ctx.setLineDash([]);

      if (hy <= priceBottom) {
        const hoverPrice = maxP - ((hy - padTop) / priceHeight) * totalRange;
        ctx.fillStyle = '#1e3a8a';
        ctx.beginPath();
        ctx.roundRect(padLeft + plotW + 2, hy - 9, padRight - 6, 18, 3);
        ctx.fill();
        ctx.fillStyle = '#e2e8f0';
        ctx.font = '600 10px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.fillText(hoverPrice.toFixed(decimals), padLeft + plotW + (padRight - 2) / 2, hy + 3.5);
      }

      // Timestamp pill at bottom
      const timeStr = formatShortDateTime(data[hoverIdx].time);
      const tw = ctx.measureText(timeStr).width + 14;
      const tx = Math.max(padLeft, Math.min(padLeft + plotW - tw, hx - tw / 2));
      ctx.fillStyle = '#1e3a8a';
      ctx.beginPath();
      ctx.roundRect(tx, H - 20, tw, 17, 3);
      ctx.fill();
      ctx.fillStyle = '#f1f5f9';
      ctx.font = '600 10px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(timeStr, tx + tw / 2, H - 8);
    }

    // Small volume readout inside chart matching reference
    ctx.textAlign = 'left';
    ctx.font = '600 11px "JetBrains Mono", monospace';
    ctx.fillStyle = '#94a3b8';
    const curVol = activeCandle?.volume ?? 0;
    ctx.fillText(`Volume `, padLeft + 8, volTop + 12);
    ctx.fillStyle = '#00d4a1';
    ctx.fillText(curVol.toLocaleString('fr-FR'), padLeft + 58, volTop + 12);
  }, [
    canvasSize,
    visibleSlice,
    symbol,
    timeframe,
    chartType,
    showCrosshair,
    hoverIdx,
    hoverY,
    analysis,
    settings,
    focusSignal,
    meta,
    loading,
    activeCandle,
  ]);

  // Pointer interactions (zoom, pan, crosshair, signal click)
  const handleWheel = useCallback(
    (e: React.WheelEvent<HTMLCanvasElement>) => {
      e.preventDefault();
      const delta = e.deltaY > 0 ? 12 : -12;
      setVisibleCount((prev) => Math.max(25, Math.min(Math.max(40, candles.length), prev + delta)));
    },
    [candles.length]
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    // Check if user clicked on a Buy/Sell signal badge
    for (const hb of signalHitboxesRef.current) {
      if (x >= hb.x && x <= hb.x + hb.w && y >= hb.y && y <= hb.y + hb.h) {
        onSelectSignal(hb.signal);
        return;
      }
    }

    dragState.current = { active: true, startX: e.clientX, startOffset: endOffset };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const plotW = Math.max(1, canvasSize.width - 86);
    const relX = x - 10;

    if (dragState.current.active) {
      const dx = e.clientX - dragState.current.startX;
      const barShift = Math.round((dx / plotW) * visibleSlice.data.length);
      const maxOffset = Math.max(0, candles.length - Math.min(visibleCount, candles.length));
      setEndOffset(Math.max(0, Math.min(maxOffset, dragState.current.startOffset + barShift)));
      return;
    }

    if (relX >= 0 && relX <= plotW && visibleSlice.data.length > 0) {
      const idx = Math.floor((relX / plotW) * visibleSlice.data.length);
      setHoverIdx(Math.max(0, Math.min(visibleSlice.data.length - 1, idx)));
      setHoverY(y);
    } else {
      setHoverIdx(null);
      setHoverY(null);
    }
  };

  const handlePointerUp = () => {
    dragState.current.active = false;
  };

  return (
    <div
      className={`panel-surface rounded-xl flex flex-col overflow-hidden ${
        isFullscreen ? 'fixed inset-3 z-50' : 'h-full min-h-[430px]'
      }`}
    >
      {/* Chart Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-blue-500/20 bg-[#0a142b]/80">
        <div className="flex items-center gap-1.5 flex-wrap">
          <div className="flex items-center bg-[#060d1f] rounded-lg p-0.5 border border-blue-500/20">
            <button
              type="button"
              onClick={() => setChartType('candles')}
              title="Chandeliers japonais"
              className={`p-1.5 rounded-md transition-colors ${
                chartType === 'candles' ? 'bg-blue-600/30 text-cyan-300' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <CandlestickChart className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setChartType('line')}
              title="Ligne de clôture"
              className={`p-1.5 rounded-md transition-colors ${
                chartType === 'line' ? 'bg-blue-600/30 text-cyan-300' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <LineChart className="w-4 h-4" />
            </button>
          </div>

          <div className="h-4 w-px bg-blue-500/20 mx-0.5" />

          {/* Timeframe Selector */}
          <div className="flex items-center gap-0.5 bg-[#060d1f] rounded-lg p-0.5 border border-blue-500/20">
            {timeframes.map((tf) => (
              <button
                key={tf}
                type="button"
                onClick={() => onTimeframeChange(tf)}
                className={`px-2 py-1 text-[11px] font-semibold font-mono-num rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  timeframe === tf
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-white/5'
                }`}
              >
                {tf}
              </button>
            ))}
          </div>
        </div>

        {/* Right tools */}
        <div className="flex items-center gap-1 relative">
          <button
            type="button"
            onClick={() => setShowCrosshair((v) => !v)}
            title="Réticule"
            className={`p-1.5 rounded-md border transition-colors ${
              showCrosshair
                ? 'border-cyan-500/40 bg-cyan-500/15 text-cyan-300'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Crosshair className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setVisibleCount((prev) => Math.max(25, prev - 15))}
            title="Zoom avant"
            className="p-1.5 rounded-md text-slate-400 hover:text-slate-100 hover:bg-white/5"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setVisibleCount((prev) => Math.min(Math.max(40, candles.length), prev + 15))}
            title="Zoom arrière"
            className="p-1.5 rounded-md text-slate-400 hover:text-slate-100 hover:bg-white/5"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          {endOffset > 0 && (
            <button
              type="button"
              onClick={() => setEndOffset(0)}
              title="Revenir à la dernière bougie"
              className="px-2 py-1 rounded-md bg-cyan-500/20 border border-cyan-400/40 text-cyan-200 text-[10px] font-semibold hover:bg-cyan-500/30 whitespace-nowrap"
            >
              Dernière bougie →
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setEndOffset(0);
              setVisibleCount(Math.min(Math.max(candles.length || 90, 40), 100));
            }}
            title="Recentrer et réinitialiser le zoom"
            className="p-1.5 rounded-md text-slate-400 hover:text-slate-100 hover:bg-white/5"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setShowOverlayMenu((v) => !v)}
            title="Calques & annotations"
            className={`p-1.5 rounded-md border transition-colors ${
              showOverlayMenu
                ? 'border-blue-400/50 bg-blue-600/20 text-blue-200'
                : 'border-transparent text-slate-400 hover:text-slate-100 hover:bg-white/5'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setIsFullscreen((v) => !v)}
            title={isFullscreen ? 'Quitter plein écran' : 'Plein écran'}
            className="p-1.5 rounded-md text-slate-400 hover:text-slate-100 hover:bg-white/5"
          >
            {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>

          {showOverlayMenu && (
            <div className="absolute right-0 top-9 z-30 w-60 panel-surface-elevated rounded-lg p-3 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2 pb-1 border-b border-blue-500/20">
                <span className="font-semibold text-slate-200">Annotations</span>
                <span className="text-[10px] font-mono-num text-cyan-300 truncate">
                  {activeStrategy?.shortName || activeStrategy?.name || engineKey.toUpperCase()}
                </span>
              </div>
              {overlayConfig.options.map(({ key, label }) => (
                <label key={key} className="flex items-center justify-between gap-2 cursor-pointer text-slate-300 hover:text-white">
                  <span>{label}</span>
                  <input
                    type="checkbox"
                    checked={Boolean(settings[key])}
                    onChange={(e) => onSettingsPatch({ [key]: e.target.checked })}
                    className="accent-blue-500 rounded shrink-0"
                  />
                </label>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Live OHLC Header & Legend */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 bg-[#071024] border-b border-blue-500/10 text-xs">
        <div className="flex items-center gap-3 flex-wrap font-mono-num">
          <span className="font-bold text-slate-100 text-sm">
            {symbol} <span className="text-slate-500">·</span> {timeframe}
          </span>
          {activeCandle && (
            <>
              <span className="text-slate-400">
                O <span className="text-emerald-400">{formatPrice(activeCandle.open, symbol)}</span>
              </span>
              <span className="text-slate-400">
                H <span className="text-emerald-400">{formatPrice(activeCandle.high, symbol)}</span>
              </span>
              <span className="text-slate-400">
                L <span className="text-emerald-400">{formatPrice(activeCandle.low, symbol)}</span>
              </span>
              <span className="text-slate-400">
                C <span className="text-slate-100 font-semibold">{formatPrice(activeCandle.close, symbol)}</span>
              </span>
              <span className={priceDelta.diff >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                {priceDelta.diff >= 0 ? '+' : ''}
                {priceDelta.diff.toFixed(getDecimals(symbol))} ({priceDelta.pct >= 0 ? '+' : ''}
                {priceDelta.pct.toFixed(2)}%)
              </span>
              <span className="text-[11px] text-slate-400 border-l border-blue-500/20 pl-2.5">
                {hoverIdx !== null ? 'Bougie : ' : 'Dernière bougie : '}
                <span className="text-slate-200">{formatShortDateTime(activeCandle.time)}</span>
                <span className="text-slate-500"> (Maroc)</span>
              </span>
            </>
          )}
        </div>

        {/* Compact legend matching active strategy */}
        <div className="hidden sm:flex items-center gap-3 text-[11px] text-slate-400">
          {overlayConfig.legend.map((item) => (
            <span key={item.label} className="flex items-center gap-1.5">
              {item.dashed ? (
                <span className={`w-2.5 h-0.5 border-t border-dashed inline-block ${item.colorClass}`} />
              ) : (
                <span className={`w-2.5 h-1.5 rounded-sm inline-block ${item.colorClass}`} />
              )}
              {item.label}
            </span>
          ))}
        </div>
      </div>

      {/* Canvas Container */}
      <div ref={containerRef} className="relative flex-1 w-full min-h-[340px] cursor-crosshair select-none">
        <canvas
          ref={canvasRef}
          onWheel={handleWheel}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerLeave={() => {
            dragState.current.active = false;
            setHoverIdx(null);
            setHoverY(null);
          }}
          className="w-full h-full block touch-none"
        />
      </div>
    </div>
  );
};
