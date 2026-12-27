import React from 'react';
import { X, ArrowUpRight, ArrowDownRight, ShieldAlert, CheckCircle2, MessageSquareText } from 'lucide-react';
import type { SignalRecord } from '../shared/types';
import { formatDateTime, formatOutcomeLabel, formatPrice, formatSignedPoints, formatUsd } from '../utils/format';

interface SignalDetailModalProps {
  signal: SignalRecord | null;
  onClose: () => void;
  onAskAI: (prompt: string) => void;
}

export const SignalDetailModal: React.FC<SignalDetailModalProps> = ({ signal, onClose, onAskAI }) => {
  if (!signal) return null;
  const isBuy = signal.direction === 'BUY';
  const outcomeInfo = formatOutcomeLabel(signal.outcome);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
      <div className="panel-surface-elevated rounded-xl w-full max-w-xl max-h-[90vh] overflow-y-auto p-5 space-y-4">
        <div className="flex items-start justify-between gap-3 pb-3 border-b border-blue-500/20">
          <div className="flex items-center gap-3">
            <div
              className={`w-10 h-10 rounded-lg flex items-center justify-center ${
                isBuy ? 'bg-emerald-500/20 text-emerald-400' : 'bg-rose-500/20 text-rose-400'
              }`}
            >
              {isBuy ? <ArrowUpRight className="w-6 h-6" /> : <ArrowDownRight className="w-6 h-6" />}
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-100">
                Signal {signal.direction} · {signal.instrument} ({signal.timeframe})
              </h3>
              <p className="text-xs text-slate-400">
                Stratégie {signal.strategyName} · {formatDateTime(signal.timestamp)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-white/5"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Price levels */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div className="bg-[#071024] border border-blue-500/15 rounded-lg p-2.5">
            <div className="text-[11px] text-slate-400">Entrée proposée</div>
            <div className="font-mono-num text-sm font-bold text-cyan-300">
              {formatPrice(signal.entryPrice, signal.instrument)}
            </div>
          </div>
          <div className="bg-[#071024] border border-rose-500/20 rounded-lg p-2.5">
            <div className="text-[11px] text-slate-400">Stop Loss</div>
            <div className="font-mono-num text-sm font-bold text-rose-400">
              {formatPrice(signal.stopLoss, signal.instrument)}
            </div>
          </div>
          <div className="bg-[#071024] border border-emerald-500/20 rounded-lg p-2.5">
            <div className="text-[11px] text-slate-400">Take Profit 1 (1:{signal.riskReward1})</div>
            <div className="font-mono-num text-sm font-bold text-emerald-400">
              {formatPrice(signal.tp1, signal.instrument)}
            </div>
          </div>
          <div className="bg-[#071024] border border-emerald-500/20 rounded-lg p-2.5">
            <div className="text-[11px] text-slate-400">Take Profit 2 (1:{signal.riskReward2})</div>
            <div className="font-mono-num text-sm font-bold text-emerald-300">
              {formatPrice(signal.tp2, signal.instrument)}
            </div>
          </div>
        </div>

        {/* Outcome & Metadata */}
        <div className="grid grid-cols-3 gap-2.5 text-xs">
          <div className="bg-[#071024]/70 rounded-lg p-2.5 border border-blue-500/15">
            <div className="text-slate-400">Statut</div>
            <div className={`font-semibold mt-0.5 ${outcomeInfo.colorClass}`}>
              {outcomeInfo.label} · {signal.stage === 'FORMING' ? 'En formation' : 'Confirmé'}
            </div>
          </div>
          <div className="bg-[#071024]/70 rounded-lg p-2.5 border border-blue-500/15">
            <div className="text-slate-400">Résultat théorique</div>
            <div
              className={`font-mono-num font-semibold mt-0.5 ${
                signal.resultPoints >= 0 ? 'text-emerald-400' : 'text-rose-400'
              }`}
            >
              {formatSignedPoints(signal.resultPoints)} ({formatUsd(signal.theoreticalUsd)})
            </div>
          </div>
          <div className="bg-[#071024]/70 rounded-lg p-2.5 border border-blue-500/15">
            <div className="text-slate-400">Confiance calculée</div>
            <div className="font-mono-num font-bold text-cyan-300 mt-0.5">{signal.confidence}%</div>
          </div>
        </div>

        {/* Explanation */}
        <div className="space-y-1.5">
          <div className="text-xs font-semibold text-slate-200">Explication technique</div>
          <p className="text-xs text-slate-300 leading-relaxed bg-[#071024]/60 p-3 rounded-lg border border-blue-500/15">
            {signal.explanation}
          </p>
        </div>

        {/* Confidence breakdown */}
        {signal.confidenceBreakdown.length > 0 && (
          <div className="space-y-2">
            <div className="text-xs font-semibold text-slate-200">Décomposition du score de règles</div>
            <div className="space-y-1.5">
              {signal.confidenceBreakdown.map((item, idx) => {
                const pct = Math.round((item.points / Math.max(1, item.maxPoints)) * 100);
                return (
                  <div key={idx} className="space-y-0.5">
                    <div className="flex justify-between text-[11px] text-slate-300">
                      <span>{item.label}</span>
                      <span className="font-mono-num text-slate-400">
                        {item.points}/{item.maxPoints}
                      </span>
                    </div>
                    <div className="h-1.5 bg-[#071024] rounded-full overflow-hidden">
                      <div
                        className="h-full bg-gradient-to-r from-blue-500 to-cyan-400 rounded-full"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Confirmations & Invalidation */}
        <div className="grid sm:grid-cols-2 gap-3 text-xs">
          <div className="space-y-1.5">
            <div className="font-semibold text-emerald-400 flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5" /> Confirmations
            </div>
            <ul className="space-y-1 text-slate-300">
              {signal.confirmations.map((c, i) => (
                <li key={i} className="leading-snug">
                  • {c}
                </li>
              ))}
            </ul>
          </div>
          <div className="space-y-1.5">
            <div className="font-semibold text-rose-400 flex items-center gap-1.5">
              <ShieldAlert className="w-3.5 h-3.5" /> Invalidation
            </div>
            <ul className="space-y-1 text-slate-300">
              {signal.invalidationConditions.map((c, i) => (
                <li key={i} className="leading-snug">
                  • {c}
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 pt-3 border-t border-blue-500/20">
          <span className="text-[11px] text-slate-400">
            Source : {signal.dataMode === 'delayed' ? 'Flux différé réel' : 'Historique réel'} · Analyse uniquement
          </span>
          <button
            type="button"
            onClick={() => {
              onAskAI(
                `Explique en détail pourquoi ce signal ${signal.direction} sur ${signal.instrument} (${signal.timeframe}, stratégie ${signal.strategyName}) à ${signal.entryPrice} avec SL ${signal.stopLoss} et TP1 ${signal.tp1} a été généré (confiance ${signal.confidence}%), et quels risques principaux surveiller.`
              );
              onClose();
            }}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-500 text-white transition-colors"
          >
            <MessageSquareText className="w-3.5 h-3.5" />
            Analyser avec l’IA
          </button>
        </div>
      </div>
    </div>
  );
};
