import { INSTRUMENTS, roundToTick } from '../instruments.js';
import type {
  Candle,
  FeedMode,
  InstrumentSymbol,
  SignalDirection,
  SignalOutcome,
  SignalRecord,
  SignalStage,
  StrategyId,
  Timeframe,
} from '../../src/shared/types.js';

export interface SwingPoint {
  index: number;
  time: number;
  price: number;
  type: 'high' | 'low';
}

export function computeATR(candles: Candle[], period = 14): number[] {
  const atr: number[] = new Array(candles.length).fill(0);
  if (candles.length === 0) return atr;
  const trs: number[] = [];
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    if (i === 0) {
      trs.push(c.high - c.low);
    } else {
      const prev = candles[i - 1].close;
      trs.push(Math.max(c.high - c.low, Math.abs(c.high - prev), Math.abs(c.low - prev)));
    }
  }
  let sum = 0;
  for (let i = 0; i < trs.length; i++) {
    if (i < period) {
      sum += trs[i];
      atr[i] = sum / (i + 1);
    } else {
      atr[i] = (atr[i - 1] * (period - 1) + trs[i]) / period;
    }
  }
  return atr;
}

export function computeEMA(candles: Candle[], period = 21): number[] {
  const ema: number[] = new Array(candles.length).fill(0);
  if (candles.length === 0) return ema;
  const k = 2 / (period + 1);
  ema[0] = candles[0].close;
  for (let i = 1; i < candles.length; i++) {
    ema[i] = candles[i].close * k + ema[i - 1] * (1 - k);
  }
  return ema;
}

export function detectSwings(candles: Candle[], length = 4): SwingPoint[] {
  const swings: SwingPoint[] = [];
  for (let i = length; i < candles.length - length; i++) {
    let isHigh = true;
    let isLow = true;
    const cur = candles[i];
    for (let j = i - length; j <= i + length; j++) {
      if (j === i) continue;
      if (candles[j].high >= cur.high) isHigh = false;
      if (candles[j].low <= cur.low) isLow = false;
    }
    if (isHigh) {
      swings.push({ index: i, time: cur.time, price: cur.high, type: 'high' });
    }
    if (isLow) {
      swings.push({ index: i, time: cur.time, price: cur.low, type: 'low' });
    }
  }
  return swings;
}

/**
 * Determine active ICT Kill Zone in UTC (winter EST = UTC-5 approximate standard windows).
 * London: 07:00-10:00 UTC | NY AM: 13:30-16:00 UTC | NY PM: 18:30-20:00 UTC
 */
export function getKillZone(unixSec: number): string | null {
  const d = new Date(unixSec * 1000);
  const mins = d.getUTCHours() * 60 + d.getUTCMinutes();
  if (mins >= 7 * 60 && mins < 10 * 60) return 'London Kill Zone';
  if (mins >= 13 * 60 + 30 && mins < 16 * 60) return 'NY AM Kill Zone';
  if (mins >= 18 * 60 + 30 && mins < 20 * 60) return 'NY PM Kill Zone';
  return null;
}

export interface SessionLevels {
  pdh: number | null;
  pdl: number | null;
  pwh: number | null;
  pwl: number | null;
}

export function computeSessionLevels(candles: Candle[]): SessionLevels {
  if (candles.length < 10) return { pdh: null, pdl: null, pwh: null, pwl: null };
  const lastTime = candles[candles.length - 1].time;
  const lastDate = new Date(lastTime * 1000);
  const curDayKey = lastDate.toISOString().slice(0, 10);

  const byDay = new Map<string, { high: number; low: number }>();
  for (const c of candles) {
    const dk = new Date(c.time * 1000).toISOString().slice(0, 10);
    const ex = byDay.get(dk);
    if (!ex) {
      byDay.set(dk, { high: c.high, low: c.low });
    } else {
      ex.high = Math.max(ex.high, c.high);
      ex.low = Math.min(ex.low, c.low);
    }
  }

  const days = Array.from(byDay.keys()).sort();
  const prevDays = days.filter((d) => d < curDayKey);
  const prevDayKey = prevDays.length > 0 ? prevDays[prevDays.length - 1] : days[0];
  const pd = byDay.get(prevDayKey);

  // Previous week (approx 5 trading sessions before current day if available)
  const earlierCandles = candles.filter((c) => lastTime - c.time >= 86400 && lastTime - c.time <= 86400 * 8);
  const pwh = earlierCandles.length ? Math.max(...earlierCandles.map((c) => c.high)) : null;
  const pwl = earlierCandles.length ? Math.min(...earlierCandles.map((c) => c.low)) : null;

  return {
    pdh: pd ? pd.high : null,
    pdl: pd ? pd.low : null,
    pwh,
    pwl,
  };
}

