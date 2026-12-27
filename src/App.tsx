import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  Bell,
  Bot,
  CheckCircle2,
  Download,
  History,
  Home,
  Info,
  Lightbulb,
  Menu,
  MessageSquareText,
  Pause,
  Play,
  Send,
  Settings,
  Target,
  Trophy,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { AIStrategyLabView } from './components/AIStrategyLabView';
import { FuturesChart } from './components/FuturesChart';
import { HistoryStatsView } from './components/HistoryStatsView';
import { NotificationsView } from './components/NotificationsView';
import { AboutView, SettingsView } from './components/SettingsAboutViews';
import { SignalDetailModal } from './components/SignalDetailModal';
import { StrategiesView } from './components/StrategiesView';
import type {
  AIProvidersStatus,
  AppSettings,
  Candle,
  ChatMessage,
  CustomStrategySpec,
  InstrumentConfig,
  InstrumentSymbol,
  MarketMeta,
  NotificationItem,
  RealTradeEntry,
  SignalRecord,
  StatsSummary,
  StrategyAnalysisResult,
  StrategyDefinition,
  Timeframe,
  WsServerMessage,
} from './shared/types';
import {
  formatDateTime,
  formatFeedMode,
  formatMarketTimeNY,
  formatOutcomeLabel,
  formatPrice,
  formatShortDateTime,
  formatSignedPoints,
  formatTimeOnly,
  formatTimeWithSeconds,
  getMoroccoOffsetLabel,
} from './utils/format';
import { playBuySound, playDisconnectSound, playSellSound } from './utils/sound';

type NavTab = 'home' | 'strategies' | 'chat' | 'notifications' | 'history' | 'settings' | 'about';

const DEFAULT_STATS: StatsSummary = {
  totalSignals: 0,
  openSignals: 0,
  closedSignals: 0,
  wins: 0,
  losses: 0,
  expired: 0,
  invalidated: 0,
  winRate: 0,
  avgWinPoints: 0,
  avgLossPoints: 0,
  profitFactor: 0,
  maxDrawdownPoints: 0,
  netPoints: 0,
  theoreticalUsd: 0,
  byInstrument: [],
  byStrategy: [],
  byTimeframe: [],
  realTradesCount: 0,
  realTradesNetPoints: 0,
  realTradesNetUsd: 0,
  realTradesWinRate: 0,
};

const DEFAULT_SETTINGS: AppSettings = {
  defaultInstrument: 'NQ',
  defaultTimeframe: '5m',
  defaultStrategyId: 'ict',
  liveAnalysisEnabled: true,
  pollIntervalSeconds: 20,
  autoReconnect: true,
  soundEnabled: true,
  soundBuyEnabled: true,
  soundSellEnabled: true,
  soundDisconnectEnabled: true,
  alertInstruments: ['NQ', 'ES', 'GC', 'YM'],
  alertStrategies: ['ict', 'smc', 'second_entry'],
  duplicateCooldownMinutes: 15,
  showZones: true,
  showOrderBlocks: true,
  showFvg: false,
  showStructure: false,
  showLiquidity: false,
  showSignalLevels: true,
  showKillZones: false,
  showPdhPdl: false,
  maxBarsVisible: 120,
};

