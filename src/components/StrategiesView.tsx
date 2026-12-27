import React, { useState } from 'react';
import {
  CheckCircle2,
  Clock,
  History,
  Save,
  ShieldCheck,
  Sparkles,
  Trash2,
  XCircle,
} from 'lucide-react';
import type { StrategyAnalysisResult, StrategyDefinition } from '../shared/types';
import { formatDateTime } from '../utils/format';

interface StrategiesViewProps {
  strategies: StrategyDefinition[];
  activeStrategyId: string;
  analysis: StrategyAnalysisResult | null;
  onActivateStrategy: (id: string) => void;
  onUpdateStrategy: (
    id: string,
    patch: Partial<StrategyDefinition> & { versionNote?: string }
  ) => Promise<void>;
  onDeleteStrategy: (id: string) => Promise<void>;
  onOpenLab: () => void;
}

const PARAM_LABELS: Record<string, string> = {
  swingLength: 'Longueur des swings (barres)',
  fvgMinAtrRatio: 'Taille min. FVG (ratio ATR)',
  sweepLookback: 'Fenêtre Liquidity Sweep (barres)',
  rr1: 'Ratio Risk/Reward TP1',
  rr2: 'Ratio Risk/Reward TP2',
  requireKillZoneBonus: 'Bonus horaire Kill Zones',
  usePremiumDiscount: 'Filtre Premium / Discount (50%)',
  minConfidence: 'Score de confiance minimum (%)',
  impulseAtrMultiplier: 'Multiplicateur impulsion ATR',
  requireRetestConfirmation: 'Exiger retest confirmé',
  detectInducement: 'Détecter Inducement (IDM)',
  emaPeriod: 'Période EMA de tendance',
  minTrendSlopeAtr: 'Pente min. tendance (ratio ATR)',
  maxPullbackBars: 'Longueur max. pullback (barres)',
  requireSignalBarClose: 'Exiger clôture bougie de signal',
};

