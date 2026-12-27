import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  FileCode2,
  Send,
  Trash2,
} from 'lucide-react';
import type {
  AIProvidersStatus,
  ChatMessage,
  CustomStrategySpec,
  InstrumentSymbol,
  StrategyDefinition,
  Timeframe,
} from '../shared/types';
import { formatTimeOnly } from '../utils/format';

interface AIStrategyLabViewProps {
  messages: ChatMessage[];
  aiProviders: AIProvidersStatus;
  symbol: InstrumentSymbol;
  timeframe: Timeframe;
  strategyId: string;
  onSendMessage: (provider: 'gemini' | 'openai', message: string) => Promise<void>;
  onClearChat: () => Promise<void>;
  onExtractSpec: () => Promise<{ name: string; description: string; spec: CustomStrategySpec }>;
  onSaveCustomStrategy: (payload: Partial<StrategyDefinition>) => Promise<void>;
  sending: boolean;
}

const QUICK_PROMPTS = [
  'Explique le dernier signal détecté et pourquoi les autres configurations ont été rejetées.',
  'Je veux créer une stratégie ORB (Opening Range Breakout) sur NQ 5m avec filtre VWAP et confirmation FVG.',
  'Décompose une stratégie de cassure + retest sur GC 15m avec SL sous la bougie d’impulsion et R:R 1:2.',
];

