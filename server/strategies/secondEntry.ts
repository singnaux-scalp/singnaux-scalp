import { roundToTick } from '../instruments.js';
import { buildSignalRecord, computeATR, computeEMA } from './common.js';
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

/**
 * Independent Second Entry (2EL / 2ES) Price Action Engine.
 * Tracks trend via EMA slope, counts pullback legs strictly (1st entry attempt -> failure -> 2nd entry),
 * requires signal bar confirmation, and defines exact swing invalidation.
 */
export function analyzeSecondEntry(
  candles: Candle[],
  symbol: InstrumentSymbol,
  timeframe: Timeframe,
  strategy: StrategyDefinition,
  dataMode: FeedMode
): StrategyAnalysisResult {
  const emaPeriod = Number(strategy.parameters.emaPeriod ?? 21);
  const minSlopeAtr = Number(strategy.parameters.minTrendSlopeAtr ?? 0.08);
  const maxPullbackBars = Number(strategy.parameters.maxPullbackBars ?? 12);
  const rr1 = Number(strategy.parameters.rr1 ?? 1.5);
  const rr2 = Number(strategy.parameters.rr2 ?? 2.2);
  const minConfidence = Number(strategy.parameters.minConfidence ?? 58);

  const zones: ChartZone[] = [];
  const lines: ChartLine[] = [];
  const markers: ChartMarker[] = [];
  const signals: SignalRecord[] = [];
  const rejectedSetups: StrategyAnalysisResult['rejectedSetups'] = [];

  if (candles.length < emaPeriod + 15) {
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

  const ema = computeEMA(candles, emaPeriod);
  const atr = computeATR(candles, 14);
  const lastCandle = candles[candles.length - 1];
  const lastIdx = candles.length - 1;
  const slopeNow = (ema[lastIdx] - ema[Math.max(0, lastIdx - 5)]) / Math.max(0.0001, atr[lastIdx] * 5);
  const trend: 'bullish' | 'bearish' | 'neutral' =
    slopeNow > minSlopeAtr ? 'bullish' : slopeNow < -minSlopeAtr ? 'bearish' : 'neutral';

  // Plot EMA reference line as a compact guide marker/line segment
  lines.push({
    id: `se_ema_${symbol}`,
    kind: 'trend_line',
    label: `EMA ${emaPeriod}: ${roundToTick(ema[lastIdx], symbol)}`,
    startTime: candles[Math.max(0, candles.length - 40)].time,
    endTime: lastCandle.time,
    price: ema[lastIdx],
    color: '#22d3ee',
    dashed: true,
    strategy: strategy.id,
  });

  let firstEntriesCount = 0;
  let secondEntriesLong = 0;
  let secondEntriesShort = 0;
  let lastSignalBar = -999;

  for (let i = emaPeriod + 6; i < candles.length; i++) {
    const a = atr[i] || 1;
    const slope = (ema[i] - ema[i - 5]) / Math.max(0.0001, a * 5);
    const isBullTrend = slope > minSlopeAtr && candles[i - 3].close >= ema[i - 3] - a * 0.6;
    const isBearTrend = slope < -minSlopeAtr && candles[i - 3].close <= ema[i - 3] + a * 0.6;

    if (!isBullTrend && !isBearTrend) continue;
    const startPb = Math.max(emaPeriod + 1, i - maxPullbackBars);

    if (isBullTrend) {
      // Count 2 distinct bullish resumption attempts breaking prior bar high after a pullback
      let legs = 0;
      let inLeg = false;
      let firstIdx = -1;
      for (let j = startPb; j <= i; j++) {
        const breaksHigh = candles[j].high > candles[j - 1].high;
        const isBearPull = candles[j].close < candles[j].open;
        if (breaksHigh && !inLeg && candles[j - 1].low <= ema[j - 1] + a * 1.1) {
          legs++;
          inLeg = true;
          if (legs === 1) firstIdx = j;
        } else if (isBearPull) {
          inLeg = false;
        }
      }

      const cur = candles[i];
      const prev = candles[i - 1];
      const signalBarBull = cur.close > cur.open && cur.high > prev.high && cur.close > (cur.high + cur.low) / 2;

      if (legs === 1 && firstIdx === i && i >= candles.length - 100) {
        firstEntriesCount++;
        markers.push({
          id: `se_1el_${i}`,
          kind: 'pullback_count',
          time: cur.time,
          price: cur.low,
          label: '1EL',
          direction: 'up',
          color: '#94a3b8',
          strategy: strategy.id,
        });
      }

      if (legs >= 2 && signalBarBull && i - lastSignalBar >= 10) {
        const pbLow = Math.min(...candles.slice(startPb, i + 1).map((c) => c.low));
        const nearEma = Math.abs(cur.low - ema[i]) <= a * 1.2;
        const barQuality = (cur.close - cur.open) / Math.max(0.0001, cur.high - cur.low);
        const breakdown = [
          { label: 'Structure Second Entry Long (2EL)', points: 30, maxPoints: 30 },
          { label: 'Pente de tendance EMA validée', points: 22, maxPoints: 22 },
          { label: 'Bougie de signal haussière', points: barQuality >= 0.45 ? 20 : 12, maxPoints: 20 },
          { label: 'Proximité zone EMA (pullback sain)', points: nearEma ? 18 : 6, maxPoints: 18 },
          { label: 'Deuxième jambe de pullback propre', points: 10, maxPoints: 10 },
        ];
        const score = Math.round(
          (breakdown.reduce((acc, b) => acc + b.points, 0) / breakdown.reduce((acc, b) => acc + b.maxPoints, 0)) * 100
        );

        if (score >= minConfidence) {
          secondEntriesLong++;
          const sl = pbLow - a * 0.25;
          markers.push({
            id: `se_2el_${i}`,
            kind: 'pullback_count',
            time: cur.time,
            price: cur.low,
            label: '2EL',
            direction: 'up',
            color: '#10b981',
            strategy: strategy.id,
          });
          signals.push(
            buildSignalRecord({
              candles,
              signalIndex: i,
              instrument: symbol,
              timeframe,
              strategyId: strategy.id,
              strategyName: strategy.name,
              direction: 'BUY',
              entryPrice: cur.close,
              stopLoss: sl,
              rr1,
              rr2,
              confidenceBreakdown: breakdown,
              explanation: `Second Entry Long (2EL) validé en tendance haussière : 2ème tentative de reprise acheteuse au-dessus du plus haut précédent après pullback vers EMA${emaPeriod}.`,
              confirmations: [
                `Pente EMA${emaPeriod} positive et structure haussière active`,
                'Pullback à deux jambes identifié (1EL puis 2EL)',
                `Bougie de signal clôturant dans la moitié haute (${(barQuality * 100).toFixed(0)}% corps)`,
              ],
              invalidationConditions: [
                `Cassure franche du plus bas du pullback (${roundToTick(sl, symbol)})`,
                `Clôture durable sous EMA${emaPeriod}`,
              ],
              dataMode,
            })
          );
          lastSignalBar = i;
        } else if (i >= candles.length - 40) {
          rejectedSetups.push({
            time: cur.time,
            direction: 'BUY',
            price: cur.close,
            reason: `2EL rejeté : qualité de signal ou proximité EMA insuffisante (${score}%)`,
          });
        }
      }
    }

    if (isBearTrend) {
      let legs = 0;
      let inLeg = false;
      let firstIdx = -1;
      for (let j = startPb; j <= i; j++) {
        const breaksLow = candles[j].low < candles[j - 1].low;
        const isBullPull = candles[j].close > candles[j].open;
        if (breaksLow && !inLeg && candles[j - 1].high >= ema[j - 1] - a * 1.1) {
          legs++;
          inLeg = true;
          if (legs === 1) firstIdx = j;
        } else if (isBullPull) {
          inLeg = false;
        }
      }

      const cur = candles[i];
      const prev = candles[i - 1];
      const signalBarBear = cur.close < cur.open && cur.low < prev.low && cur.close < (cur.high + cur.low) / 2;

      if (legs === 1 && firstIdx === i && i >= candles.length - 100) {
        firstEntriesCount++;
        markers.push({
          id: `se_1es_${i}`,
          kind: 'pullback_count',
          time: cur.time,
          price: cur.high,
          label: '1ES',
          direction: 'down',
          color: '#94a3b8',
          strategy: strategy.id,
        });
      }

      if (legs >= 2 && signalBarBear && i - lastSignalBar >= 10) {
        const pbHigh = Math.max(...candles.slice(startPb, i + 1).map((c) => c.high));
        const nearEma = Math.abs(cur.high - ema[i]) <= a * 1.2;
        const barQuality = (cur.open - cur.close) / Math.max(0.0001, cur.high - cur.low);
        const breakdown = [
          { label: 'Structure Second Entry Short (2ES)', points: 30, maxPoints: 30 },
          { label: 'Pente de tendance EMA validée', points: 22, maxPoints: 22 },
          { label: 'Bougie de signal baissière', points: barQuality >= 0.45 ? 20 : 12, maxPoints: 20 },
          { label: 'Proximité zone EMA (pullback sain)', points: nearEma ? 18 : 6, maxPoints: 18 },
          { label: 'Deuxième jambe de pullback propre', points: 10, maxPoints: 10 },
        ];
        const score = Math.round(
          (breakdown.reduce((acc, b) => acc + b.points, 0) / breakdown.reduce((acc, b) => acc + b.maxPoints, 0)) * 100
        );

        if (score >= minConfidence) {
          secondEntriesShort++;
          const sl = pbHigh + a * 0.25;
          markers.push({
            id: `se_2es_${i}`,
            kind: 'pullback_count',
            time: cur.time,
            price: cur.high,
            label: '2ES',
            direction: 'down',
            color: '#ef4444',
            strategy: strategy.id,
          });
          signals.push(
            buildSignalRecord({
              candles,
              signalIndex: i,
              instrument: symbol,
              timeframe,
              strategyId: strategy.id,
              strategyName: strategy.name,
              direction: 'SELL',
              entryPrice: cur.close,
              stopLoss: sl,
              rr1,
              rr2,
              confidenceBreakdown: breakdown,
              explanation: `Second Entry Short (2ES) validé en tendance baissière : 2ème tentative de reprise vendeuse sous le plus bas précédent après pullback vers EMA${emaPeriod}.`,
              confirmations: [
                `Pente EMA${emaPeriod} négative et structure baissière active`,
                'Pullback à deux jambes identifié (1ES puis 2ES)',
                `Bougie de signal clôturant dans la moitié basse (${(barQuality * 100).toFixed(0)}% corps)`,
              ],
              invalidationConditions: [
                `Cassure franche du plus haut du pullback (${roundToTick(sl, symbol)})`,
                `Clôture durable au-dessus d'EMA${emaPeriod}`,
              ],
              dataMode,
            })
          );
          lastSignalBar = i;
        } else if (i >= candles.length - 40) {
          rejectedSetups.push({
            time: cur.time,
            direction: 'SELL',
            price: cur.close,
            reason: `2ES rejeté : qualité de signal ou proximité EMA insuffisante (${score}%)`,
          });
        }
      }
    }
  }

  return {
    strategyId: strategy.id,
    strategyName: strategy.name,
    symbol,
    timeframe,
    trend,
    zonePosition: 'equilibrium',
    activeKillZone: null,
    zones,
    lines,
    markers: markers.slice(-24),
    signals: signals.slice(-12),
    ruleChecks: [
      {
        key: 'trend',
        label: `Tendance (EMA ${emaPeriod})`,
        active: trend !== 'neutral',
        count: 1,
        detail:
          trend === 'bullish' ? 'Haussière confirmée' : trend === 'bearish' ? 'Baissière confirmée' : 'Range / Neutre',
      },
      {
        key: 'pullbacks',
        label: 'Comptage Pullbacks (1E)',
        active: firstEntriesCount > 0,
        count: firstEntriesCount,
        detail: `${firstEntriesCount} premières tentatives détectées`,
      },
      {
        key: '2el',
        label: 'Second Entry Long (2EL)',
        active: secondEntriesLong > 0,
        count: secondEntriesLong,
        detail: `${secondEntriesLong} signaux 2EL confirmés`,
      },
      {
        key: '2es',
        label: 'Second Entry Short (2ES)',
        active: secondEntriesShort > 0,
        count: secondEntriesShort,
        detail: `${secondEntriesShort} signaux 2ES confirmés`,
      },
    ],
    rejectedSetups: rejectedSetups.slice(-5),
    analyzedAt: new Date().toISOString(),
  };
}