/**
 * Evaluate signal outcome strictly against subsequent REAL OHLC candles.
 * Conservative rule: if both SL and TP1 are touched on the exact same candle,
 * record SL_HIT so we never overstate theoretical win rate.
 */
export function evaluateSignalOutcome(
  candles: Candle[],
  signalIndex: number,
  direction: SignalDirection,
  entry: number,
  sl: number,
  tp1: number,
  tp2: number,
  symbol: InstrumentSymbol,
  maxHoldBars = 60
): {
  outcome: SignalOutcome;
  stage: SignalStage;
  resultPoints: number;
  theoreticalUsd: number;
  resolvedAt?: string;
  resolvedPrice?: number;
} {
  const cfg = INSTRUMENTS[symbol];
  let tp1Reached = false;

  for (let i = signalIndex + 1; i < candles.length && i <= signalIndex + maxHoldBars; i++) {
    const c = candles[i];
    if (direction === 'BUY') {
      const hitSL = c.low <= sl;
      const hitTP2 = c.high >= tp2;
      const hitTP1 = c.high >= tp1;

      if (hitSL && !tp1Reached) {
        const pts = roundToTick(sl - entry, symbol);
        return {
          outcome: 'SL_HIT',
          stage: 'CONFIRMED',
          resultPoints: pts,
          theoreticalUsd: Number((pts * cfg.pointValue).toFixed(2)),
          resolvedAt: new Date(c.time * 1000).toISOString(),
          resolvedPrice: sl,
        };
      }
      if (hitTP2) {
        const pts = roundToTick(tp2 - entry, symbol);
        return {
          outcome: 'TP2_HIT',
          stage: 'CONFIRMED',
          resultPoints: pts,
          theoreticalUsd: Number((pts * cfg.pointValue).toFixed(2)),
          resolvedAt: new Date(c.time * 1000).toISOString(),
          resolvedPrice: tp2,
        };
      }
      if (hitTP1) {
        tp1Reached = true;
      }
      if (tp1Reached && c.low <= entry) {
        // Closed at TP1 conservative lock if price retraced back to entry after TP1
        const pts = roundToTick(tp1 - entry, symbol);
        return {
          outcome: 'TP1_HIT',
          stage: 'CONFIRMED',
          resultPoints: pts,
          theoreticalUsd: Number((pts * cfg.pointValue).toFixed(2)),
          resolvedAt: new Date(c.time * 1000).toISOString(),
          resolvedPrice: tp1,
        };
      }
    } else {
      const hitSL = c.high >= sl;
      const hitTP2 = c.low <= tp2;
      const hitTP1 = c.low <= tp1;

      if (hitSL && !tp1Reached) {
        const pts = roundToTick(entry - sl, symbol);
        return {
          outcome: 'SL_HIT',
          stage: 'CONFIRMED',
          resultPoints: pts,
          theoreticalUsd: Number((pts * cfg.pointValue).toFixed(2)),
          resolvedAt: new Date(c.time * 1000).toISOString(),
          resolvedPrice: sl,
        };
      }
      if (hitTP2) {
        const pts = roundToTick(entry - tp2, symbol);
        return {
          outcome: 'TP2_HIT',
          stage: 'CONFIRMED',
          resultPoints: pts,
          theoreticalUsd: Number((pts * cfg.pointValue).toFixed(2)),
          resolvedAt: new Date(c.time * 1000).toISOString(),
          resolvedPrice: tp2,
        };
      }
      if (hitTP1) {
        tp1Reached = true;
      }
      if (tp1Reached && c.high >= entry) {
        const pts = roundToTick(entry - tp1, symbol);
        return {
          outcome: 'TP1_HIT',
          stage: 'CONFIRMED',
          resultPoints: pts,
          theoreticalUsd: Number((pts * cfg.pointValue).toFixed(2)),
          resolvedAt: new Date(c.time * 1000).toISOString(),
          resolvedPrice: tp1,
        };
      }
    }
  }

  if (tp1Reached) {
    const pts = roundToTick(direction === 'BUY' ? tp1 - entry : entry - tp1, symbol);
    return {
      outcome: 'TP1_HIT',
      stage: 'CONFIRMED',
      resultPoints: pts,
      theoreticalUsd: Number((pts * cfg.pointValue).toFixed(2)),
      resolvedPrice: tp1,
    };
  }

  const ageBars = candles.length - 1 - signalIndex;
  if (ageBars >= maxHoldBars) {
    const lastClose = candles[candles.length - 1].close;
    const pts = roundToTick(direction === 'BUY' ? lastClose - entry : entry - lastClose, symbol);
    return {
      outcome: 'EXPIRED',
      stage: 'CONFIRMED',
      resultPoints: pts,
      theoreticalUsd: Number((pts * cfg.pointValue).toFixed(2)),
      resolvedAt: new Date(candles[candles.length - 1].time * 1000).toISOString(),
      resolvedPrice: lastClose,
    };
  }

  const stage: SignalStage = ageBars <= 1 ? 'FORMING' : 'CONFIRMED';
  const curClose = candles[candles.length - 1].close;
  const openPts = roundToTick(direction === 'BUY' ? curClose - entry : entry - curClose, symbol);
  return {
    outcome: 'OPEN',
    stage,
    resultPoints: openPts,
    theoreticalUsd: Number((openPts * cfg.pointValue).toFixed(2)),
  };
}

