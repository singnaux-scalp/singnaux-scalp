import React, { useMemo, useState } from 'react';
import { Download, Plus, Trash2 } from 'lucide-react';
import type {
  InstrumentSymbol,
  RealTradeEntry,
  SignalDirection,
  SignalRecord,
  StatsSummary,
  StrategyDefinition,
} from '../shared/types';
import {
  formatOutcomeLabel,
  formatPrice,
  formatShortDateTime,
  formatSignedPoints,
  formatUsd,
} from '../utils/format';

interface HistoryStatsViewProps {
  signals: SignalRecord[];
  realTrades: RealTradeEntry[];
  stats: StatsSummary;
  strategies: StrategyDefinition[];
  onSelectSignal: (signal: SignalRecord) => void;
  onAddRealTrade: (trade: Omit<RealTradeEntry, 'id' | 'points' | 'pnlUsd'>) => Promise<void>;
  onDeleteRealTrade: (id: string) => Promise<void>;
}

export const HistoryStatsView: React.FC<HistoryStatsViewProps> = ({
  signals,
  realTrades,
  stats,
  strategies,
  onSelectSignal,
  onAddRealTrade,
  onDeleteRealTrade,
}) => {
  const [tab, setTab] = useState<'theoretical' | 'real'>('theoretical');
  const [filterInst, setFilterInst] = useState('ALL');
  const [filterStrat, setFilterStrat] = useState('ALL');
  const [filterTf, setFilterTf] = useState('ALL');

  // Real trade form
  const [rtInst, setRtInst] = useState<InstrumentSymbol>('NQ');
  const [rtDir, setRtDir] = useState<SignalDirection>('BUY');
  const [rtStrat, setRtStrat] = useState('ICT');
  const [rtEntry, setRtEntry] = useState('');
  const [rtExit, setRtExit] = useState('');
  const [rtContracts, setRtContracts] = useState('1');
  const [rtFees, setRtFees] = useState('4.5');
  const [rtNotes, setRtNotes] = useState('');

  const filteredSignals = useMemo(() => {
    return signals.filter((s) => {
      if (filterInst !== 'ALL' && s.instrument !== filterInst) return false;
      if (filterStrat !== 'ALL' && s.strategyId !== filterStrat) return false;
      if (filterTf !== 'ALL' && s.timeframe !== filterTf) return false;
      return true;
    });
  }, [signals, filterInst, filterStrat, filterTf]);

  const handleAddTrade = async (e: React.FormEvent) => {
    e.preventDefault();
    const entryPrice = Number(rtEntry);
    const exitPrice = Number(rtExit);
    if (!Number.isFinite(entryPrice) || !Number.isFinite(exitPrice)) return;
    await onAddRealTrade({
      instrument: rtInst,
      direction: rtDir,
      strategyName: rtStrat,
      entryPrice,
      exitPrice,
      contracts: Math.max(1, Number(rtContracts) || 1),
      feesUsd: Math.max(0, Number(rtFees) || 0),
      executedAt: new Date().toISOString(),
      notes: rtNotes,
    });
    setRtEntry('');
    setRtExit('');
    setRtNotes('');
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-100">Historique des Signaux & Statistiques</h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Performances calculées strictement à partir des bougies réelles reçues après chaque signal. Les signaux théoriques et transactions réelles sont strictement séparés.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex items-center bg-[#060d1f] border border-blue-500/25 rounded-lg p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setTab('theoretical')}
              className={`px-3 py-1.5 rounded-md font-semibold ${
                tab === 'theoretical' ? 'bg-blue-600 text-white' : 'text-slate-400'
              }`}
            >
              Signaux théoriques ({signals.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('real')}
              className={`px-3 py-1.5 rounded-md font-semibold ${
                tab === 'real' ? 'bg-cyan-600 text-white' : 'text-slate-400'
              }`}
            >
              Transactions réelles ({realTrades.length})
            </button>
          </div>
          <a
            href="/api/signals/export.csv"
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg panel-surface text-xs font-semibold text-cyan-300 hover:border-cyan-400/50 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" /> Exporter CSV
          </a>
        </div>
      </div>

      {tab === 'theoretical' ? (
        <>
          {/* KPI Strip */}
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
            {[
              { label: 'Taux de réussite', value: `${stats.winRate}%`, color: 'text-emerald-400' },
              { label: 'Signaux clôturés / Total', value: `${stats.closedSignals} / ${stats.totalSignals}`, color: 'text-slate-100' },
              { label: 'Gain moyen', value: formatSignedPoints(stats.avgWinPoints), color: 'text-emerald-400' },
              { label: 'Perte moyenne', value: formatSignedPoints(stats.avgLossPoints), color: 'text-rose-400' },
              { label: 'Profit Factor', value: stats.profitFactor.toFixed(2), color: 'text-cyan-300' },
              { label: 'Drawdown maximal', value: formatSignedPoints(stats.maxDrawdownPoints), color: 'text-rose-400' },
            ].map((kpi) => (
              <div key={kpi.label} className="panel-surface rounded-xl p-3">
                <div className="text-[11px] text-slate-400">{kpi.label}</div>
                <div className={`font-mono-num text-base font-bold mt-1 ${kpi.color}`}>{kpi.value}</div>
              </div>
            ))}
          </div>

          {/* Breakdowns */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {[
              { title: 'Par instrument', rows: stats.byInstrument },
              { title: 'Par stratégie', rows: stats.byStrategy },
              { title: 'Par timeframe', rows: stats.byTimeframe },
            ].map((block) => (
              <div key={block.title} className="panel-surface rounded-xl p-4 space-y-2.5">
                <h3 className="text-xs font-bold text-slate-200">{block.title}</h3>
                {block.rows.length === 0 ? (
                  <p className="text-[11px] text-slate-500">En attente de signaux analysés.</p>
                ) : (
                  <div className="space-y-2">
                    {block.rows.map((row) => (
                      <div key={row.key} className="text-xs flex items-center justify-between gap-2 pb-1.5 border-b border-blue-500/10 last:border-0">
                        <div>
                          <div className="font-semibold text-slate-200">{row.label}</div>
                          <div className="text-[10px] text-slate-400 font-mono-num">
                            {row.wins}G / {row.losses}P · {row.total} signaux
                          </div>
                        </div>
                        <div className="text-right font-mono-num">
                          <div className="text-cyan-300 font-semibold">{row.winRate}%</div>
                          <div className={`text-[11px] ${row.netPoints >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                            {formatSignedPoints(row.netPoints)}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>

          {/* Filters & Signal Table */}
          <div className="panel-surface rounded-xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-100">Journal détaillé des signaux</h3>
              <div className="flex items-center gap-2 text-xs">
                <select
                  value={filterInst}
                  onChange={(e) => setFilterInst(e.target.value)}
                  className="bg-[#071024] border border-blue-500/25 rounded-md px-2 py-1 text-slate-200"
                >
                  <option value="ALL">Instrument : Tous</option>
                  <option value="NQ">NQ</option>
                  <option value="ES">ES</option>
                  <option value="GC">GC</option>
                  <option value="YM">YM</option>
                </select>
                <select
                  value={filterStrat}
                  onChange={(e) => setFilterStrat(e.target.value)}
                  className="bg-[#071024] border border-blue-500/25 rounded-md px-2 py-1 text-slate-200"
                >
                  <option value="ALL">Stratégie : Toutes</option>
                  {strategies.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
                <select
                  value={filterTf}
                  onChange={(e) => setFilterTf(e.target.value)}
                  className="bg-[#071024] border border-blue-500/25 rounded-md px-2 py-1 text-slate-200"
                >
                  <option value="ALL">Timeframe : Tous</option>
                  {['1m', '2m', '5m', '15m', '30m', '1h', '4h'].map((tf) => (
                    <option key={tf} value={tf}>
                      {tf}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead>
                  <tr className="text-slate-400 border-b border-blue-500/20">
                    <th className="py-2 pr-3 font-medium">Date / Heure</th>
                    <th className="py-2 pr-3 font-medium">Instrument</th>
                    <th className="py-2 pr-3 font-medium">Stratégie</th>
                    <th className="py-2 pr-3 font-medium">Signal</th>
                    <th className="py-2 pr-3 font-medium text-right">Entrée</th>
                    <th className="py-2 pr-3 font-medium text-right">SL</th>
                    <th className="py-2 pr-3 font-medium text-right">TP1</th>
                    <th className="py-2 pr-3 font-medium text-right">Résultat</th>
                    <th className="py-2 font-medium text-right">Statut</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredSignals.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-8 text-center text-slate-500">
                        Aucun signal enregistré pour cette sélection.
                      </td>
                    </tr>
                  ) : (
                    filteredSignals.map((s) => {
                      const out = formatOutcomeLabel(s.outcome);
                      return (
                        <tr
                          key={s.id}
                          onClick={() => onSelectSignal(s)}
                          className="border-b border-blue-500/10 hover:bg-blue-500/10 cursor-pointer transition-colors"
                        >
                          <td className="py-2 pr-3 font-mono-num text-slate-300 whitespace-nowrap">
                            {formatShortDateTime(s.timestamp)}
                          </td>
                          <td className="py-2 pr-3 font-semibold text-slate-100">
                            {s.instrument} <span className="text-slate-400 font-normal">{s.timeframe}</span>
                          </td>
                          <td className="py-2 pr-3 text-slate-300">{s.strategyName}</td>
                          <td className="py-2 pr-3">
                            <span
                              className={`font-semibold px-2 py-0.5 rounded text-[10px] ${
                                s.direction === 'BUY'
                                  ? 'bg-emerald-500/20 text-emerald-300'
                                  : 'bg-rose-500/20 text-rose-300'
                              }`}
                            >
                              {s.direction}
                            </span>
                          </td>
                          <td className="py-2 pr-3 text-right font-mono-num text-slate-200">
                            {formatPrice(s.entryPrice, s.instrument)}
                          </td>
                          <td className="py-2 pr-3 text-right font-mono-num text-rose-300">
                            {formatPrice(s.stopLoss, s.instrument)}
                          </td>
                          <td className="py-2 pr-3 text-right font-mono-num text-emerald-300">
                            {formatPrice(s.tp1, s.instrument)}
                          </td>
                          <td
                            className={`py-2 pr-3 text-right font-mono-num font-semibold ${
                              s.resultPoints >= 0 ? 'text-emerald-400' : 'text-rose-400'
                            }`}
                          >
                            {formatSignedPoints(s.resultPoints)}
                          </td>
                          <td className={`py-2 text-right font-medium whitespace-nowrap ${out.colorClass}`}>
                            {out.label}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : (
        /* Real Executed Trades Journal (Strictly Separated) */
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div className="panel-surface rounded-xl p-3">
              <div className="text-[11px] text-slate-400">Trades réels enregistrés</div>
              <div className="font-mono-num text-base font-bold text-slate-100 mt-1">{stats.realTradesCount}</div>
            </div>
            <div className="panel-surface rounded-xl p-3">
              <div className="text-[11px] text-slate-400">Taux de réussite réel</div>
              <div className="font-mono-num text-base font-bold text-cyan-300 mt-1">{stats.realTradesWinRate}%</div>
            </div>
            <div className="panel-surface rounded-xl p-3">
              <div className="text-[11px] text-slate-400">Points nets réels</div>
              <div className="font-mono-num text-base font-bold text-slate-100 mt-1">
                {formatSignedPoints(stats.realTradesNetPoints)}
              </div>
            </div>
            <div className="panel-surface rounded-xl p-3">
              <div className="text-[11px] text-slate-400">PnL net réel (après frais)</div>
              <div
                className={`font-mono-num text-base font-bold mt-1 ${
                  stats.realTradesNetUsd >= 0 ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {formatUsd(stats.realTradesNetUsd)}
              </div>
            </div>
          </div>

          <form onSubmit={handleAddTrade} className="panel-surface rounded-xl p-4 space-y-3">
            <h3 className="text-sm font-bold text-slate-100 flex items-center gap-2">
              <Plus className="w-4 h-4 text-cyan-400" />
              Ajouter une transaction exécutée manuellement
            </h3>
            <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-2.5 text-xs">
              <select
                value={rtInst}
                onChange={(e) => setRtInst(e.target.value as InstrumentSymbol)}
                className="bg-[#071024] border border-blue-500/25 rounded-lg px-2.5 py-1.5 text-slate-100"
              >
                <option value="NQ">NQ</option>
                <option value="ES">ES</option>
                <option value="GC">GC</option>
                <option value="YM">YM</option>
              </select>
              <select
                value={rtDir}
                onChange={(e) => setRtDir(e.target.value as SignalDirection)}
                className="bg-[#071024] border border-blue-500/25 rounded-lg px-2.5 py-1.5 text-slate-100"
              >
                <option value="BUY">BUY</option>
                <option value="SELL">SELL</option>
              </select>
              <input
                type="text"
                placeholder="Stratégie"
                value={rtStrat}
                onChange={(e) => setRtStrat(e.target.value)}
                className="bg-[#071024] border border-blue-500/25 rounded-lg px-2.5 py-1.5 text-slate-100"
              />
              <input
                type="number"
                step="any"
                required
                placeholder="Prix entrée"
                value={rtEntry}
                onChange={(e) => setRtEntry(e.target.value)}
                className="bg-[#071024] border border-blue-500/25 rounded-lg px-2.5 py-1.5 font-mono-num text-slate-100"
              />
              <input
                type="number"
                step="any"
                required
                placeholder="Prix sortie"
                value={rtExit}
                onChange={(e) => setRtExit(e.target.value)}
                className="bg-[#071024] border border-blue-500/25 rounded-lg px-2.5 py-1.5 font-mono-num text-slate-100"
              />
              <input
                type="number"
                min="1"
                placeholder="Contrats"
                value={rtContracts}
                onChange={(e) => setRtContracts(e.target.value)}
                className="bg-[#071024] border border-blue-500/25 rounded-lg px-2.5 py-1.5 font-mono-num text-slate-100"
              />
              <input
                type="number"
                step="0.1"
                min="0"
                placeholder="Frais ($)"
                value={rtFees}
                onChange={(e) => setRtFees(e.target.value)}
                className="bg-[#071024] border border-blue-500/25 rounded-lg px-2.5 py-1.5 font-mono-num text-slate-100"
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <input
                type="text"
                placeholder="Notes d’exécution (optionnel)..."
                value={rtNotes}
                onChange={(e) => setRtNotes(e.target.value)}
                className="flex-1 min-w-[200px] bg-[#071024] border border-blue-500/25 rounded-lg px-3 py-1.5 text-xs text-slate-100"
              />
              <button
                type="submit"
                className="px-4 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-semibold"
              >
                Enregistrer le trade
              </button>
            </div>
          </form>

          <div className="panel-surface rounded-xl p-4 overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="text-slate-400 border-b border-blue-500/20">
                  <th className="py-2 pr-3 font-medium">Date</th>
                  <th className="py-2 pr-3 font-medium">Instrument</th>
                  <th className="py-2 pr-3 font-medium">Sens</th>
                  <th className="py-2 pr-3 font-medium text-right">Entrée</th>
                  <th className="py-2 pr-3 font-medium text-right">Sortie</th>
                  <th className="py-2 pr-3 font-medium text-right">Points</th>
                  <th className="py-2 pr-3 font-medium text-right">Net ($)</th>
                  <th className="py-2 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {realTrades.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-slate-500">
                      Aucune transaction réelle saisie. Cette section reste strictement séparée des signaux automatiques.
                    </td>
                  </tr>
                ) : (
                  realTrades.map((t) => (
                    <tr key={t.id} className="border-b border-blue-500/10">
                      <td className="py-2 pr-3 font-mono-num text-slate-300">{formatShortDateTime(t.executedAt)}</td>
                      <td className="py-2 pr-3 font-semibold text-slate-100">
                        {t.instrument} · {t.contracts}ct
                      </td>
                      <td className={`py-2 pr-3 font-semibold ${t.direction === 'BUY' ? 'text-emerald-400' : 'text-rose-400'}`}>
                        {t.direction}
                      </td>
                      <td className="py-2 pr-3 text-right font-mono-num">{formatPrice(t.entryPrice, t.instrument)}</td>
                      <td className="py-2 pr-3 text-right font-mono-num">{formatPrice(t.exitPrice, t.instrument)}</td>
                      <td className={`py-2 pr-3 text-right font-mono-num ${t.points >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                        {formatSignedPoints(t.points)}
                      </td>
                      <td className={`py-2 pr-3 text-right font-mono-num font-semibold ${t.pnlUsd - t.feesUsd >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                        {formatUsd(t.pnlUsd - t.feesUsd)}
                      </td>
                      <td className="py-2 text-right">
                        <button
                          type="button"
                          onClick={() => onDeleteRealTrade(t.id)}
                          className="p-1 text-rose-400 hover:bg-rose-500/15 rounded"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
