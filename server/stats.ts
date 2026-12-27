import type {
  PerformanceBreakdown,
  RealTradeEntry,
  SignalRecord,
  StatsSummary,
} from '../src/shared/types.js';

function computeBreakdown(
  groups: Map<string, { label: string; signals: SignalRecord[] }>
): PerformanceBreakdown[] {
  const rows: PerformanceBreakdown[] = [];
  for (const [key, { label, signals }] of groups.entries()) {
    const closed = signals.filter(
      (s) => s.outcome === 'TP1_HIT' || s.outcome === 'TP2_HIT' || s.outcome === 'SL_HIT'
    );
    const wins = closed.filter((s) => s.outcome === 'TP1_HIT' || s.outcome === 'TP2_HIT');
    const losses = closed.filter((s) => s.outcome === 'SL_HIT');
    const grossWin = wins.reduce((sum, s) => sum + Math.max(0, s.resultPoints), 0);
    const grossLoss = Math.abs(losses.reduce((sum, s) => sum + Math.min(0, s.resultPoints), 0));
    const netPoints = closed.reduce((sum, s) => sum + s.resultPoints, 0);
    const theoreticalUsd = closed.reduce((sum, s) => sum + s.theoreticalUsd, 0);
    rows.push({
      key,
      label,
      total: signals.length,
      closed: closed.length,
      wins: wins.length,
      losses: losses.length,
      winRate: closed.length > 0 ? Number(((wins.length / closed.length) * 100).toFixed(1)) : 0,
      netPoints: Number(netPoints.toFixed(2)),
      theoreticalUsd: Number(theoreticalUsd.toFixed(2)),
      profitFactor:
        grossLoss > 0 ? Number((grossWin / grossLoss).toFixed(2)) : grossWin > 0 ? 99.9 : 0,
    });
  }
  return rows.sort((a, b) => b.total - a.total);
}

export function computeStatsSummary(
  signals: SignalRecord[],
  realTrades: RealTradeEntry[]
): StatsSummary {
  const openSignals = signals.filter((s) => s.outcome === 'OPEN').length;
  const expired = signals.filter((s) => s.outcome === 'EXPIRED').length;
  const invalidated = signals.filter((s) => s.outcome === 'INVALIDATED').length;
  const closed = signals.filter(
    (s) => s.outcome === 'TP1_HIT' || s.outcome === 'TP2_HIT' || s.outcome === 'SL_HIT'
  );
  const wins = closed.filter((s) => s.outcome === 'TP1_HIT' || s.outcome === 'TP2_HIT');
  const losses = closed.filter((s) => s.outcome === 'SL_HIT');

  const grossWin = wins.reduce((acc, s) => acc + Math.max(0, s.resultPoints), 0);
  const grossLoss = Math.abs(losses.reduce((acc, s) => acc + Math.min(0, s.resultPoints), 0));
  const avgWinPoints = wins.length > 0 ? grossWin / wins.length : 0;
  const avgLossPoints = losses.length > 0 ? -(grossLoss / losses.length) : 0;
  const netPoints = closed.reduce((acc, s) => acc + s.resultPoints, 0);
  const theoreticalUsd = closed.reduce((acc, s) => acc + s.theoreticalUsd, 0);

  // Max drawdown from chronological closed signals
  const sortedClosed = [...closed].sort((a, b) => a.timestamp - b.timestamp);
  let equity = 0;
  let peak = 0;
  let maxDrawdown = 0;
  for (const s of sortedClosed) {
    equity += s.resultPoints;
    if (equity > peak) peak = equity;
    const dd = equity - peak;
    if (dd < maxDrawdown) maxDrawdown = dd;
  }

  const byInstMap = new Map<string, { label: string; signals: SignalRecord[] }>();
  const byStratMap = new Map<string, { label: string; signals: SignalRecord[] }>();
  const byTfMap = new Map<string, { label: string; signals: SignalRecord[] }>();

  for (const s of signals) {
    if (!byInstMap.has(s.instrument)) byInstMap.set(s.instrument, { label: s.instrument, signals: [] });
    byInstMap.get(s.instrument)!.signals.push(s);

    if (!byStratMap.has(s.strategyId)) {
      byStratMap.set(s.strategyId, { label: s.strategyName, signals: [] });
    }
    byStratMap.get(s.strategyId)!.signals.push(s);

    if (!byTfMap.has(s.timeframe)) byTfMap.set(s.timeframe, { label: s.timeframe, signals: [] });
    byTfMap.get(s.timeframe)!.signals.push(s);
  }

  const realWins = realTrades.filter((t) => t.pnlUsd > 0).length;
  const realTradesNetPoints = realTrades.reduce((acc, t) => acc + t.points, 0);
  const realTradesNetUsd = realTrades.reduce((acc, t) => acc + (t.pnlUsd - t.feesUsd), 0);

  return {
    totalSignals: signals.length,
    openSignals,
    closedSignals: closed.length,
    wins: wins.length,
    losses: losses.length,
    expired,
    invalidated,
    winRate: closed.length > 0 ? Number(((wins.length / closed.length) * 100).toFixed(1)) : 0,
    avgWinPoints: Number(avgWinPoints.toFixed(2)),
    avgLossPoints: Number(avgLossPoints.toFixed(2)),
    profitFactor:
      grossLoss > 0 ? Number((grossWin / grossLoss).toFixed(2)) : grossWin > 0 ? 99.9 : 0,
    maxDrawdownPoints: Number(maxDrawdown.toFixed(2)),
    netPoints: Number(netPoints.toFixed(2)),
    theoreticalUsd: Number(theoreticalUsd.toFixed(2)),
    byInstrument: computeBreakdown(byInstMap),
    byStrategy: computeBreakdown(byStratMap),
    byTimeframe: computeBreakdown(byTfMap),
    realTradesCount: realTrades.length,
    realTradesNetPoints: Number(realTradesNetPoints.toFixed(2)),
    realTradesNetUsd: Number(realTradesNetUsd.toFixed(2)),
    realTradesWinRate:
      realTrades.length > 0 ? Number(((realWins / realTrades.length) * 100).toFixed(1)) : 0,
  };
}