export const StrategiesView: React.FC<StrategiesViewProps> = ({
  strategies,
  activeStrategyId,
  analysis,
  onActivateStrategy,
  onUpdateStrategy,
  onDeleteStrategy,
  onOpenLab,
}) => {
  const [selectedId, setSelectedId] = useState(activeStrategyId);
  const selected = strategies.find((s) => s.id === selectedId) || strategies[0];
  const [draftParams, setDraftParams] = useState<Record<string, number | boolean | string>>(
    selected?.parameters || {}
  );
  const [versionNote, setVersionNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const handleSelect = (s: StrategyDefinition) => {
    setSelectedId(s.id);
    setDraftParams({ ...s.parameters });
    setVersionNote('');
    setFeedback(null);
  };

  const handleSave = async () => {
    if (!selected) return;
    setSaving(true);
    setFeedback(null);
    try {
      await onUpdateStrategy(selected.id, {
        parameters: draftParams,
        versionNote: versionNote.trim() || 'Ajustement des paramètres depuis l’interface.',
      });
      setVersionNote('');
      setFeedback('Paramètres enregistrés et nouvelle version archivée.');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Erreur de sauvegarde');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-100">Stratégies & Moteurs d’Analyse</h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Chaque moteur fonctionne de manière indépendante avec des règles programmées vérifiables. Une seule stratégie est active à la fois.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenLab}
          className="cta-live-btn flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold text-white whitespace-nowrap shrink-0"
        >
          <Sparkles className="w-4 h-4" />
          Concevoir une stratégie (IA)
        </button>
      </div>

      {/* Strategy Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {strategies.map((strat) => {
          const isActive = strat.id === activeStrategyId;
          const isSelected = strat.id === selected?.id;
          return (
            <div
              key={strat.id}
              onClick={() => handleSelect(strat)}
              className={`panel-surface rounded-xl p-4 cursor-pointer transition-all space-y-2.5 ${
                isSelected ? 'ring-1 ring-cyan-400/70 bg-[#102044]' : 'hover:border-blue-400/40'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-base font-bold text-slate-100">{strat.name}</h3>
                    <span className="font-mono-num text-[11px] text-slate-400">v{strat.version}</span>
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    {strat.isDefault
                      ? 'Stratégie par défaut'
                      : strat.isCustom
                      ? 'Stratégie personnalisée (IA)'
                      : 'Moteur indépendant'}
                  </div>
                </div>
                {isActive && (
                  <span className="text-[11px] font-semibold text-emerald-400 flex items-center gap-1 whitespace-nowrap">
                    <ShieldCheck className="w-3.5 h-3.5" /> Active
                  </span>
                )}
              </div>

              <p className="text-xs text-slate-300 leading-relaxed line-clamp-3">{strat.description}</p>

              <div className="flex items-center justify-between pt-2 border-t border-blue-500/15">
                <span className="text-[11px] text-slate-400">
                  {strat.rules.length} règles · {strat.versions.length} version{strat.versions.length > 1 ? 's' : ''}
                </span>
                {!isActive ? (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onActivateStrategy(strat.id);
                    }}
                    className="px-2.5 py-1 text-[11px] font-semibold rounded-md bg-blue-600/25 hover:bg-blue-600 text-blue-200 hover:text-white border border-blue-500/35 transition-colors"
                  >
                    Activer
                  </button>
                ) : (
                  <span className="text-[11px] text-cyan-300 font-medium">Sélectionnée</span>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Selected Strategy Details */}
      {selected && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* Rules & Live Detections */}
          <div className="lg:col-span-1 panel-surface rounded-xl p-4 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-100">Règles programmées · {selected.name}</h3>
              {selected.isCustom && (
                <button
                  type="button"
                  onClick={() => onDeleteStrategy(selected.id)}
                  className="p-1.5 rounded-md text-rose-400 hover:bg-rose-500/15"
                  title="Supprimer cette stratégie personnalisée"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </div>

            <ul className="space-y-2 text-xs text-slate-300">
              {selected.rules.map((r, i) => (
                <li key={i} className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  <span>{r}</span>
                </li>
              ))}
            </ul>

            <div className="pt-3 border-t border-blue-500/15 space-y-1.5">
              <div className="text-xs font-semibold text-slate-200">Timeframes pris en charge</div>
              <div className="flex flex-wrap gap-1.5 text-[11px] font-mono-num text-cyan-300">
                {selected.timeframes.map((tf) => (
                  <span key={tf} className="px-2 py-0.5 bg-[#071024] rounded border border-blue-500/20">
                    {tf}
                  </span>
                ))}
              </div>
            </div>

            {selected.id === activeStrategyId && analysis && analysis.rejectedSetups.length > 0 && (
              <div className="pt-3 border-t border-blue-500/15 space-y-2">
                <div className="text-xs font-semibold text-amber-300 flex items-center gap-1.5">
                  <XCircle className="w-3.5 h-3.5" /> Dernières configurations rejetées
                </div>
                <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                  {analysis.rejectedSetups.map((rej, i) => (
                    <div
                      key={i}
                      className="text-[11px] bg-[#071024] border border-amber-500/20 rounded-lg p-2 text-slate-300"
                    >
                      <div className="font-mono-num text-slate-400 mb-0.5">
                        {rej.direction} @ {rej.price} · {formatDateTime(rej.time)}
                      </div>
                      <div>{rej.reason}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Parameters Editor */}
          <div className="lg:col-span-1 panel-surface rounded-xl p-4 space-y-3">
            <h3 className="text-sm font-bold text-slate-100">Paramètres du moteur</h3>
            <div className="space-y-2.5">
              {Object.entries(draftParams).map(([key, val]) => (
                <div key={key} className="flex items-center justify-between gap-3 text-xs">
                  <label className="text-slate-300">{PARAM_LABELS[key] || key}</label>
                  {typeof val === 'boolean' ? (
                    <input
                      type="checkbox"
                      checked={val}
                      onChange={(e) => setDraftParams((prev) => ({ ...prev, [key]: e.target.checked }))}
                      className="w-4 h-4 accent-blue-500"
                    />
                  ) : (
                    <input
                      type={typeof val === 'number' ? 'number' : 'text'}
                      step="any"
                      value={val}
                      onChange={(e) =>
                        setDraftParams((prev) => ({
                          ...prev,
                          [key]: typeof val === 'number' ? Number(e.target.value) : e.target.value,
                        }))
                      }
                      className="w-24 bg-[#071024] border border-blue-500/25 rounded-md px-2 py-1 text-right font-mono-num text-slate-100 focus:outline-none focus:border-cyan-400"
                    />
                  )}
                </div>
              ))}
            </div>

            <div className="pt-2 space-y-2">
              <input
                type="text"
                placeholder="Note de version (optionnel)..."
                value={versionNote}
                onChange={(e) => setVersionNote(e.target.value)}
                className="w-full bg-[#071024] border border-blue-500/25 rounded-lg px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
              />
              <button
                type="button"
                disabled={saving}
                onClick={handleSave}
                className="w-full flex items-center justify-center gap-2 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-semibold transition-colors"
              >
                <Save className="w-3.5 h-3.5" />
                {saving ? 'Sauvegarde...' : 'Enregistrer et versionner'}
              </button>
              {feedback && <p className="text-[11px] text-emerald-400">{feedback}</p>}
            </div>
          </div>

          {/* Version History */}
          <div className="lg:col-span-1 panel-surface rounded-xl p-4 space-y-3">
            <h3 className="text-sm font-bold text-slate-100 flex items-center gap-2">
              <History className="w-4 h-4 text-cyan-400" />
              Historique des versions
            </h3>
            <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
              {selected.versions.map((v, i) => (
                <div
                  key={`${v.version}-${i}`}
                  className="bg-[#071024]/80 border border-blue-500/15 rounded-lg p-3 space-y-1 text-xs"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono-num font-bold text-cyan-300">v{v.version}</span>
                    <span className="text-[10px] text-slate-400 flex items-center gap-1">
                      <Clock className="w-3 h-3" /> {formatDateTime(v.createdAt)}
                    </span>
                  </div>
                  <p className="text-slate-300 text-[11px]">{v.summary}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