export const AIStrategyLabView: React.FC<AIStrategyLabViewProps> = ({
  messages,
  aiProviders,
  symbol,
  timeframe,
  onSendMessage,
  onClearChat,
  onExtractSpec,
  onSaveCustomStrategy,
  sending,
}) => {
  const [provider, setProvider] = useState<'gemini' | 'openai'>('gemini');
  const [input, setInput] = useState('');
  const [extracting, setExtracting] = useState(false);
  const [draftSpec, setDraftSpec] = useState<{
    name: string;
    description: string;
    spec: CustomStrategySpec;
  } | null>(null);
  const [specError, setSpecError] = useState<string | null>(null);
  const [savedOk, setSavedOk] = useState<string | null>(null);

  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, sending]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const txt = input.trim();
    if (!txt || sending) return;
    setInput('');
    await onSendMessage(provider, txt);
  };

  const handleExtract = async () => {
    setExtracting(true);
    setSpecError(null);
    setSavedOk(null);
    try {
      const res = await onExtractSpec();
      setDraftSpec(res);
    } catch (err) {
      setSpecError(err instanceof Error ? err.message : 'Erreur d’extraction');
    } finally {
      setExtracting(false);
    }
  };

  const handleApproveAndSave = async () => {
    if (!draftSpec) return;
    setSpecError(null);
    try {
      await onSaveCustomStrategy({
        name: draftSpec.name,
        shortName: draftSpec.name.slice(0, 14),
        description: draftSpec.description,
        approved: true,
        rules: [
          ...draftSpec.spec.entryLongRules.map((r) => `BUY : ${r}`),
          ...draftSpec.spec.entryShortRules.map((r) => `SELL : ${r}`),
          `SL : ${draftSpec.spec.stopLossRule}`,
          `TP : ${draftSpec.spec.takeProfitRule}`,
          `Invalidation : ${draftSpec.spec.invalidationRule}`,
        ],
        timeframes: draftSpec.spec.timeframes,
        parameters: {
          rr1: draftSpec.spec.riskRewardTarget,
          rr2: Number((draftSpec.spec.riskRewardTarget * 1.6).toFixed(1)),
          minConfidence: 60,
        },
        spec: draftSpec.spec,
      });
      setSavedOk(`Stratégie « ${draftSpec.name} » approuvée et enregistrée dans le moteur.`);
      setDraftSpec(null);
    } catch (err) {
      setSpecError(err instanceof Error ? err.message : 'Échec de l’enregistrement');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-100">AI Strategy Lab — GPT / Gemini</h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Expliquez vos stratégies en langage naturel, analysez les signaux réels ({symbol} · {timeframe}) et générez une fiche technique prête à valider.
          </p>
        </div>

        {/* Provider Selector */}
        <div className="flex items-center gap-2">
          <div className="flex items-center bg-[#060d1f] border border-blue-500/25 rounded-lg p-1">
            <button
              type="button"
              onClick={() => setProvider('gemini')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                provider === 'gemini' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              Gemini {aiProviders.gemini.configured ? '· Prêt' : '· Non configuré'}
            </button>
            <button
              type="button"
              onClick={() => setProvider('openai')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                provider === 'openai' ? 'bg-emerald-600 text-white' : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              GPT {aiProviders.openai.configured ? '· Prêt' : '· Facultatif'}
            </button>
          </div>
          <button
            type="button"
            onClick={onClearChat}
            title="Effacer la conversation"
            className="p-2 rounded-lg panel-surface text-slate-400 hover:text-rose-400 transition-colors"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      {provider === 'openai' && !aiProviders.openai.configured && (
        <div className="bg-blue-500/10 border border-blue-400/30 rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-200">
          <span>
            GPT (OpenAI) est <strong>facultatif</strong> et n’est pas encore configuré côté serveur. Ajoutez <code className="font-mono-num text-cyan-300">OPENAI_API_KEY</code> dans <strong>Settings &gt; Secrets</strong> lorsque vous souhaiterez l’utiliser.
          </span>
          <button
            type="button"
            onClick={() => setProvider('gemini')}
            className="px-3 py-1 rounded-md bg-blue-600 hover:bg-blue-500 text-white font-semibold whitespace-nowrap"
          >
            Utiliser Gemini
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 min-h-[540px]">
        {/* Chat Workspace */}
        <div className="lg:col-span-2 panel-surface rounded-xl flex flex-col overflow-hidden h-[580px]">
          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            {messages.map((m) => (
              <div
                key={m.id}
                className={`flex gap-3 ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                {m.role === 'assistant' && (
                  <div
                    className={`w-8 h-8 rounded-full shrink-0 flex items-center justify-center ${
                      m.provider === 'openai' ? 'bg-emerald-500/20 text-emerald-300' : 'bg-blue-500/20 text-cyan-300'
                    }`}
                  >
                    <Bot className="w-4 h-4" />
                  </div>
                )}
                <div
                  className={`max-w-[82%] rounded-xl px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap ${
                    m.role === 'user'
                      ? 'bg-blue-600 text-white'
                      : m.error
                      ? 'bg-rose-500/15 border border-rose-500/30 text-rose-200'
                      : 'bg-[#102044] border border-blue-500/20 text-slate-200'
                  }`}
                >
                  {m.content}
                  <div className="text-[10px] opacity-65 mt-1.5 flex items-center justify-between gap-4 font-mono-num">
                    <span>{m.role === 'assistant' ? `${m.provider === 'openai' ? 'GPT' : 'Gemini'} (${m.model})` : 'Vous'}</span>
                    <span>{formatTimeOnly(m.createdAt)}</span>
                  </div>
                </div>
              </div>
            ))}
            {sending && (
              <div className="text-xs text-cyan-300 pl-11">
                {provider === 'openai' ? 'GPT' : 'Gemini'} analyse le contexte de marché réel...
              </div>
            )}
            <div ref={endRef} />
          </div>

          {/* Quick prompts */}
          <div className="px-4 py-2 border-t border-blue-500/15 bg-[#071024]/60 flex gap-2 overflow-x-auto">
            {QUICK_PROMPTS.map((q, i) => (
              <button
                key={i}
                type="button"
                onClick={() => setInput(q)}
                className="text-[11px] text-slate-300 hover:text-cyan-300 bg-[#0d1b3a] border border-blue-500/20 px-2.5 py-1 rounded-md whitespace-nowrap shrink-0"
              >
                {q.slice(0, 48)}...
              </button>
            ))}
          </div>

          {/* Input */}
          <form onSubmit={handleSubmit} className="p-3 border-t border-blue-500/20 flex items-center gap-2 bg-[#081229]">
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={`Posez une question ou décrivez une stratégie à ${provider === 'openai' ? 'GPT' : 'Gemini'}...`}
              className="flex-1 bg-[#050b18] border border-blue-500/30 rounded-lg px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
            />
            <button
              type="submit"
              disabled={sending || !input.trim()}
              className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5"
            >
              <Send className="w-3.5 h-3.5" />
              Envoyer
            </button>
          </form>
        </div>

        {/* Structured Technical Spec Panel */}
        <div className="panel-surface rounded-xl p-4 flex flex-col gap-3 h-[580px] overflow-y-auto">
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-blue-500/20">
            <h3 className="text-sm font-bold text-slate-100 flex items-center gap-2">
              <FileCode2 className="w-4 h-4 text-cyan-400" />
              Fiche Technique
            </h3>
          </div>

          <p className="text-xs text-slate-400 leading-relaxed">
            Convertissez votre discussion avec l’IA en spécification structurée vérifiable. Vous devez approuver explicitement la stratégie avant son activation.
          </p>

          <button
            type="button"
            disabled={extracting || messages.length < 2}
            onClick={handleExtract}
            className="w-full py-2 rounded-lg cta-live-btn text-white text-xs font-semibold disabled:opacity-50"
          >
            {extracting ? 'Extraction JSON en cours...' : 'Générer la fiche technique'}
          </button>

          {specError && (
            <div className="text-xs text-rose-300 bg-rose-500/15 border border-rose-500/30 rounded-lg p-2.5 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{specError}</span>
            </div>
          )}

          {savedOk && (
            <div className="text-xs text-emerald-300 bg-emerald-500/15 border border-emerald-500/30 rounded-lg p-2.5 flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{savedOk}</span>
            </div>
          )}

          {draftSpec ? (
            <div className="space-y-3 text-xs flex-1">
              <div>
                <label className="text-slate-400 block mb-1">Nom de la stratégie</label>
                <input
                  type="text"
                  value={draftSpec.name}
                  onChange={(e) => setDraftSpec({ ...draftSpec, name: e.target.value })}
                  className="w-full bg-[#071024] border border-blue-500/25 rounded-md px-2.5 py-1.5 text-slate-100 font-semibold"
                />
              </div>

              <div className="flex items-center justify-between bg-[#071024] border border-blue-500/15 rounded-lg p-2.5">
                <span className="text-slate-400">Précision des règles</span>
                <span
                  className={`font-mono-num font-bold ${
                    draftSpec.spec.completenessScore >= 75 ? 'text-emerald-400' : 'text-amber-400'
                  }`}
                >
                  {draftSpec.spec.completenessScore}%
                </span>
              </div>

              <div className="space-y-1">
                <div className="text-slate-400">Moteur quantitatif socle</div>
                <div className="font-mono-num text-cyan-300 uppercase">{draftSpec.spec.baseEngine}</div>
              </div>

              <div className="space-y-1">
                <div className="text-slate-400">Conditions BUY</div>
                <ul className="space-y-0.5 text-slate-200">
                  {draftSpec.spec.entryLongRules.map((r, i) => (
                    <li key={i}>• {r}</li>
                  ))}
                </ul>
              </div>

              <div className="space-y-1">
                <div className="text-slate-400">Conditions SELL</div>
                <ul className="space-y-0.5 text-slate-200">
                  {draftSpec.spec.entryShortRules.map((r, i) => (
                    <li key={i}>• {r}</li>
                  ))}
                </ul>
              </div>

              <div className="grid grid-cols-1 gap-1.5 bg-[#071024]/70 rounded-lg p-2.5 border border-blue-500/15">
                <div>
                  <span className="text-rose-400 font-semibold">SL : </span>
                  <span className="text-slate-300">{draftSpec.spec.stopLossRule}</span>
                </div>
                <div>
                  <span className="text-emerald-400 font-semibold">TP : </span>
                  <span className="text-slate-300">{draftSpec.spec.takeProfitRule}</span>
                </div>
                <div>
                  <span className="text-amber-400 font-semibold">Invalidation : </span>
                  <span className="text-slate-300">{draftSpec.spec.invalidationRule}</span>
                </div>
              </div>

              {draftSpec.spec.missingDetails.length > 0 && (
                <div className="bg-amber-500/10 border border-amber-500/25 rounded-lg p-2.5">
                  <div className="text-amber-300 font-semibold mb-1">Détails à préciser</div>
                  <ul className="space-y-0.5 text-amber-100/90">
                    {draftSpec.spec.missingDetails.map((d, i) => (
                      <li key={i}>• {d}</li>
                    ))}
                  </ul>
                </div>
              )}

              <button
                type="button"
                onClick={handleApproveAndSave}
                className="w-full py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold transition-colors"
              >
                Approuver et enregistrer la stratégie
              </button>
            </div>
          ) : (
            <div className="flex-1 flex items-center justify-center text-center text-xs text-slate-500 px-4">
              Décrivez vos règles d’entrée, SL, TP et invalidation dans le chat puis cliquez sur « Générer la fiche technique ».
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