const DEFAULT_TIMEFRAMES: Timeframe[] = ['1m', '2m', '5m', '15m', '30m', '1h', '4h'];

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [instruments, setInstruments] = useState<InstrumentConfig[]>([]);
  const [timeframes, setTimeframes] = useState<Timeframe[]>(DEFAULT_TIMEFRAMES);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [strategies, setStrategies] = useState<StrategyDefinition[]>([]);
  const [signals, setSignals] = useState<SignalRecord[]>([]);
  const [realTrades, setRealTrades] = useState<RealTradeEntry[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [stats, setStats] = useState<StatsSummary>(DEFAULT_STATS);
  const [quotes, setQuotes] = useState<Record<string, MarketMeta | null>>({});
  const [aiProviders, setAiProviders] = useState<AIProvidersStatus>({
    gemini: { configured: false, model: 'gemini-helium', label: 'Gemini' },
    openai: { configured: false, model: 'gpt-4o-mini', label: 'GPT (OpenAI)' },
  });
  const [storageInfo, setStorageInfo] = useState({
    backend: 'data/store.json',
    path: 'data/store.json',
    sizeBytes: 0,
  });
  const [connection, setConnection] = useState({
    connected: false,
    provider: 'Yahoo Finance · CME/COMEX/CBOT',
    lastSuccessfulFetch: null as string | null,
    lastError: null as string | null,
    latencyMs: null as number | null,
  });

  // Active selection
  const [symbol, setSymbol] = useState<InstrumentSymbol>('NQ');
  const [timeframe, setTimeframe] = useState<Timeframe>('5m');
  const [strategyId, setStrategyId] = useState<string>('ict');

  // Market & Analysis data
  const [candles, setCandles] = useState<Candle[]>([]);
  const [marketMeta, setMarketMeta] = useState<MarketMeta | null>(null);
  const [analysis, setAnalysis] = useState<StrategyAnalysisResult | null>(null);
  const [marketLoading, setMarketLoading] = useState(true);
  const [marketError, setMarketError] = useState<string | null>(null);

  // Selected signal modal
  const [selectedSignal, setSelectedSignal] = useState<SignalRecord | null>(null);

  // Live ticking local clock (Africa/Casablanca, auto DST)
  const [now, setNow] = useState<Date>(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Quick chat widget state
  const [quickProvider, setQuickProvider] = useState<'gemini' | 'openai'>('gemini');
  const [quickInput, setQuickInput] = useState('');
  const [aiSending, setAiSending] = useState(false);

  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const wsRef = useRef<WebSocket | null>(null);

  const activeStrategy = useMemo(
    () => strategies.find((s) => s.id === strategyId) || strategies[0] || null,
    [strategies, strategyId]
  );

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  // ======================== DATA LOADING ========================
  const loadMarketAndAnalysis = useCallback(
    async (sym: InstrumentSymbol, tf: Timeframe, stratId: string) => {
      setMarketLoading(true);
      setMarketError(null);
      try {
        const [mRes, aRes] = await Promise.all([
          fetch(`/api/market/${sym}/${tf}`),
          fetch(`/api/analysis/${sym}/${tf}/${encodeURIComponent(stratId)}`),
        ]);
        if (!mRes.ok) {
          const e = await mRes.json().catch(() => ({}));
          throw new Error(e.error || `Erreur HTTP ${mRes.status}`);
        }
        const marketData = await mRes.json();
        setCandles(marketData.candles || []);
        setMarketMeta(marketData.meta || null);
        setQuotes((prev) => ({ ...prev, [sym]: marketData.meta }));

        if (aRes.ok) {
          const analysisData = await aRes.json();
          setAnalysis(analysisData.analysis || null);
          if (analysisData.stats) setStats(analysisData.stats);
          if (Array.isArray(analysisData.recentSignals)) setSignals(analysisData.recentSignals);
          if (Array.isArray(analysisData.notifications)) setNotifications(analysisData.notifications);
        }
      } catch (err) {
        setMarketError(err instanceof Error ? err.message : 'Erreur de chargement du marché');
      } finally {
        setMarketLoading(false);
      }
    },
    []
  );

  // Bootstrap on mount
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/bootstrap');
        if (!res.ok) return;
        const data = await res.json();
        if (cancelled) return;
        setInstruments(data.instruments || []);
        setTimeframes(data.timeframes || DEFAULT_TIMEFRAMES);
        setSettings(data.settings || DEFAULT_SETTINGS);
        setStrategies(data.strategies || []);
        setSignals(data.signals || []);
        setRealTrades(data.realTrades || []);
        setNotifications(data.notifications || []);
        setChatMessages(data.chatMessages || []);
        setStats(data.stats || DEFAULT_STATS);
        setQuotes(data.quotes || {});
        if (data.connection) setConnection(data.connection);
        if (data.aiProviders) setAiProviders(data.aiProviders);
        if (data.storage) setStorageInfo(data.storage);

        const initSym = (data.settings?.defaultInstrument || 'NQ') as InstrumentSymbol;
        const initTf = (data.settings?.defaultTimeframe || '5m') as Timeframe;
        const initStrat = data.settings?.defaultStrategyId || 'ict';
        setSymbol(initSym);
        setTimeframe(initTf);
        setStrategyId(initStrat);
        await loadMarketAndAnalysis(initSym, initTf, initStrat);
      } catch (err) {
        console.error('Bootstrap error:', err);
      }
    })();

    // Fetch summary quotes for all 4 futures in background
    fetch('/api/quotes')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.quotes) setQuotes(d.quotes);
        if (d?.connection) setConnection(d.connection);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [loadMarketAndAnalysis]);

  // Reload when user changes symbol / timeframe / strategy
  const initialMountRef = useRef(true);
  useEffect(() => {
    if (initialMountRef.current) {
      initialMountRef.current = false;
      return;
    }
    void loadMarketAndAnalysis(symbol, timeframe, strategyId);
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({ type: 'subscribe', symbol, timeframe, strategyId })
      );
    }
  }, [symbol, timeframe, strategyId, loadMarketAndAnalysis]);

  // ======================== WEBSOCKET LIVE UPDATES ========================
  useEffect(() => {
    let closedByUser = false;
    let reconnectTimeout: number | undefined;

    const connectWs = () => {
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${proto}//${window.location.host}/ws`);
      wsRef.current = ws;

      ws.onopen = () => {
        ws.send(JSON.stringify({ type: 'subscribe', symbol, timeframe, strategyId }));
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data) as WsServerMessage;
          if (msg.type === 'market_update') {
            const p = msg.payload as { symbol: InstrumentSymbol; timeframe: Timeframe; candles: Candle[]; meta: MarketMeta };
            setQuotes((prev) => ({ ...prev, [p.symbol]: p.meta }));
            if (p.symbol === symbol && p.timeframe === timeframe) {
              setCandles(p.candles);
              setMarketMeta(p.meta);
            }
          } else if (msg.type === 'analysis_update') {
            const a = msg.payload as StrategyAnalysisResult;
            if (a.symbol === symbol && a.timeframe === timeframe && a.strategyId === strategyId) {
              setAnalysis(a);
            }
          } else if (msg.type === 'connection_status') {
            setConnection(msg.payload as typeof connection);
          } else if (msg.type === 'notification') {
            const n = msg.payload as NotificationItem;
            setNotifications((prev) => [n, ...prev.slice(0, 149)]);
            const s = settingsRef.current;
            if (s.soundEnabled) {
              if (n.type === 'BUY' && s.soundBuyEnabled) playBuySound();
              else if (n.type === 'SELL' && s.soundSellEnabled) playSellSound();
              else if (n.type === 'DISCONNECT' && s.soundDisconnectEnabled) playDisconnectSound();
            }
          } else if (msg.type === 'signals_updated') {
            fetch('/api/signals')
              .then((r) => (r.ok ? r.json() : null))
              .then((d) => {
                if (d?.signals) setSignals(d.signals);
                if (d?.stats) setStats(d.stats);
              })
              .catch(() => {});
          }
        } catch {
          // Ignore malformed WS message
        }
      };

      ws.onclose = () => {
        if (!closedByUser) {
          reconnectTimeout = window.setTimeout(connectWs, 4000);
        }
      };
    };

    connectWs();
    return () => {
      closedByUser = true;
      if (reconnectTimeout) window.clearTimeout(reconnectTimeout);
      wsRef.current?.close();
    };
  }, [symbol, timeframe, strategyId]);

  // ======================== HANDLERS ========================
  const handleSettingsPatch = useCallback(async (patch: Partial<AppSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
    try {
      const res = await fetch('/api/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      if (res.ok) {
        const updated = await res.json();
        setSettings(updated);
      }
    } catch (err) {
      console.error('Failed to save settings:', err);
    }
  }, []);

  const handleManualReconnect = useCallback(async () => {
    const res = await fetch('/api/reconnect', { method: 'POST' });
    const data = await res.json();
    if (data.connection) setConnection(data.connection);
    if (data.market) {
      setCandles(data.market.candles || []);
      setMarketMeta(data.market.meta || null);
      setMarketError(null);
    }
    if (data.analysis) setAnalysis(data.analysis);
  }, []);

  const handleSendChat = useCallback(
    async (provider: 'gemini' | 'openai', message: string) => {
      setAiSending(true);
      const optimisticId = `tmp_${Date.now()}`;
      setChatMessages((prev) => [
        ...prev,
        {
          id: optimisticId,
          role: 'user',
          provider,
          model: provider === 'gemini' ? 'gemini-helium' : 'gpt-4o-mini',
          content: message,
          createdAt: new Date().toISOString(),
        },
      ]);
      try {
        const res = await fetch('/api/ai/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ provider, message, symbol, timeframe, strategyId }),
        });
        const data = await res.json();
        setChatMessages((prev) => {
          const cleaned = prev.filter((m) => m.id !== optimisticId);
          if (data.userMsg && data.assistantMsg) return [...cleaned, data.userMsg, data.assistantMsg];
          return cleaned;
        });
      } catch (err) {
        setChatMessages((prev) => [
          ...prev,
          {
            id: `err_${Date.now()}`,
            role: 'assistant',
            provider,
            model: provider === 'gemini' ? 'gemini-helium' : 'gpt-4o-mini',
            content: err instanceof Error ? err.message : 'Erreur réseau IA.',
            createdAt: new Date().toISOString(),
            error: true,
          },
        ]);
      } finally {
        setAiSending(false);
      }
    },
    [symbol, timeframe, strategyId]
  );

  const handleClearChat = useCallback(async () => {
    const res = await fetch('/api/ai/clear', { method: 'POST' });
    if (res.ok) {
      const d = await res.json();
      setChatMessages(d.chatMessages || []);
    }
  }, []);

  const handleExtractSpec = useCallback(async (): Promise<{
    name: string;
    description: string;
    spec: CustomStrategySpec;
  }> => {
    const res = await fetch('/api/ai/extract-spec', { method: 'POST', headers: { 'Content-Type': 'application/json' } });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Échec extraction');
    return data;
  }, []);

  const handleSaveCustomStrategy = useCallback(async (payload: Partial<StrategyDefinition>) => {
    const res = await fetch('/api/strategies', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Erreur de création');
    setStrategies((prev) => [...prev, data]);
  }, []);

  const handleUpdateStrategy = useCallback(
    async (id: string, patch: Partial<StrategyDefinition> & { versionNote?: string }) => {
      const res = await fetch(`/api/strategies/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erreur de mise à jour');
      setStrategies((prev) => prev.map((s) => (s.id === id ? data : s)));
      if (id === strategyId) {
        void loadMarketAndAnalysis(symbol, timeframe, strategyId);
      }
    },
    [strategyId, symbol, timeframe, loadMarketAndAnalysis]
  );

  const handleDeleteStrategy = useCallback(
    async (id: string) => {
      const res = await fetch(`/api/strategies/${encodeURIComponent(id)}`, { method: 'DELETE' });
      if (res.ok) {
        setStrategies((prev) => prev.filter((s) => s.id !== id));
        if (strategyId === id) setStrategyId('ict');
      }
    },
    [strategyId]
  );

  const handleAddRealTrade = useCallback(
    async (trade: Omit<RealTradeEntry, 'id' | 'points' | 'pnlUsd'>) => {
      const res = await fetch('/api/real-trades', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(trade),
      });
      if (res.ok) {
        const d = await res.json();
        setRealTrades((prev) => [d.trade, ...prev]);
        if (d.stats) setStats(d.stats);
      }
    },
    []
  );

  const handleDeleteRealTrade = useCallback(async (id: string) => {
    const res = await fetch(`/api/real-trades/${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (res.ok) {
      const d = await res.json();
      setRealTrades((prev) => prev.filter((t) => t.id !== id));
      if (d.stats) setStats(d.stats);
    }
  }, []);

  const handleMarkAllRead = useCallback(async () => {
    await fetch('/api/notifications/read-all', { method: 'POST' });
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
  }, []);

  const handleClearNotifications = useCallback(async () => {
    await fetch('/api/notifications/clear', { method: 'POST' });
    setNotifications([]);
  }, []);

  const feedStatus = marketMeta
    ? formatFeedMode(marketMeta.feedMode, marketMeta.delayMinutes)
    : formatFeedMode(connection.connected ? 'historical' : 'disconnected', null);

  const navItems: Array<{ id: NavTab; label: string; icon: React.ComponentType<{ className?: string }>; badge?: number }> = [
    { id: 'home', label: 'Accueil', icon: Home },
    { id: 'strategies', label: 'Stratégies', icon: Target },
    { id: 'chat', label: 'Chat GPT / Gemini', icon: MessageSquareText },
    { id: 'notifications', label: 'Notifications', icon: Bell, badge: unreadCount },
    { id: 'history', label: 'Historique des Signaux', icon: History },
    { id: 'settings', label: 'Paramètres', icon: Settings },
    { id: 'about', label: 'À propos', icon: Info },
  ];

  const handleQuickChatSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const txt = quickInput.trim();
    if (!txt || aiSending) return;
    setQuickInput('');
    await handleSendChat(quickProvider, txt);
  };

  return (
    <div className="min-h-screen flex bg-[#050b18] text-slate-100 bg-[radial-gradient(ellipse_at_top_left,_rgba(29,78,216,0.16),_transparent_45%),radial-gradient(ellipse_at_bottom_right,_rgba(6,182,212,0.10),_transparent_45%)]">
      {/* Desktop Left Sidebar */}
      <aside className="hidden lg:flex w-[228px] shrink-0 flex-col border-r border-blue-500/20 bg-[#071024]/95 px-3 py-4 gap-4 sticky top-0 h-screen">
        {/* Brand lockup matching reference */}
        <div className="flex items-center gap-2.5 px-1.5">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-blue-600 via-cyan-500 to-emerald-400 flex items-center justify-center shadow-lg shadow-blue-600/30 shrink-0">
            <BarChart3 className="w-6 h-6 text-white" />
          </div>
          <div className="min-w-0">
            <div className="font-bold text-sm text-white leading-tight truncate">AI-01 Trading</div>
            <div className="text-[10px] text-cyan-300/80 leading-tight truncate">Futures Analyst</div>
          </div>
        </div>

        {/* Navigation Links */}
        <nav className="flex-1 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-xs font-medium transition-all ${
                  active
                    ? 'nav-active-btn text-white font-semibold'
                    : 'text-slate-300 hover:bg-blue-500/10 hover:text-white'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.badge && item.badge > 0 ? (
                  <span className="bg-rose-500 text-white text-[10px] font-bold px-1.5 py-0.5 rounded-full min-w-[18px] text-center font-mono-num">
                    {item.badge > 99 ? '99+' : item.badge}
                  </span>
                ) : null}
              </button>
            );
          })}
        </nav>

        {/* Bottom Real Connection Card */}
        <div className="rounded-xl p-3 bg-[#091630] border border-blue-500/20 space-y-1">
          <div className="flex items-center gap-2 text-xs font-semibold">
            {connection.connected ? (
              <Wifi className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            ) : (
              <WifiOff className="w-3.5 h-3.5 text-rose-400 shrink-0" />
            )}
            <span className={connection.connected ? 'text-emerald-400' : 'text-rose-400'}>
              {connection.connected ? feedStatus.shortLabel : 'Déconnecté'}
            </span>
          </div>
          <div className="text-[10px] text-slate-400 truncate">Yahoo Finance · CME</div>
          <div className="text-[10px] text-slate-500 font-mono-num truncate">
            {marketMeta ? `${symbol}: ${formatPrice(marketMeta.lastPrice, symbol)}` : 'Connexion...'}
          </div>
        </div>
      </aside>

      {/* Mobile Sidebar Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-black/65" onClick={() => setMobileMenuOpen(false)} />
          <aside className="relative w-64 bg-[#071024] border-r border-blue-500/25 p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <span className="font-bold text-white">AI-01 Trading Assistant</span>
              <button type="button" onClick={() => setMobileMenuOpen(false)} className="text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-medium ${
                      activeTab === item.id ? 'nav-active-btn text-white' : 'text-slate-300'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon className="w-4 h-4" />
                      {item.label}
                    </span>
                    {item.badge ? <span className="bg-rose-500 text-white text-[10px] px-1.5 rounded-full">{item.badge}</span> : null}
                  </button>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Header */}
        <header className="px-4 lg:px-5 py-3 border-b border-blue-500/20 bg-[#071126]/85 backdrop-blur-md flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 rounded-lg border border-blue-500/25 text-slate-300"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="text-base lg:text-lg font-bold tracking-tight text-white truncate">
                AI-01 Trading Assistant
              </h1>
              <p className="hidden sm:block text-[11px] italic text-slate-300/80 truncate">
                Analyser • Détecter • Apprendre • Trader Mieux
              </p>
            </div>
          </div>

          <div className="flex items-center gap-4 text-right shrink-0">
            <div className="hidden md:block pr-3 border-r border-blue-500/20">
              <div className="text-[11px] font-mono-num font-semibold text-slate-100 whitespace-nowrap">
                {formatTimeWithSeconds(now)}{' '}
                <span className="text-[10px] font-normal text-cyan-300">
                  Maroc ({getMoroccoOffsetLabel(now)})
                </span>
              </div>
              <div className="text-[10px] text-slate-400 font-mono-num whitespace-nowrap">
                {formatDateTime(now).split(' ')[0]} · Heure locale
              </div>
            </div>
            <div>
              <div className={`flex items-center justify-end gap-1.5 text-xs font-semibold ${feedStatus.colorClass}`}>
                <span className={`w-2 h-2 rounded-full ${feedStatus.dotClass}`} />
                <span className="whitespace-nowrap">{feedStatus.label}</span>
              </div>
              <div className="text-[10px] text-slate-400 font-mono-num whitespace-nowrap">
                {marketMeta ? (
                  <>
                    Bougie : {formatShortDateTime(marketMeta.lastMarketTime)}
                    <span className="hidden xl:inline text-slate-500">
                      {' '}· NY {formatMarketTimeNY(marketMeta.lastMarketTime)}
                      {' '}· Reçu {formatTimeOnly(marketMeta.lastFetchedAt)}
                    </span>
                  </>
                ) : (
                  'Synchronisation...'
                )}
              </div>
            </div>
          </div>
        </header>

        {/* Scrollable Workspace */}
        <main className="flex-1 p-3 lg:p-4 space-y-3.5 max-w-[1680px] w-full mx-auto">
          {marketError && (
            <div className="bg-rose-500/15 border border-rose-500/35 rounded-xl px-4 py-2.5 text-xs text-rose-200 flex items-center justify-between gap-2">
              <span>{marketError}</span>
              <button
                type="button"
                onClick={() => void handleManualReconnect()}
                className="px-2.5 py-1 rounded bg-rose-500/25 hover:bg-rose-500/40 text-white font-semibold"
              >
                Réessayer
              </button>
            </div>
          )}

          {activeTab === 'home' && (
            <>
              {/* Control Bar matching reference image */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-3">
                  {/* Instrument selector */}
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-slate-300 whitespace-nowrap">Instrument :</span>
                    <select
                      value={symbol}
                      onChange={(e) => setSymbol(e.target.value as InstrumentSymbol)}
                      className="bg-[#0b1836] border border-blue-500/35 rounded-lg px-3 py-1.5 text-xs font-semibold text-white focus:outline-none focus:border-cyan-400"
                    >
                      {(instruments.length
                        ? instruments
                        : [
                            { symbol: 'NQ', name: 'Nasdaq 100 Futures' },
                            { symbol: 'ES', name: 'E-mini S&P 500 Futures' },
                            { symbol: 'GC', name: 'Gold Futures' },
                            { symbol: 'YM', name: 'Dow Jones Futures' },
                          ]
                      ).map((inst) => (
                        <option key={inst.symbol} value={inst.symbol}>
                          {inst.symbol} ({inst.name})
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Strategy selector */}
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-slate-300 whitespace-nowrap">Stratégie :</span>
                    <select
                      value={strategyId}
                      onChange={(e) => setStrategyId(e.target.value)}
                      className="bg-[#0b1836] border border-blue-500/35 rounded-lg px-3 py-1.5 text-xs font-semibold text-white focus:outline-none focus:border-cyan-400"
                    >
                      {strategies.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                          {s.isDefault ? ' (Défaut)' : s.isCustom ? ' (IA)' : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Live Analysis Toggle Button */}
                <button
                  type="button"
                  onClick={() => handleSettingsPatch({ liveAnalysisEnabled: !settings.liveAnalysisEnabled })}
                  className={`flex items-center gap-2 px-4 py-1.5 rounded-lg text-xs font-semibold transition-all whitespace-nowrap shrink-0 ${
                    settings.liveAnalysisEnabled
                      ? 'cta-live-btn text-white'
                      : 'panel-surface text-slate-300 hover:text-white'
                  }`}
                >
                  {settings.liveAnalysisEnabled ? (
                    <Play className="w-3.5 h-3.5 fill-current" />
                  ) : (
                    <Pause className="w-3.5 h-3.5" />
                  )}
                  {settings.liveAnalysisEnabled ? 'Analyse en Direct' : 'Analyse en pause'}
                  <span
                    className={`w-2 h-2 rounded-full ${
                      settings.liveAnalysisEnabled && connection.connected
                        ? marketMeta?.feedMode === 'delayed'
                          ? 'bg-amber-300'
                          : 'bg-cyan-300'
                        : 'bg-slate-500'
                    }`}
                  />
                </button>
              </div>

              {/* Upper Main Grid: Chart (left) + Notifications & Active Strategy (right) */}
              <div className="grid grid-cols-1 xl:grid-cols-12 gap-3.5 items-stretch">
                <div className="xl:col-span-9 min-h-[450px]">
                  <FuturesChart
                    symbol={symbol}
                    timeframe={timeframe}
                    timeframes={timeframes}
                    onTimeframeChange={setTimeframe}
                    candles={candles}
                    meta={marketMeta}
                    analysis={analysis}
                    activeStrategy={activeStrategy}
                    settings={settings}
                    onSettingsPatch={handleSettingsPatch}
                    selectedSignal={selectedSignal}
                    onSelectSignal={setSelectedSignal}
                    loading={marketLoading}
                  />
                </div>

                {/* Right Stacked Column */}
                <div className="xl:col-span-3 flex flex-col gap-3.5">
                  {/* Notifications Panel */}
                  <div className="panel-surface rounded-xl p-3.5 flex flex-col gap-3 flex-1">
                    <div className="flex items-center justify-between pb-2 border-b border-blue-500/20">
                      <span className="flex items-center gap-2 text-xs font-bold text-slate-100">
                        <Bell className="w-4 h-4 text-cyan-400" />
                        Notifications
                      </span>
                      <button
                        type="button"
                        onClick={() => setActiveTab('notifications')}
                        className="text-[11px] text-cyan-400 hover:text-cyan-300 font-medium"
                      >
                        Tout voir →
                      </button>
                    </div>

                    <div className="space-y-2.5 flex-1">
                      {notifications.length === 0 ? (
                        <div className="text-[11px] text-slate-500 py-6 text-center">
                          Aucune alerte pour le moment. Les signaux détectés apparaîtront ici.
                        </div>
                      ) : (
                        notifications.slice(0, 3).map((n) => (
                          <div key={n.id} className="flex items-start gap-2.5 text-xs">
                            <div
                              className={`w-7 h-7 rounded-full shrink-0 flex items-center justify-center mt-0.5 ${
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
                              ) : (
                                <Info className="w-3.5 h-3.5" />
                              )}
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-semibold text-slate-100 truncate text-[11px]">{n.title}</span>
                                <span className="text-[10px] font-mono-num text-slate-400 shrink-0">
                                  {formatTimeOnly(n.timestamp)}
                                </span>
                              </div>
                              <div className="text-[10px] text-slate-400 truncate">
                                {n.instrument ? `${n.instrument} @ ${formatPrice(n.price, n.instrument)}` : n.message}
                              </div>
                            </div>
                          </div>
                        ))
                      )}
                    </div>

                    <div className="flex items-center justify-between pt-2.5 border-t border-blue-500/20 text-xs">
                      <span className="flex items-center gap-2 text-slate-300">
                        {settings.soundEnabled ? (
                          <Volume2 className="w-3.5 h-3.5 text-cyan-400" />
                        ) : (
                          <VolumeX className="w-3.5 h-3.5 text-slate-500" />
                        )}
                        Alertes sonores
                      </span>
                      <button
                        type="button"
                        onClick={() => handleSettingsPatch({ soundEnabled: !settings.soundEnabled })}
                        className={`w-10 h-5 rounded-full transition-colors p-0.5 ${
                          settings.soundEnabled ? 'bg-blue-600' : 'bg-slate-700'
                        }`}
                      >
                        <span
                          className={`block w-4 h-4 rounded-full bg-white transition-transform ${
                            settings.soundEnabled ? 'translate-x-5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>
                  </div>

                  {/* Active Strategy Panel */}
                  <div className="panel-surface rounded-xl p-3.5 space-y-2.5">
                    <div className="flex items-center gap-2 pb-2 border-b border-blue-500/20 text-xs font-bold text-slate-100">
                      <Lightbulb className="w-4 h-4 text-amber-300" />
                      Stratégie Active
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-bold text-white truncate">
                        {activeStrategy?.name || 'ICT'}
                      </span>
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 whitespace-nowrap">
                        {activeStrategy?.isDefault ? 'Par défaut' : 'Active'}
                      </span>
                    </div>

                    <div className="space-y-1.5 text-[11px]">
                      {(analysis?.ruleChecks || []).slice(0, 4).map((rc) => (
                        <div key={rc.key} className="flex items-start gap-2">
                          <CheckCircle2
                            className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${
                              rc.active ? 'text-emerald-400' : 'text-slate-600'
                            }`}
                          />
                          <div className="min-w-0">
                            <span className="text-slate-200 font-medium">{rc.label}</span>
                            <span className="text-slate-400"> · {rc.count}</span>
                          </div>
                        </div>
                      ))}
                    </div>

                    {analysis && (
                      <div className="pt-2 border-t border-blue-500/15 flex items-center justify-between text-[10px] text-slate-400">
                        <span>
                          Tendance :{' '}
                          <strong
                            className={
                              analysis.trend === 'bullish'
                                ? 'text-emerald-400'
                                : analysis.trend === 'bearish'
                                ? 'text-rose-400'
                                : 'text-slate-300'
                            }
                          >
                            {analysis.trend === 'bullish'
                              ? 'Haussière'
                              : analysis.trend === 'bearish'
                              ? 'Baissière'
                              : 'Neutre'}
                          </strong>
                        </span>
                        <span className="text-cyan-300 font-medium">
                          {analysis.zonePosition === 'premium'
                            ? 'Premium'
                            : analysis.zonePosition === 'discount'
                            ? 'Discount'
                            : 'Équilibre'}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Lower Grid matching reference image: Chat (left) | Signals Table (center) | Stats (right) */}
              <div className="grid grid-cols-1 xl:grid-cols-12 gap-3.5 items-stretch">
                {/* Compact Chat with GPT / Gemini */}
                <div className="xl:col-span-4 panel-surface rounded-xl p-3.5 flex flex-col gap-2.5 min-h-[220px]">
                  <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-blue-500/20">
                    <button
                      type="button"
                      onClick={() => setActiveTab('chat')}
                      className="flex items-center gap-2 text-xs font-bold text-slate-100 hover:text-cyan-300"
                    >
                      <MessageSquareText className="w-4 h-4 text-cyan-400" />
                      Chat avec GPT / Gemini
                    </button>
                    <div className="flex items-center gap-1 text-[10px]">
                      <button
                        type="button"
                        onClick={() => setQuickProvider('gemini')}
                        className={`px-2 py-0.5 rounded font-semibold ${
                          quickProvider === 'gemini'
                            ? 'bg-blue-600 text-white'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        Gemini
                      </button>
                      <button
                        type="button"
                        onClick={() => setQuickProvider('openai')}
                        className={`px-2 py-0.5 rounded font-semibold ${
                          quickProvider === 'openai'
                            ? 'bg-emerald-600 text-white'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        GPT
                      </button>
                    </div>
                  </div>

                  {quickProvider === 'openai' && !aiProviders.openai.configured && (
                    <div className="text-[10px] text-slate-200 bg-blue-500/10 border border-blue-400/25 rounded-md px-2.5 py-1.5 flex items-center justify-between gap-2">
                      <span>GPT est facultatif (non configuré). Ajoutez OPENAI_API_KEY dans Settings &gt; Secrets.</span>
                      <button
                        type="button"
                        onClick={() => setQuickProvider('gemini')}
                        className="text-cyan-300 font-semibold whitespace-nowrap hover:underline"
                      >
                        Gemini
                      </button>
                    </div>
                  )}

                  <div className="flex-1 overflow-y-auto max-h-[125px] space-y-2 pr-1">
                    {chatMessages.slice(-2).map((m) => (
                      <div key={m.id} className="flex items-start gap-2.5">
                        {m.role === 'assistant' && (
                          <div className="w-7 h-7 rounded-full shrink-0 bg-blue-500/20 text-cyan-300 flex items-center justify-center mt-0.5">
                            <Bot className="w-4 h-4" />
                          </div>
                        )}
                        <div
                          className={`text-[11px] leading-relaxed rounded-lg px-3 py-2 flex-1 ${
                            m.role === 'user'
                              ? 'bg-blue-600/35 text-slate-100 ml-8'
                              : m.error
                              ? 'bg-rose-500/15 border border-rose-500/30 text-rose-200'
                              : 'bg-[#102044] border border-blue-500/20 text-slate-200'
                          }`}
                        >
                          <div className="line-clamp-4">{m.content}</div>
                          <div className="text-[9px] text-slate-400 text-right mt-1 font-mono-num">
                            {formatTimeOnly(m.createdAt)}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>

                  <form onSubmit={handleQuickChatSubmit} className="flex items-center gap-2">
                    <input
                      type="text"
                      value={quickInput}
                      onChange={(e) => setQuickInput(e.target.value)}
                      placeholder="Posez votre question ou demandez une stratégie..."
                      className="flex-1 min-w-0 bg-[#060d1f] border border-blue-500/30 rounded-lg px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
                    />
                    <button
                      type="submit"
                      disabled={aiSending || !quickInput.trim()}
                      className="w-9 h-9 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white flex items-center justify-center shrink-0"
                    >
                      <Send className="w-4 h-4" />
                    </button>
                  </form>
                </div>

                {/* Compact Signals History Table */}
                <div className="xl:col-span-5 panel-surface rounded-xl p-3.5 flex flex-col gap-2.5 min-h-[220px]">
                  <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-blue-500/20">
                    <button
                      type="button"
                      onClick={() => setActiveTab('history')}
                      className="flex items-center gap-2 text-xs font-bold text-slate-100 hover:text-cyan-300"
                    >
                      <History className="w-4 h-4 text-cyan-400" />
                      Historique des Signaux
                    </button>
                    <a
                      href="/api/signals/export.csv"
                      className="flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-blue-500/30 text-[11px] font-medium text-cyan-300 hover:bg-blue-500/15"
                    >
                      <Download className="w-3 h-3" /> Exporter
                    </a>
                  </div>

                  <div className="overflow-x-auto flex-1">
                    <table className="w-full text-[11px] text-left">
                      <thead>
                        <tr className="text-slate-400 border-b border-blue-500/15">
                          <th className="py-1.5 pr-2 font-medium">Date / Heure</th>
                          <th className="py-1.5 pr-2 font-medium">Instrument</th>
                          <th className="py-1.5 pr-2 font-medium">Signal</th>
                          <th className="py-1.5 pr-2 font-medium text-right">Résultat</th>
                          <th className="py-1.5 font-medium text-right">Détails</th>
                        </tr>
                      </thead>
                      <tbody>
                        {signals.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="py-8 text-center text-slate-500">
                              Aucun signal enregistré pour le moment.
                            </td>
                          </tr>
                        ) : (
                          signals.slice(0, 5).map((s) => {
                            const out = formatOutcomeLabel(s.outcome);
                            return (
                              <tr
                                key={s.id}
                                onClick={() => setSelectedSignal(s)}
                                className="border-b border-blue-500/10 hover:bg-blue-500/10 cursor-pointer"
                              >
                                <td className="py-1.5 pr-2 font-mono-num text-slate-300 whitespace-nowrap">
                                  {formatShortDateTime(s.timestamp)}
                                </td>
                                <td className="py-1.5 pr-2 font-semibold text-slate-100">{s.instrument}</td>
                                <td className="py-1.5 pr-2">
                                  <span
                                    className={`font-bold text-[10px] px-1.5 py-0.5 rounded ${
                                      s.direction === 'BUY'
                                        ? 'bg-emerald-500/20 text-emerald-300'
                                        : 'bg-rose-500/20 text-rose-300'
                                    }`}
                                  >
                                    {s.direction}
                                  </span>
                                </td>
                                <td
                                  className={`py-1.5 pr-2 text-right font-mono-num font-semibold whitespace-nowrap ${
                                    s.resultPoints >= 0 ? 'text-emerald-400' : 'text-rose-400'
                                  }`}
                                >
                                  {formatSignedPoints(s.resultPoints)}
                                </td>
                                <td className={`py-1.5 text-right whitespace-nowrap ${out.colorClass}`}>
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

                {/* Compact Statistics Panel */}
                <div className="xl:col-span-3 panel-surface rounded-xl p-3.5 flex flex-col justify-between gap-2.5 min-h-[220px]">
                  <div className="space-y-2.5">
                    <div className="flex items-center gap-2 pb-1.5 border-b border-blue-500/20 text-xs font-bold text-slate-100">
                      <BarChart3 className="w-4 h-4 text-cyan-400" />
                      Statistiques
                    </div>

                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-slate-300">Taux de Réussite</span>
                        <span className="font-mono-num font-bold text-emerald-400">{stats.winRate}%</span>
                      </div>
                      <div className="h-2 rounded-full bg-[#071024] overflow-hidden border border-blue-500/15">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-cyan-400 transition-all"
                          style={{ width: `${Math.min(100, Math.max(0, stats.winRate))}%` }}
                        />
                      </div>
                    </div>

                    <div className="space-y-1 text-xs">
                      <div className="flex justify-between">
                        <span className="text-slate-400">Gain Moyen</span>
                        <span className="font-mono-num text-emerald-400 font-semibold">
                          {formatSignedPoints(stats.avgWinPoints)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-400">Perte Moyenne</span>
                        <span className="font-mono-num text-rose-400 font-semibold">
                          {formatSignedPoints(stats.avgLossPoints)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-400">Max Drawdown</span>
                        <span className="font-mono-num text-rose-400 font-semibold">
                          {formatSignedPoints(stats.maxDrawdownPoints)}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Global Performance highlight box matching reference */}
                  <div className="rounded-lg p-2.5 bg-[#0a1836] border border-cyan-500/35 text-center">
                    <div className="text-[11px] text-slate-300 flex items-center justify-center gap-1.5">
                      <Trophy className="w-3.5 h-3.5 text-amber-300" />
                      Performance Globale
                    </div>
                    <div
                      className={`font-mono-num text-base font-bold mt-0.5 ${
                        stats.netPoints >= 0 ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {formatSignedPoints(stats.netPoints)}
                    </div>
                  </div>
                </div>
              </div>
            </>
          )}

          {activeTab === 'strategies' && (
            <StrategiesView
              strategies={strategies}
              activeStrategyId={strategyId}
              analysis={analysis}
              onActivateStrategy={(id) => {
                setStrategyId(id);
                setActiveTab('home');
              }}
              onUpdateStrategy={handleUpdateStrategy}
              onDeleteStrategy={handleDeleteStrategy}
              onOpenLab={() => setActiveTab('chat')}
            />
          )}

          {activeTab === 'chat' && (
            <AIStrategyLabView
              messages={chatMessages}
              aiProviders={aiProviders}
              symbol={symbol}
              timeframe={timeframe}
              strategyId={strategyId}
              onSendMessage={handleSendChat}
              onClearChat={handleClearChat}
              onExtractSpec={handleExtractSpec}
              onSaveCustomStrategy={handleSaveCustomStrategy}
              sending={aiSending}
            />
          )}

          {activeTab === 'notifications' && (
            <NotificationsView
              notifications={notifications}
              settings={settings}
              strategies={strategies}
              onSettingsPatch={handleSettingsPatch}
              onMarkAllRead={handleMarkAllRead}
              onClearAll={handleClearNotifications}
            />
          )}

          {activeTab === 'history' && (
            <HistoryStatsView
              signals={signals}
              realTrades={realTrades}
              stats={stats}
              strategies={strategies}
              onSelectSignal={setSelectedSignal}
              onAddRealTrade={handleAddRealTrade}
              onDeleteRealTrade={handleDeleteRealTrade}
            />
          )}

          {activeTab === 'settings' && (
            <SettingsView
              settings={settings}
              aiProviders={aiProviders}
              connection={connection}
              storageInfo={storageInfo}
              onSettingsPatch={handleSettingsPatch}
              onManualReconnect={handleManualReconnect}
            />
          )}

          {activeTab === 'about' && <AboutView instruments={instruments} quotes={quotes} />}
        </main>
      </div>

      {/* Signal Details Inspector Modal */}
      <SignalDetailModal
        signal={selectedSignal}
        onClose={() => setSelectedSignal(null)}
        onAskAI={(prompt) => {
          setActiveTab('chat');
          void handleSendChat('gemini', prompt);
        }}
      />
    </div>
  );
}
