import { roundToTick } from '../instruments.js';
import { buildSignalRecord, computeATR, detectSwings } from './common.js';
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

export function analyzeSMC(
  candles: Candle[],
  symbol: InstrumentSymbol,
  timeframe: Timeframe,
  strategy: StrategyDefinition,
  dataMode: FeedMode
): StrategyAnalysisResult {
  const swingLen = Number(strategy.parameters.swingLength ?? 5);
  const impulseMult = Number(strategy.parameters.impulseAtrMultiplier ?? 1.3);
  const fvgMinAtrRatio = Number(strategy.parameters.fvgMinAtrRatio ?? 0.18);
  const rr1 = Number(strategy.parameters.rr1 ?? 1.8);
  const rr2 = Number(strategy.parameters.rr2 ?? 3.0);
  const minConfidence = Number(strategy.parameters.minConfidence ?? 60);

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
  const lastCandle = candles[candles.length - 1];

  // 1. Supply & Demand Zones via strong impulse candles
  interface SDZone {
    index: number;
    type: 'supply' | 'demand';
    top: number;
    bottom: number;
    time: number;
    retested: boolean;
    mitigated: boolean;
  }
  const sdZones: SDZone[] = [];

  for (let i = 4; i < candles.length - 3; i++) {
    const base = candles[i];
    const legOut = candles[i + 1];
    const legOut2 = candles[i + 2];
    const a = atr[i] || 1;
    const bullImpulse = legOut.close - legOut.open + Math.max(0, legOut2.close - legOut2.open);
    const bearImpulse = legOut.open - legOut.close + Math.max(0, legOut2.open - legOut2.close);

    if (bullImpulse > a * impulseMult && legOut.close > base.high) {
      const subsequent = candles.slice(i + 3);
      const retested = subsequent.some((k) => k.low <= base.high && k.close >= base.low);
      const mitigated = subsequent.some((k) => k.close < base.low);
      if (!mitigated) {
        sdZones.push({
          index: i,
          type: 'demand',
          top: base.high,
          bottom: base.low,
          time: base.time,
          retested,
          mitigated,
        });
      }
    } else if (bearImpulse > a * impulseMult && legOut.close < base.low) {
      const subsequent = candles.slice(i + 3);
      const retested = subsequent.some((k) => k.high >= base.low && k.close <= base.high);
      const mitigated = subsequent.some((k) => k.close > base.high);
      if (!mitigated) {
        sdZones.push({
          index: i,
          type: 'supply',
          top: base.high,
          bottom: base.low,
          time: base.time,
          retested,
          mitigated,
        });
      }
    }
  }

  for (const z of sdZones.slice(-6)) {
    zones.push({
      id: `smc_${z.type}_${z.index}`,
      kind: z.type === 'demand' ? 'demand_zone' : 'supply_zone',
      label: z.type === 'demand' ? 'Demand Zone' : 'Supply Zone',
      startTime: z.time,
      endTime: lastCandle.time,
      topPrice: z.top,
      bottomPrice: z.bottom,
      color: z.type === 'demand' ? 'rgba(16, 185, 129, 0.16)' : 'rgba(37, 99, 235, 0.2)',
      borderColor: z.type === 'demand' ? 'rgba(16, 185, 129, 0.72)' : 'rgba(59, 130, 246, 0.78)',
      strategy: strategy.id,
    });
  }

  // 2. Fair Value Gaps inside SMC structure
  let fvgCount = 0;
  for (let i = 2; i < candles.length; i++) {
    const c1 = candles[i - 2];
    const c3 = candles[i];
    const minGap = (atr[i] || 1) * fvgMinAtrRatio;
    if (c3.low > c1.high + minGap) {
      fvgCount++;
      if (i > candles.length - 90) {
        zones.push({
          id: `smc_fvg_bull_${i}`,
          kind: 'fvg_bull',
          label: 'SMC FVG',
          startTime: candles[i - 1].time,
          endTime: candles[Math.min(candles.length - 1, i + 18)].time,
          topPrice: c3.low,
          bottomPrice: c1.high,
          color: 'rgba(6, 182, 212, 0.12)',
          borderColor: 'rgba(34, 211, 238, 0.55)',
          dashed: true,
          strategy: strategy.id,
        });
      }
    } else if (c1.low > c3.high + minGap) {
      fvgCount++;
      if (i > candles.length - 90) {
        zones.push({
          id: `smc_fvg_bear_${i}`,
          kind: 'fvg_bear',
          label: 'SMC FVG',
          startTime: candles[i - 1].time,
          endTime: candles[Math.min(candles.length - 1, i + 18)].time,
          topPrice: c1.low,
          bottomPrice: c3.high,
          color: 'rgba(244, 63, 94, 0.12)',
          borderColor: 'rgba(244, 63, 94, 0.55)',
          dashed: true,
          strategy: strategy.id,
        });
      }
    }
  }

  // 3. Equal Highs / Equal Lows (External/Internal Liquidity) + Inducement
  let eqLiquidityCount = 0;
  const highSwings = swings.filter((s) => s.type === 'high');
  const lowSwings = swings.filter((s) => s.type === 'low');
  const eqTol = (atr[candles.length - 1] || 1) * 0.28;

  for (let i = 1; i < highSwings.length; i++) {
    if (Math.abs(highSwings[i].price - highSwings[i - 1].price) <= eqTol) {
      eqLiquidityCount++;
      lines.push({
        id: `smc_eqh_${i}`,
        kind: 'liquidity_sweep_high',
        label: 'EQH (Liquidité)',
        startTime: highSwings[i - 1].time,
        endTime: lastCandle.time,
        price: Math.max(highSwings[i].price, highSwings[i - 1].price),
        color: '#f59e0b',
        dashed: true,
        strategy: strategy.id,
      });
    }
  }
  for (let i = 1; i < lowSwings.length; i++) {
    if (Math.abs(lowSwings[i].price - lowSwings[i - 1].price) <= eqTol) {
      eqLiquidityCount++;
      lines.push({
        id: `smc_eql_${i}`,
        kind: 'liquidity_sweep_low',
        label: 'EQL (Liquidité)',
        startTime: lowSwings[i - 1].time,
        endTime: lastCandle.time,
        price: Math.min(lowSwings[i].price, lowSwings[i - 1].price),
        color: '#f59e0b',
        dashed: true,
        strategy: strategy.id,
      });
    }
  }

  // 4. BOS & CHoCH structure markers
  let bosCount = 0;
  let chochCount = 0;
  let trend: 'bullish' | 'bearish' | 'neutral' = 'neutral';
  for (let i = 1; i < swings.length; i++) {
    const prevSame = [...swings].slice(0, i).reverse().find((s) => s.type === swings[i].type);
    if (!prevSame) continue;
    if (swings[i].type === 'high' && swings[i].price > prevSame.price) {
      if (trend === 'bearish') {
        chochCount++;
        markers.push({
          id: `smc_choch_bull_${swings[i].index}`,
          kind: 'choch_bull',
          time: swings[i].time,
          price: swings[i].price,
          label: 'CHoCH',
          direction: 'up',
          color: '#22d3ee',
          strategy: strategy.id,
        });
      } else {
        bosCount++;
        markers.push({
          id: `smc_bos_bull_${swings[i].index}`,
          kind: 'bos_bull',
          time: swings[i].time,
          price: swings[i].price,
          label: 'BOS',
          direction: 'up',
          color: '#10b981',
          strategy: strategy.id,
        });
      }
      trend = 'bullish';
    } else if (swings[i].type === 'low' && swings[i].price < prevSame.price) {
      if (trend === 'bullish') {
        chochCount++;
        markers.push({
          id: `smc_choch_bear_${swings[i].index}`,
          kind: 'choch_bear',
          time: swings[i].time,
          price: swings[i].price,
          label: 'CHoCH',
          direction: 'down',
          color: '#fb7185',
          strategy: strategy.id,
        });
      } else {
        bosCount++;
        markers.push({
          id: `smc_bos_bear_${swings[i].index}`,
          kind: 'bos_bear',
          time: swings[i].time,
          price: swings[i].price,
          label: 'BOS',
          direction: 'down',
          color: '#ef4444',
          strategy: strategy.id,
        });
      }
      trend = 'bearish';
    }
  }

  // Inducement (most recent internal opposite swing before zone)
  let idmCount = 0;
  if (swings.length >= 3) {
    const idmSwing = swings[swings.length - 2];
    idmCount = 1;
    markers.push({
      id: `smc_idm_${idmSwing.index}`,
      kind: 'inducement',
      time: idmSwing.time,
      price: idmSwing.price,
      label: 'IDM',
      direction: idmSwing.type === 'low' ? 'up' : 'down',
      color: '#a78bfa',
      strategy: strategy.id,
    });
  }

  // 5. Signal generation: Retest of Supply/Demand Zone with confirmation candle
  let lastSignalBar = -999;
  for (const z of sdZones) {
    for (let i = z.index + 4; i < candles.length; i++) {
      if (i - lastSignalBar < 10) continue;
      const c = candles[i];
      const a = atr[i] || 1;
      const touchedDemand = z.type === 'demand' && c.low <= z.top && c.low >= z.bottom - a * 0.25 && c.close > c.open && c.close >= z.top;
      const touchedSupply = z.type === 'supply' && c.high >= z.bottom && c.high <= z.top + a * 0.25 && c.close < c.open && c.close <= z.bottom;

      if (!touchedDemand && !touchedSupply) continue;

      const direction = touchedDemand ? 'BUY' : 'SELL';
      const trendAligned = (direction === 'BUY' && trend === 'bullish') || (direction === 'SELL' && trend === 'bearish');
      const bodyRatio = Math.abs(c.close - c.open) / Math.max(0.0001, c.high - c.low);

      const breakdown = [
        { label: `Retest ${z.type === 'demand' ? 'Demand' : 'Supply'} Zone`, points: 28, maxPoints: 28 },
        { label: 'Confirmation clôture bougie', points: bodyRatio >= 0.45 ? 20 : 12, maxPoints: 20 },
        { label: 'Alignement BOS / Structure', points: trendAligned ? 22 : 8, maxPoints: 22 },
        { label: 'Liquidité interne / IDM', points: eqLiquidityCount > 0 || idmCount > 0 ? 15 : 6, maxPoints: 15 },
        { label: 'Impulsion d’origine forte', points: 15, maxPoints: 15 },
      ];
      const score = Math.round(
        (breakdown.reduce((acc, b) => acc + b.points, 0) / breakdown.reduce((acc, b) => acc + b.maxPoints, 0)) * 100
      );

      if (score < minConfidence) {
        if (i >= candles.length - 40) {
          rejectedSetups.push({
            time: c.time,
            direction,
            price: c.close,
            reason: `Retest SMC insuffisamment confirmé (${score}% < ${minConfidence}%)`,
          });
        }
        continue;
      }

      const sl = direction === 'BUY' ? z.bottom - a * 0.35 : z.top + a * 0.35;
      signals.push(
        buildSignalRecord({
          candles,
          signalIndex: i,
          instrument: symbol,
          timeframe,
          strategyId: strategy.id,
          strategyName: strategy.name,
          direction,
          entryPrice: c.close,
          stopLoss: sl,
          rr1,
          rr2,
          confidenceBreakdown: breakdown,
          explanation:
            direction === 'BUY'
              ? `Configuration SMC haussière : retest confirmé de la Demand Zone [${roundToTick(z.bottom, symbol)} – ${roundToTick(
                  z.top,
                  symbol
                )}] avec rejet acheteur.`
              : `Configuration SMC baissière : retest confirmé de la Supply Zone [${roundToTick(z.bottom, symbol)} – ${roundToTick(
                  z.top,
                  symbol
                )}] avec rejet vendeur.`,
          confirmations: [
            `Zone ${z.type === 'demand' ? 'Demand' : 'Supply'} non mitigée créée par impulsion > ${impulseMult}x ATR`,
            `Bougie de confirmation directionnelle (${(bodyRatio * 100).toFixed(0)}% de corps)`,
            trendAligned ? 'Aligné avec la structure externe (BOS)' : 'Contre-tendance court terme (risque accru)',
          ],
          invalidationConditions: [
            direction === 'BUY'
              ? `Clôture sous la Demand Zone (${roundToTick(sl, symbol)})`
              : `Clôture au-dessus de la Supply Zone (${roundToTick(sl, symbol)})`,
          ],
          dataMode,
        })
      );
      lastSignalBar = i;
      break;
    }
  }

  const rangeWin = candles.slice(-80);
  const rh = Math.max(...rangeWin.map((c) => c.high));
  const rl = Math.min(...rangeWin.map((c) => c.low));
  const zonePosition =
    lastCandle.close > (rh + rl) / 2 ? 'premium' : lastCandle.close < (rh + rl) / 2 ? 'discount' : 'equilibrium';

  return {
    strategyId: strategy.id,
    strategyName: strategy.name,
    symbol,
    timeframe,
    trend,
    zonePosition,
    activeKillZone: null,
    zones: zones.slice(-14),
    lines: lines.slice(-6),
    markers: markers.slice(-24),
    signals: signals.slice(-12),
    ruleChecks: [
      {
        key: 'sd_zones',
        label: 'Supply & Demand Zones',
        active: sdZones.length > 0,
        count: sdZones.length,
        detail: `${sdZones.length} zones actives non mitigées`,
      },
      {
        key: 'structure',
        label: 'BOS & CHoCH',
        active: bosCount + chochCount > 0,
        count: bosCount + chochCount,
        detail: `${bosCount} BOS · ${chochCount} CHoCH`,
      },
      {
        key: 'liquidity',
        label: 'Liquidité (EQH / EQL)',
        active: eqLiquidityCount > 0,
        count: eqLiquidityCount,
        detail: `${eqLiquidityCount} pools de liquidité détectés`,
      },
      {
        key: 'inducement',
        label: 'Inducement (IDM)',
        active: idmCount > 0,
        count: idmCount,
        detail: idmCount > 0 ? 'Swing interne d’inducement identifié' : 'En attente de swing interne',
      },
      {
        key: 'fvg',
        label: 'Fair Value Gaps',
        active: fvgCount > 0,
        count: fvgCount,
        detail: `${fvgCount} FVG détectés sur l’historique`,
      },
    ],
    rejectedSetups: rejectedSetups.slice(-5),
    analyzedAt: new Date().toISOString(),
  };
}
