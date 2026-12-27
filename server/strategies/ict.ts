import { roundToTick } from '../instruments.js';
import {
  buildSignalRecord,
  computeATR,
  computeSessionLevels,
  detectSwings,
  getKillZone,
} from './common.js';
import type {
  Candle,
  ChartLine,
  ChartMarker,
  ChartZone,
  FeedMode,
  InstrumentSymbol,
  SignalRecord,
  StrategyAnalysisResult,
  StrategyDefinition,
  Timeframe,
} from '../../src/shared/types.js';

export function analyzeICT(
  candles: Candle[],
  symbol: InstrumentSymbol,
  timeframe: Timeframe,
  strategy: StrategyDefinition,
  dataMode: FeedMode
): StrategyAnalysisResult {
  const swingLen = Number(strategy.parameters.swingLength ?? 4);
  const fvgMinAtrRatio = Number(strategy.parameters.fvgMinAtrRatio ?? 0.2);
  const sweepLookback = Number(strategy.parameters.sweepLookback ?? 18);
  const rr1 = Number(strategy.parameters.rr1 ?? 1.5);
  const rr2 = Number(strategy.parameters.rr2 ?? 2.5);
  const minConfidence = Number(strategy.parameters.minConfidence ?? 60);
  const usePremiumDiscount = Boolean(strategy.parameters.usePremiumDiscount ?? true);

  const zones: ChartZone[] = [];
  const lines: ChartLine[] = [];
  const markers: ChartMarker[] = [];
  const signals: SignalRecord[] = [];
  const rejectedSetups: StrategyAnalysisResult['rejectedSetups'] = [];

  if (candles.length < 30) {
    return {
      strategyId: strategy.id,
      strategyName: strategy.name,
      symbol,
      timeframe,
      trend: 'neutral',
      zonePosition: 'equilibrium',
      activeKillZone: null,
      zones,
      lines,
      markers,
      signals,
      ruleChecks: [],
      rejectedSetups,
      analyzedAt: new Date().toISOString(),
    };
  }

  const atr = computeATR(candles, 14);
  const swings = detectSwings(candles, swingLen);
  const levels = computeSessionLevels(candles);
  const lastCandle = candles[candles.length - 1];
  const activeKillZone = getKillZone(lastCandle.time);

  // 1. PDH / PDL / PWH / PWL lines
  const startLineTime = candles[Math.max(0, candles.length - 120)].time;
  let sessionLevelsCount = 0;
  if (levels.pdh !== null) {
    sessionLevelsCount++;
    lines.push({
      id: `ict_pdh_${symbol}`,
      kind: 'pdh',
      label: `PDH ${roundToTick(levels.pdh, symbol)}`,
      startTime: startLineTime,
      endTime: lastCandle.time,
      price: levels.pdh,
      color: '#38bdf8',
      dashed: true,
      strategy: strategy.id,
    });
  }
  if (levels.pdl !== null) {
    sessionLevelsCount++;
    lines.push({
      id: `ict_pdl_${symbol}`,
      kind: 'pdl',
      label: `PDL ${roundToTick(levels.pdl, symbol)}`,
      startTime: startLineTime,
      endTime: lastCandle.time,
      price: levels.pdl,
      color: '#38bdf8',
      dashed: true,
      strategy: strategy.id,
    });
  }
  if (levels.pwh !== null) {
    sessionLevelsCount++;
    lines.push({
      id: `ict_pwh_${symbol}`,
      kind: 'pwh',
      label: `PWH ${roundToTick(levels.pwh, symbol)}`,
      startTime: startLineTime,
      endTime: lastCandle.time,
      price: levels.pwh,
      color: '#818cf8',
      dashed: true,
      strategy: strategy.id,
    });
  }
  if (levels.pwl !== null) {
    sessionLevelsCount++;
    lines.push({
      id: `ict_pwl_${symbol}`,
      kind: 'pwl',
      label: `PWL ${roundToTick(levels.pwl, symbol)}`,
      startTime: startLineTime,
      endTime: lastCandle.time,
      price: levels.pwl,
      color: '#818cf8',
      dashed: true,
      strategy: strategy.id,
    });
  }

  // 2. Premium / Discount equilibrium over recent 80 bars
  const rangeWindow = candles.slice(-80);
  const rangeHigh = Math.max(...rangeWindow.map((c) => c.high));
  const rangeLow = Math.min(...rangeWindow.map((c) => c.low));
  const eq = roundToTick((rangeHigh + rangeLow) / 2, symbol);
  lines.push({
    id: `ict_eq_${symbol}`,
    kind: 'premium_discount',
    label: `EQ 50% ${eq}`,
    startTime: rangeWindow[0].time,
    endTime: lastCandle.time,
    price: eq,
    color: '#94a3b8',
    dashed: true,
    strategy: strategy.id,
  });

  const zonePosition: StrategyAnalysisResult['zonePosition'] =
    lastCandle.close > eq + (rangeHigh - rangeLow) * 0.05
      ? 'premium'
      : lastCandle.close < eq - (rangeHigh - rangeLow) * 0.05
      ? 'discount'
      : 'equilibrium';

  // 3. Fair Value Gaps (FVG)
  let fvgCount = 0;
  const fvgList: Array<{ index: number; dir: 'bull' | 'bear'; top: number; bottom: number; time: number }> = [];
  for (let i = 2; i < candles.length; i++) {
    const c1 = candles[i - 2];
    const c3 = candles[i];
    const minGap = (atr[i] || 1) * fvgMinAtrRatio;

    if (c3.low > c1.high + minGap) {
      fvgList.push({ index: i, dir: 'bull', top: c3.low, bottom: c1.high, time: candles[i - 1].time });
    } else if (c1.low > c3.high + minGap) {
      fvgList.push({ index: i, dir: 'bear', top: c1.low, bottom: c3.high, time: candles[i - 1].time });
    }
  }
  const recentFvgs = fvgList.slice(-8);
  for (const f of recentFvgs) {
    fvgCount++;
    zones.push({
      id: `ict_fvg_${f.dir}_${f.index}`,
      kind: f.dir === 'bull' ? 'fvg_bull' : 'fvg_bear',
      label: f.dir === 'bull' ? 'FVG Haussier' : 'FVG Baissier',
      startTime: f.time,
      endTime: candles[Math.min(candles.length - 1, f.index + 24)].time,
      topPrice: f.top,
      bottomPrice: f.bottom,
      color: f.dir === 'bull' ? 'rgba(16, 185, 129, 0.14)' : 'rgba(239, 68, 68, 0.14)',
      borderColor: f.dir === 'bull' ? 'rgba(16, 185, 129, 0.65)' : 'rgba(239, 68, 68, 0.65)',
      dashed: true,
      strategy: strategy.id,
    });
  }

  // 4. Order Blocks & Breaker Blocks
  let obCount = 0;
  let breakerCount = 0;
  const orderBlocks: Array<{
    index: number;
    dir: 'bull' | 'bear';
    top: number;
    bottom: number;
    time: number;
    broken: boolean;
  }> = [];

  for (let i = 3; i < candles.length - 2; i++) {
    const c = candles[i];
    const next1 = candles[i + 1];
    const next2 = candles[i + 2];
    const a = atr[i] || 1;
    // Bullish OB: bearish candle followed by strong bullish displacement
    if (c.close < c.open && next1.close > next1.open && next2.close - c.open > a * 1.35) {
      const broken = candles.slice(i + 2).some((k) => k.close < c.low);
      orderBlocks.push({ index: i, dir: 'bull', top: c.high, bottom: c.low, time: c.time, broken });
    }
    // Bearish OB: bullish candle followed by strong bearish displacement
    if (c.close > c.open && next1.close < next1.open && c.open - next2.close > a * 1.35) {
      const broken = candles.slice(i + 2).some((k) => k.close > c.high);
      orderBlocks.push({ index: i, dir: 'bear', top: c.high, bottom: c.low, time: c.time, broken });
    }
  }

  const recentObs = orderBlocks.slice(-6);
  for (const ob of recentObs) {
    if (ob.broken) {
      breakerCount++;
      zones.push({
        id: `ict_breaker_${ob.index}`,
        kind: ob.dir === 'bull' ? 'breaker_bear' : 'breaker_bull',
        label: ob.dir === 'bull' ? 'Breaker Block Bear' : 'Breaker Block Bull',
        startTime: ob.time,
        endTime: lastCandle.time,
        topPrice: ob.top,
        bottomPrice: ob.bottom,
        color: 'rgba(139, 92, 246, 0.16)',
        borderColor: 'rgba(167, 139, 250, 0.7)',
        strategy: strategy.id,
      });
    } else {
      obCount++;
      zones.push({
        id: `ict_ob_${ob.index}`,
        kind: ob.dir === 'bull' ? 'order_block_bull' : 'order_block_bear',
        label: ob.dir === 'bull' ? 'Order Block Bull' : 'Order Block Bear',
        startTime: ob.time,
        endTime: lastCandle.time,
        topPrice: ob.top,
        bottomPrice: ob.bottom,
        color: ob.dir === 'bull' ? 'rgba(6, 182, 212, 0.14)' : 'rgba(59, 130, 246, 0.18)',
        borderColor: ob.dir === 'bull' ? 'rgba(34, 211, 238, 0.65)' : 'rgba(96, 165, 250, 0.72)',
        strategy: strategy.id,
      });
    }
  }

  // 5. BOS / CHoCH / MSS from swing breaks in strict chronological order
  let mssCount = 0;
  let lastTrend: 'bullish' | 'bearish' | 'neutral' = 'neutral';
  let lastHighPrice: number | null = null;
  let lastLowPrice: number | null = null;

  for (let i = 0; i < swings.length; i++) {
    const cur = swings[i];
    if (cur.type === 'high') {
      if (lastHighPrice !== null && cur.price > lastHighPrice) {
        mssCount++;
        const isMss = lastTrend === 'bearish';
        lastTrend = 'bullish';
        if (i >= swings.length - 10) {
          markers.push({
            id: `ict_${isMss ? 'mss' : 'bos'}_bull_${cur.index}`,
            kind: isMss ? 'mss_bull' : 'bos_bull',
            time: cur.time,
            price: cur.price,
            label: isMss ? 'MSS' : 'BOS',
            direction: 'up',
            color: '#10b981',
            strategy: strategy.id,
          });
        }
      }
      lastHighPrice = cur.price;
    } else {
      if (lastLowPrice !== null && cur.price < lastLowPrice) {
        mssCount++;
        const isMss = lastTrend === 'bullish';
        lastTrend = 'bearish';
        if (i >= swings.length - 10) {
          markers.push({
            id: `ict_${isMss ? 'mss' : 'bos'}_bear_${cur.index}`,
            kind: isMss ? 'mss_bear' : 'bos_bear',
            time: cur.time,
            price: cur.price,
            label: isMss ? 'MSS' : 'CHoCH',
            direction: 'down',
            color: '#ef4444',
            strategy: strategy.id,
          });
        }
      }
      lastLowPrice = cur.price;
    }
  }

  // 6. Liquidity Sweeps + ICT Signal Generation (strictly rule-based, deduplicated by cooldown)
  let sweepCount = 0;
  let lastSignalBar = -999;

  for (let i = sweepLookback + 5; i < candles.length; i++) {
    const c = candles[i];
    const a = atr[i] || 1;
    const lookback = candles.slice(i - sweepLookback, i);
    const localHigh = Math.max(...lookback.map((b) => b.high));
    const localLow = Math.min(...lookback.map((b) => b.low));

    const sweptLow = c.low < localLow && c.close > localLow && c.close > c.open;
    const sweptHigh = c.high > localHigh && c.close < localHigh && c.close < c.open;

    if (!sweptLow && !sweptHigh) continue;
    sweepCount++;

    if (i >= candles.length - 120) {
      markers.push({
        id: `ict_sweep_${sweptLow ? 'low' : 'high'}_${i}`,
        kind: sweptLow ? 'liquidity_sweep_low' : 'liquidity_sweep_high',
        time: c.time,
        price: sweptLow ? c.low : c.high,
        label: sweptLow ? 'Sweep SSL' : 'Sweep BSL',
        direction: sweptLow ? 'up' : 'down',
        color: '#22d3ee',
        strategy: strategy.id,
      });
    }

    if (i - lastSignalBar < 10) continue;

    // Check confluence
    const hasFvgNearby = fvgList.some(
      (f) => f.index <= i && i - f.index <= 16 && ((sweptLow && f.dir === 'bull') || (sweptHigh && f.dir === 'bear'))
    );
    const hasObNearby = orderBlocks.some(
      (ob) =>
        ob.index <= i &&
        i - ob.index <= 24 &&
        ((sweptLow && ob.dir === 'bull' && !ob.broken) || (sweptHigh && ob.dir === 'bear' && !ob.broken))
    );
    const inKillZone = getKillZone(c.time);
    const localEq = (localHigh + localLow) / 2;
    const isDiscount = c.close <= localEq;
    const isPremium = c.close >= localEq;
    const alignedPD = sweptLow ? isDiscount : isPremium;
    const bodyStrength = Math.abs(c.close - c.open) / Math.max(0.0001, c.high - c.low);

    const breakdown = [
      { label: 'Liquidity Sweep validé', points: 25, maxPoints: 25 },
      { label: 'Rejection bougie / Displacement', points: bodyStrength >= 0.45 ? 18 : 10, maxPoints: 18 },
      { label: 'Fair Value Gap (FVG)', points: hasFvgNearby ? 18 : 0, maxPoints: 18 },
      { label: 'Order Block aligné', points: hasObNearby ? 16 : 0, maxPoints: 16 },
      { label: 'Premium / Discount (50%)', points: alignedPD ? 13 : usePremiumDiscount ? 3 : 10, maxPoints: 13 },
      { label: 'Kill Zone horaire', points: inKillZone ? 10 : 4, maxPoints: 10 },
    ];

    const score = Math.round(
      (breakdown.reduce((acc, b) => acc + b.points, 0) / breakdown.reduce((acc, b) => acc + b.maxPoints, 0)) * 100
    );

    if (score < minConfidence) {
      if (i >= candles.length - 40) {
        rejectedSetups.push({
          time: c.time,
          direction: sweptLow ? 'BUY' : 'SELL',
          price: c.close,
          reason: `Confluence ICT insuffisante (${score}% < ${minConfidence}%) : ${
            !hasFvgNearby ? 'FVG absent, ' : ''
          }${!hasObNearby ? 'OB non aligné, ' : ''}${!alignedPD ? 'hors zone Premium/Discount' : ''}`.replace(/,\s*$/, ''),
        });
      }
      continue;
    }

    const direction = sweptLow ? 'BUY' : 'SELL';
    const entry = c.close;
    const sl = direction === 'BUY' ? Math.min(c.low, localLow) - a * 0.35 : Math.max(c.high, localHigh) + a * 0.35;

    const confirmations: string[] = [
      direction === 'BUY'
        ? `Balayage de liquidité vendeuse (SSL) sous ${roundToTick(localLow, symbol)}`
        : `Balayage de liquidité acheteuse (BSL) au-dessus de ${roundToTick(localHigh, symbol)}`,
      `Clôture de rejet de ${(bodyStrength * 100).toFixed(0)}% du range de la bougie`,
    ];
    if (hasFvgNearby) confirmations.push('Présence d’un Fair Value Gap directionnel récent');
    if (hasObNearby) confirmations.push('Supporté par un Order Block institutionnel non mitigé');
    if (alignedPD) confirmations.push(direction === 'BUY' ? 'Exécution en zone Discount (< 50%)' : 'Exécution en zone Premium (> 50%)');
    if (inKillZone) confirmations.push(`Fenêtre institutionnelle active : ${inKillZone}`);

    const invalidationConditions = [
      direction === 'BUY'
        ? `Clôture franche sous ${roundToTick(sl, symbol)} (invalidation du sweep SSL)`
        : `Clôture franche au-dessus de ${roundToTick(sl, symbol)} (invalidation du sweep BSL)`,
      'Perte de structure (MSS opposé) avant d’atteindre le TP1',
    ];

    signals.push(
      buildSignalRecord({
        candles,
        signalIndex: i,
        instrument: symbol,
        timeframe,
        strategyId: strategy.id,
        strategyName: strategy.name,
        direction,
        entryPrice: entry,
        stopLoss: sl,
        rr1,
        rr2,
        confidenceBreakdown: breakdown,
        explanation:
          direction === 'BUY'
            ? `Configuration ICT haussière : sweep SSL suivi d'une réintégration acheteuse en zone ${
                isDiscount ? 'Discount' : 'équilibre'
              }${hasFvgNearby ? ' avec FVG actif' : ''}.`
            : `Configuration ICT baissière : sweep BSL suivi d'une réintégration vendeuse en zone ${
                isPremium ? 'Premium' : 'équilibre'
              }${hasFvgNearby ? ' avec FVG actif' : ''}.`,
        confirmations,
        invalidationConditions,
        dataMode,
      })
    );

    lastSignalBar = i;
  }

  return {
    strategyId: strategy.id,
    strategyName: strategy.name,
    symbol,
    timeframe,
    trend: lastTrend,
    zonePosition,
    activeKillZone,
    zones,
    lines,
    markers: markers.slice(-30),
    signals: signals.slice(-12),
    ruleChecks: [
      {
        key: 'order_blocks',
        label: 'Order Blocks',
        active: obCount > 0,
        count: obCount,
        detail: `${obCount} OB actifs · ${breakerCount} Breaker Blocks`,
      },
      {
        key: 'fvg',
        label: 'Fair Value Gaps (FVG)',
        active: fvgCount > 0,
        count: fvgCount,
        detail: `${fvgCount} déséquilibres récents affichés`,
      },
      {
        key: 'liquidity_sweep',
        label: 'Liquidity Sweep',
        active: sweepCount > 0,
        count: sweepCount,
        detail: `${sweepCount} balayages SSL/BSL détectés`,
      },
      {
        key: 'mss',
        label: 'Market Structure Shift',
        active: mssCount > 0,
        count: mssCount,
        detail: `Tendance structurelle : ${
          lastTrend === 'bullish' ? 'Haussière' : lastTrend === 'bearish' ? 'Baissière' : 'Neutre'
        }`,
      },
      {
        key: 'pd_zone',
        label: 'Premium / Discount',
        active: true,
        count: 1,
        detail: `Zone actuelle : ${
          zonePosition === 'premium' ? 'Premium (> 50%)' : zonePosition === 'discount' ? 'Discount (< 50%)' : 'Équilibre'
        }`,
      },
      {
        key: 'kill_zone',
        label: 'Kill Zones & PDH/PDL',
        active: activeKillZone !== null || sessionLevelsCount > 0,
        count: sessionLevelsCount,
        detail: activeKillZone ? activeKillZone : `Hors Kill Zone · ${sessionLevelsCount} niveaux actifs`,
      },
    ],
    rejectedSetups: rejectedSetups.slice(-5),
    analyzedAt: new Date().toISOString(),
  };
}
