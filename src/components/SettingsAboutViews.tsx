import React, { useState } from 'react';
import { Database, RefreshCw, ShieldAlert, Cpu, Wifi } from 'lucide-react';
import type {
  AIProvidersStatus,
  AppSettings,
  InstrumentConfig,
  MarketMeta,
  Timeframe,
} from '../shared/types';
import { formatDateTime, formatFeedMode, formatMarketTimeNY, formatTimeOnly } from '../utils/format';

interface SettingsViewProps {
  settings: AppSettings;
  aiProviders: AIProvidersStatus;
  connection: {
    connected: boolean;
    provider: string;
    lastSuccessfulFetch: string | null;
    lastError: string | null;
    latencyMs: number | null;
  };
  storageInfo: { backend: string; path: string; sizeBytes: number };
  onSettingsPatch: (patch: Partial<AppSettings>) => void;
  onManualReconnect: () => Promise<void>;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  aiProviders,
  connection,
  storageInfo,
  onSettingsPatch,
  onManualReconnect,
}) => {
  const [reconnecting, setReconnecting] = useState(false);

  const handleReconnect = async () => {
    setReconnecting(true);
    try {
      await onManualReconnect();
    } finally {
      setReconnecting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-xl font-bold text-slate-100">Paramètres & Connexion Données</h2>
        <p className="text-xs text-slate-400 mt-0.5">
          Configuration de la surveillance, des calques graphiques et état des connecteurs serveur.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="panel-surface rounded-xl p-4 space-y-3 text-xs">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-100 flex items-center gap-2">
              <Wifi className="w-4 h-4 text-cyan-400" /> Flux de données marché
            </h3>
            <button
              type="button"
              disabled={reconnecting}
              onClick={handleReconnect}
              className="flex items-center gap-1.5 px-3 py-1 rounded-md bg-blue-600 hover:bg-blue-500 text-white font-semibold disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${reconnecting ? 'animate-spin' : ''}`} />
              Actualiser / Reconnecter
            </button>
          </div>
          <div className="space-y-2 bg-[#071024] p-3 rounded-lg border border-blue-500/15">
            <div className="flex justify-between">
              <span className="text-slate-400">Fournisseur actif</span>
              <span className="text-slate-100 font-medium">{connection.provider}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">Statut</span>
              <span className={connection.connected ? 'text-emerald-400 font-semibold' : 'text-rose-400 font-semibold'}>
                {connection.connected ? 'Connecté' : 'Déconnecté'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">Latence dernière requête</span>
              <span className="font-mono-num text-cyan-300">
                {connection.latencyMs ? `${connection.latencyMs} ms` : '—'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">Dernière réception serveur (Maroc)</span>
              <span className="font-mono-num text-slate-200">
                {connection.lastSuccessfulFetch ? formatDateTime(connection.lastSuccessfulFetch) : '—'}
              </span>
            </div>
            {connection.lastError && <div className="text-rose-300 pt-1">{connection.lastError}</div>}
          </div>

          <div className="space-y-2.5 pt-1">
            <label className="flex items-center justify-between text-slate-300">
              <span>Intervalle de rafraîchissement (secondes)</span>
              <input
                type="number"
                min={10}
                max={120}
                value={settings.pollIntervalSeconds}
                onChange={(e) =>
                  onSettingsPatch({ pollIntervalSeconds: Math.max(10, Math.min(120, Number(e.target.value) || 20)) })
                }
                className="w-20 bg-[#071024] border border-blue-500/25 rounded px-2 py-1 text-right font-mono-num text-slate-100"
              />
            </label>
            <label className="flex items-center justify-between text-slate-300">
              <span>Reconnexion automatique</span>
              <input
                type="checkbox"
                checked={settings.autoReconnect}
                onChange={(e) => onSettingsPatch({ autoReconnect: e.target.checked })}
                className="accent-blue-500 w-4 h-4"
              />
            </label>
            <label className="flex items-center justify-between text-slate-300">
              <span>Timeframe par défaut</span>
              <select
                value={settings.defaultTimeframe}
                onChange={(e) => onSettingsPatch({ defaultTimeframe: e.target.value as Timeframe })}
                className="bg-[#071024] border border-blue-500/25 rounded px-2 py-1 text-slate-100 font-mono-num"
              >
                {['1m', '2m', '5m', '15m', '30m', '1h', '4h'].map((tf) => (
                  <option key={tf} value={tf}>
                    {tf}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>

        <div className="panel-surface rounded-xl p-4 space-y-4 text-xs">
          <div className="space-y-2.5">
            <h3 className="text-sm font-bold text-slate-100 flex items-center gap-2">
              <Cpu className="w-4 h-4 text-cyan-400" /> Fournisseurs IA (côté serveur)
            </h3>
            <div className="space-y-2.5 bg-[#071024] p-3 rounded-lg border border-blue-500/15">
              <div className="flex justify-between items-center gap-2">
                <div>
                  <div className="text-slate-200 font-semibold">Gemini ({aiProviders.gemini.model})</div>
                  <div className="text-[10px] text-slate-400">Fournisseur principal actif</div>
                </div>
                <span className={aiProviders.gemini.configured ? 'text-emerald-400 font-semibold' : 'text-amber-400'}>
                  {aiProviders.gemini.configured ? 'Connecté' : 'Clé manquante'}
                </span>
              </div>
              <div className="border-t border-blue-500/15 pt-2 flex justify-between items-center gap-2">
                <div>
                  <div className="text-slate-200 font-semibold">GPT OpenAI ({aiProviders.openai.model})</div>
                  <div className="text-[10px] text-slate-400">Facultatif · n’empêche jamais le fonctionnement</div>
                </div>
                <span className={aiProviders.openai.configured ? 'text-emerald-400 font-semibold' : 'text-slate-400 font-medium'}>
                  {aiProviders.openai.configured ? 'Connecté' : 'Non configuré (facultatif)'}
                </span>
              </div>
            </div>
            <p className="text-[11px] text-slate-400 leading-relaxed">
              L’application fonctionne intégralement avec Gemini seul. Pour activer GPT ultérieurement, ajoutez la variable serveur <code className="font-mono-num text-cyan-300">OPENAI_API_KEY</code> dans <strong>Settings &gt; Secrets</strong>. Aucune clé API n’est saisie ni exposée dans le navigateur.
            </p>
          </div>

          <div className="space-y-2.5 pt-3 border-t border-blue-500/15">
            <h3 className="text-sm font-bold text-slate-100 flex items-center gap-2">
              <Database className="w-4 h-4 text-cyan-400" /> Persistance des données
            </h3>
            <div className="space-y-1.5 bg-[#071024] p-3 rounded-lg border border-blue-500/15">
              <div className="flex justify-between">
                <span className="text-slate-400">Moteur</span>
                <span className="text-slate-200">{storageInfo.backend}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Taille enregistrée</span>
                <span className="font-mono-num text-cyan-300">
                  {(storageInfo.sizeBytes / 1024).toFixed(1)} Ko
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

interface AboutViewProps {
  instruments: InstrumentConfig[];
  quotes: Record<string, MarketMeta | null>;
}

export const AboutView: React.FC<AboutViewProps> = ({ instruments, quotes }) => {
  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-xl font-bold text-slate-100">À propos & Transparence des Données</h2>
        <p className="text-xs text-slate-400 mt-0.5">
          Rapport transparent sur la provenance des prix, les délais de cotation et les limites de cette version.
        </p>
      </div>

      <div className="panel-surface rounded-xl p-4 space-y-3 text-xs leading-relaxed text-slate-300">
        <div className="flex items-start gap-2.5 text-amber-200 bg-amber-500/10 border border-amber-500/25 rounded-lg p-3">
          <ShieldAlert className="w-5 h-5 shrink-0 mt-0.5 text-amber-400" />
          <div>
            <div className="font-bold">Analyse uniquement — aucune exécution d’ordres</div>
            <p className="text-amber-100/90 mt-0.5">
              Cette première version n’est connectée à aucun courtier, n’exécute aucun ordre automatique et ne transmet aucune transaction réelle.
            </p>
          </div>
        </div>

        <h3 className="text-sm font-bold text-slate-100 pt-1">Provenance réelle des marchés Futures</h3>
        <p>
          Les cotations et chandeliers OHLCV sont récupérés côté serveur via l’API publique JSON de <strong>Yahoo Finance Chart</strong> (hôtes <code className="font-mono-num text-cyan-300">query1</code> et <code className="font-mono-num text-cyan-300">query2</code> en bascule automatique), sur les contrats continus officiels CME Globex, COMEX et CBOT :
        </p>

        <div className="overflow-x-auto pt-1">
          <table className="w-full text-xs text-left">
            <thead>
              <tr className="text-slate-400 border-b border-blue-500/20">
                <th className="py-2 pr-3">Instrument</th>
                <th className="py-2 pr-3">Symbole source</th>
                <th className="py-2 pr-3">Place</th>
                <th className="py-2 pr-3 text-right">Dernier prix reçu</th>
                <th className="py-2 pr-3">Mode</th>
                <th className="py-2 pr-3">Dernière bougie (Maroc)</th>
                <th className="py-2 pr-3">Marché (NY)</th>
                <th className="py-2">Réception</th>
              </tr>
            </thead>
            <tbody>
              {instruments.map((inst) => {
                const q = quotes[inst.symbol];
                const mode = q ? formatFeedMode(q.feedMode, q.delayMinutes) : null;
                return (
                  <tr key={inst.symbol} className="border-b border-blue-500/10">
                    <td className="py-2 pr-3 font-semibold text-slate-100">
                      {inst.symbol} — {inst.name}
                    </td>
                    <td className="py-2 pr-3 font-mono-num text-cyan-300">{inst.yahooSymbol}</td>
                    <td className="py-2 pr-3 text-slate-300">{inst.exchange}</td>
                    <td className="py-2 pr-3 text-right font-mono-num text-slate-100">
                      {q ? q.lastPrice.toLocaleString('fr-FR') : 'En attente'}
                    </td>
                    <td className={`py-2 pr-3 font-medium ${mode?.colorClass || 'text-slate-500'}`}>
                      {mode?.label || 'Non connecté'}
                    </td>
                    <td className="py-2 pr-3 font-mono-num text-slate-300">
                      {q ? formatDateTime(q.lastMarketTime) : '—'}
                    </td>
                    <td className="py-2 pr-3 font-mono-num text-slate-400">
                      {q ? formatMarketTimeNY(q.lastMarketTime) : '—'}
                    </td>
                    <td className="py-2 font-mono-num text-cyan-300">
                      {q ? formatTimeOnly(q.lastFetchedAt) : '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <p className="text-slate-400 pt-2">
          <strong>Remarque sur les délais :</strong> les flux Futures gratuits issus de Yahoo Finance présentent un différé de cotation (généralement ~10 minutes pendant les heures d’ouverture CME/COMEX/CBOT). Lorsque le marché est fermé (week-end ou jour férié), l’interface affiche explicitement « Données historiques (marché fermé) » avec la date exacte de la dernière cotation reçue. Pour un flux tick-by-tick institutionnel direct sans délai (ex. Databento ou CME Group Cloud), un abonnement payant avec licence CME est nécessaire.
        </p>
      </div>
    </div>
  );
};