export function buildSignalRecord(params: {
  candles: Candle[];
  signalIndex: number;
  instrument: InstrumentSymbol;
  timeframe: Timeframe;
  strategyId: StrategyId;
  strategyName: string;
  direction: SignalDirection;
  entryPrice: number;
  stopLoss: number;
  rr1: number;
  rr2: number;
  confidenceBreakdown: { label: string; points: number; maxPoints: number }[];
  explanation: string;
  confirmations: string[];
  invalidationConditions: string[];
  dataMode: FeedMode;
  source?: 'auto_live' | 'historical_scan';
}): SignalRecord {
  const {
    candles,
    signalIndex,
    instrument,
    timeframe,
    strategyId,
    strategyName,
    direction,
    confidenceBreakdown,
    explanation,
    confirmations,
    invalidationConditions,
    dataMode,
  } = params;

  const entry = roundToTick(params.entryPrice, instrument);
  const sl = roundToTick(params.stopLoss, instrument);
  const risk = Math.max(INSTRUMENTS[instrument].tickSize * 4, Math.abs(entry - sl));

  const tp1 = roundToTick(direction === 'BUY' ? entry + risk * params.rr1 : entry - risk * params.rr1, instrument);
  const tp2 = roundToTick(direction === 'BUY' ? entry + risk * params.rr2 : entry - risk * params.rr2, instrument);

  const candle = candles[signalIndex];
  const confidence = Math.min(
    99,
    Math.max(
      1,
      Math.round(
        (confidenceBreakdown.reduce((a, b) => a + b.points, 0) /
          Math.max(1, confidenceBreakdown.reduce((a, b) => a + b.maxPoints, 0))) *
          100
      )
    )
  );

  const evalRes = evaluateSignalOutcome(candles, signalIndex, direction, entry, sl, tp1, tp2, instrument);
  const fingerprint = `${instrument}_${timeframe}_${strategyId}_${direction}_${candle.time}`;
  const isRecent = candles.length - 1 - signalIndex <= 3;

  return {
    id: `sig_${fingerprint}`,
    fingerprint,
    instrument,
    timeframe,
    strategyId,
    strategyName,
    direction,
    stage: evalRes.stage,
    outcome: evalRes.outcome,
    entryPrice: entry,
    stopLoss: sl,
    tp1,
    tp2,
    riskReward1: Number(params.rr1.toFixed(2)),
    riskReward2: Number(params.rr2.toFixed(2)),
    confidence,
    confidenceBreakdown,
    timestamp: candle.time,
    detectedAt: new Date(candle.time * 1000).toISOString(),
    resolvedAt: evalRes.resolvedAt,
    resolvedPrice: evalRes.resolvedPrice,
    resultPoints: evalRes.resultPoints,
    theoreticalUsd: evalRes.theoreticalUsd,
    explanation,
    confirmations,
    invalidationConditions,
    source: params.source ?? (isRecent && dataMode === 'delayed' ? 'auto_live' : 'historical_scan'),
    dataMode,
  };
}
