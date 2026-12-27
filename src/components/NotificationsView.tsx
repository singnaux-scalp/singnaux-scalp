import React, { useMemo, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Bell,
  CheckCheck,
  Info,
  Trash2,
  Volume2,
  VolumeX,
  WifiOff,
} from 'lucide-react';
import type {
  AppSettings,
  InstrumentSymbol,
  NotificationItem,
  StrategyDefinition,
} from '../shared/types';
import { formatDateTime } from '../utils/format';
import { playBuySound, playDisconnectSound, playSellSound } from '../utils/sound';

interface NotificationsViewProps {
  notifications: NotificationItem[];
  settings: AppSettings;
  strategies: StrategyDefinition[];
  onSettingsPatch: (patch: Partial<AppSettings>) => void;
  onMarkAllRead: () => void;
  onClearAll: () => void;
}

export const NotificationsView: React.FC<NotificationsViewProps> = ({
  notifications,
  settings,
  strategies,
  onSettingsPatch,
  onMarkAllRead,
  onClearAll,
}) => {
  const [filterType, setFilterType] = useState<string>('ALL');
  const [filterInstrument, setFilterInstrument] = useState<string>('ALL');

  const filtered = useMemo(() => {
    return notifications.filter((n) => {
      if (filterType !== 'ALL' && n.type !== filterType) return false;
      if (filterInstrument !== 'ALL' && n.instrument !== filterInstrument) return false;
      return true;
    });
  }, [notifications, filterType, filterInstrument]);

  const toggleInstrumentAlert = (sym: InstrumentSymbol) => {
    const exists = settings.alertInstruments.includes(sym);
    const next = exists
      ? settings.alertInstruments.filter((x) => x !== sym)
      : [...settings.alertInstruments, sym];
    onSettingsPatch({ alertInstruments: next });
  };

  const toggleStrategyAlert = (id: string) => {
    const exists = settings.alertStrategies.includes(id);
    const next = exists
      ? settings.alertStrategies.filter((x) => x !== id)
      : [...settings.alertStrategies, id];
    onSettingsPatch({ alertStrategies: next });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-100">Notifications & Alertes</h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Gestion des alertes sonores et visuelles par instrument, stratégie et perte de connexion.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onMarkAllRead}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg panel-surface text-xs text-slate-200 hover:border-cyan-400/40"
          >
            <CheckCheck className="w-3.5 h-3.5" /> Tout marquer lu
          </button>
          <button
            type="button"
            onClick={onClearAll}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg panel-surface text-xs text-rose-300 hover:border-rose-500/40"
          >
            <Trash2 className="w-3.5 h-3.5" /> Vider
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Controls Column */}
        <div className="panel-surface rounded-xl p-4 space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-blue-500/20">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
              {settings.soundEnabled ? (
                <Volume2 className="w-4 h-4 text-cyan-400" />
              ) : (
                <VolumeX className="w-4 h-4 text-slate-500" />
              )}
              Alertes sonores
            </div>
            <button
              type="button"
              onClick={() => onSettingsPatch({ soundEnabled: !settings.soundEnabled })}
              className={`w-11 h-6 rounded-full transition-colors p-0.5 ${
                settings.soundEnabled ? 'bg-blue-600' : 'bg-slate-700'
              }`}
            >
              <span
                className={`block w-5 h-5 rounded-full bg-white transition-transform ${
                  settings.soundEnabled ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          <div className="space-y-2.5 text-xs">
            <label className="flex items-center justify-between text-slate-300">
              <span>Son signal BUY</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={playBuySound}
                  className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[11px]"
                >
                  Tester
                </button>
                <input
                  type="checkbox"
                  checked={settings.soundBuyEnabled}
                  onChange={(e) => onSettingsPatch({ soundBuyEnabled: e.target.checked })}
                  className="accent-emerald-500"
                />
              </div>
            </label>
            <label className="flex items-center justify-between text-slate-300">
              <span>Son signal SELL</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={playSellSound}
                  className="px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 text-[11px]"
                >
                  Tester
                </button>
                <input
                  type="checkbox"
                  checked={settings.soundSellEnabled}
                  onChange={(e) => onSettingsPatch({ soundSellEnabled: e.target.checked })}
                  className="accent-rose-500"
                />
              </div>
            </label>
            <label className="flex items-center justify-between text-slate-300">
              <span>Alerte perte de connexion</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={playDisconnectSound}
                  className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[11px]"
                >
                  Tester
                </button>
                <input
                  type="checkbox"
                  checked={settings.soundDisconnectEnabled}
                  onChange={(e) => onSettingsPatch({ soundDisconnectEnabled: e.target.checked })}
                  className="accent-amber-500"
                />
              </div>
            </label>
          </div>

          <div className="pt-3 border-t border-blue-500/15 space-y-2 text-xs">
            <div className="font-semibold text-slate-200">Protection anti-doublon (minutes)</div>
            <input
              type="number"
              min={1}
              max={120}
              value={settings.duplicateCooldownMinutes}
              onChange={(e) =>
                onSettingsPatch({ duplicateCooldownMinutes: Math.max(1, Number(e.target.value) || 15) })
              }
              className="w-full bg-[#071024] border border-blue-500/25 rounded-lg px-3 py-1.5 font-mono-num text-slate-100"
            />
          </div>

          <div className="pt-3 border-t border-blue-500/15 space-y-2 text-xs">
            <div className="font-semibold text-slate-200">Instruments surveillés</div>
            <div className="flex flex-wrap gap-1.5">
              {(['NQ', 'ES', 'GC', 'YM'] as InstrumentSymbol[]).map((sym) => {
                const active = settings.alertInstruments.includes(sym);
                return (
                  <button
                    key={sym}
                    type="button"
                    onClick={() => toggleInstrumentAlert(sym)}
                    className={`px-3 py-1 rounded-md font-mono-num font-semibold border transition-colors ${
                      active
                        ? 'bg-blue-600/30 border-blue-400/60 text-cyan-200'
                        : 'bg-[#071024] border-blue-500/15 text-slate-500'
                    }`}
                  >
                    {sym}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="pt-3 border-t border-blue-500/15 space-y-2 text-xs">
            <div className="font-semibold text-slate-200">Stratégies notifiées</div>
            <div className="space-y-1.5">
              {strategies.map((s) => (
                <label key={s.id} className="flex items-center justify-between text-slate-300 cursor-pointer">
                  <span>{s.name}</span>
                  <input
                    type="checkbox"
                    checked={settings.alertStrategies.includes(s.id)}
                    onChange={() => toggleStrategyAlert(s.id)}
                    className="accent-blue-500"
                  />
                </label>
              ))}
            </div>
          </div>
        </div>

        {/* History Feed */}
        <div className="lg:col-span-2 panel-surface rounded-xl p-4 flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-blue-500/20">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
              <Bell className="w-4 h-4 text-cyan-400" />
              Historique des alertes ({filtered.length})
            </div>
            <div className="flex items-center gap-2 text-xs">
              <select
                value={filterType}
                onChange={(e) => setFilterType(e.target.value)}
                className="bg-[#071024] border border-blue-500/25 rounded-md px-2 py-1 text-slate-200"
              >
                <option value="ALL">Tous types</option>
                <option value="BUY">BUY</option>
                <option value="SELL">SELL</option>
                <option value="INFO">Info</option>
                <option value="DISCONNECT">Déconnexion</option>
              </select>
              <select
                value={filterInstrument}
                onChange={(e) => setFilterInstrument(e.target.value)}
                className="bg-[#071024] border border-blue-500/25 rounded-md px-2 py-1 text-slate-200"
              >
                <option value="ALL">Tous instruments</option>
                <option value="NQ">NQ</option>
                <option value="ES">ES</option>
                <option value="GC">GC</option>
                <option value="YM">YM</option>
              </select>
            </div>
          </div>

          {filtered.length === 0 ? (
            <div className="flex-1 flex items-center justify-center py-12 text-xs text-slate-500">
              Aucune notification enregistrée pour ces filtres.
            </div>
          ) : (
            <div className="space-y-2 max-h-[520px] overflow-y-auto pr-1">
              {filtered.map((n) => (
                <div
                  key={n.id}
                  className={`flex items-start gap-3 p-3 rounded-lg border text-xs ${
                    n.read ? 'bg-[#071024]/50 border-blue-500/10' : 'bg-[#0d1d3d]/90 border-blue-400/30'
                  }`}
                >
                  <div
                    className={`w-8 h-8 rounded-full shrink-0 flex items-center justify-center ${
                      n.type === 'BUY'
                        ? 'bg-emerald-500/20 text-emerald-400'
                        : n.type === 'SELL'
                        ? 'bg-rose-500/20 text-rose-400'
                        : n.type === 'DISCONNECT'
                        ? 'bg-amber-500/20 text-amber-400'
                        : 'bg-blue-500/20 text-cyan-400'
                    }`}
                  >
                    {n.type === 'BUY' ? (
                      <ArrowUpRight className="w-4 h-4" />
                    ) : n.type === 'SELL' ? (
                      <ArrowDownRight className="w-4 h-4" />
                    ) : n.type === 'DISCONNECT' ? (
                      <WifiOff className="w-4 h-4" />
                    ) : (
                      <Info className="w-4 h-4" />
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-100">{n.title}</span>
                      <span className="font-mono-num text-[11px] text-slate-400 shrink-0">
                        {formatDateTime(n.timestamp)}
                      </span>
                    </div>
                    <p className="text-slate-300 mt-0.5 leading-snug">{n.message}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
