export type InstrumentSymbol = 'NQ' | 'ES' | 'GC' | 'YM';

export type Timeframe = '1m' | '2m' | '5m' | '15m' | '30m' | '1h' | '4h';

export type StrategyId = 'ict' | 'smc' | 'second_entry' | string;

export type SignalDirection = 'BUY' | 'SELL';

export type SignalStage = 'FORMING' | 'CONFIRMED' | 'INVALIDATED';

export type SignalOutcome = 'OPEN' | 'TP1_HIT' | 'TP2_HIT' | 'SL_HIT' | 'EXPIRED' | 'INVALIDATED';

export type FeedMode = 'realtime' | 'delayed' | 'historical' | 'disconnected';

export interface InstrumentConfig {
  symbol: InstrumentSymbol;
  yahooSymbol: string;
  name: string;
  shortName: string;
  exchange: string;
  currency: string;
  tickSize: number;
  pointValue: number;
  decimals: number;
  description: string;
}

export interface Candle {
  time: number; // Unix seconds
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface MarketMeta {
  symbol: InstrumentSymbol;
  yahooSymbol: string;
  exchange: string;
  provider: string;
  feedMode: FeedMode;
  delayMinutes: number | null;
  marketOpen: boolean;
  lastPrice: number;
  previousClose: number;
  change: number;
  changePercent: number;
  dayHigh: number;
  dayLow: number;
  lastMarketTime: string; // ISO string from exchange
  lastFetchedAt: string; // ISO string of server fetch
  regularMarketVolume: number;
  error?: string;
}

export interface MarketDataPayload {
  symbol: InstrumentSymbol;
  timeframe: Timeframe;
  candles: Candle[];
  meta: MarketMeta;
  sourceNote: string;
}

export type AnnotationKind =
  | 'order_block_bull'
  | 'order_block_bear'
  | 'breaker_bull'
  | 'breaker_bear'
  | 'fvg_bull'
  | 'fvg_bear'
  | 'supply_zone'
  | 'demand_zone'
  | 'liquidity_sweep_high'
  | 'liquidity_sweep_low'
  | 'bos_bull'
  | 'bos_bear'
  | 'choch_bull'
  | 'choch_bear'
  | 'mss_bull'
  | 'mss_bear'
  | 'inducement'
  | 'pdh'
  | 'pdl'
  | 'pwh'
  | 'pwl'
  | 'premium_discount'
  | 'kill_zone'
  | 'pullback_count'
  | 'trend_line'
  | 'sr_level';

export interface ChartZone {
  id: string;
  kind: AnnotationKind;
  label: string;
  startTime: number;
  endTime: number;
  topPrice: number;
  bottomPrice: number;
  color: string;
  borderColor: string;
  dashed?: boolean;
  strategy: StrategyId;
}

export interface ChartLine {
  id: string;
  kind: AnnotationKind;
  label: string;
  startTime: number;
  endTime: number;
  price: number;
  color: string;
  dashed?: boolean;
  strategy: StrategyId;
}

export interface ChartMarker {
  id: string;
  kind: AnnotationKind;
  time: number;
  price: number;
  label: string;
  direction: 'up' | 'down' | 'neutral';
  color: string;
  strategy: StrategyId;
}

export interface SignalRecord {
  id: string;
  fingerprint: string;
  instrument: InstrumentSymbol;
  timeframe: Timeframe;
  strategyId: StrategyId;
  strategyName: string;
  direction: SignalDirection;
  stage: SignalStage;
  outcome: SignalOutcome;
  entryPrice: number;
  stopLoss: number;
  tp1: number;
  tp2: number;
  riskReward1: number;
  riskReward2: number;
  confidence: number; // 0-100 deterministic rule score
  confidenceBreakdown: { label: string; points: number; maxPoints: number }[];
  timestamp: number; // candle unix seconds
  detectedAt: string; // ISO string
  resolvedAt?: string;
  resolvedPrice?: number;
  resultPoints: number;
  theoreticalUsd: number;
  explanation: string;
  confirmations: string[];
  invalidationConditions: string[];
  isRealTrade?: boolean;
  source: 'auto_live' | 'historical_scan';
  dataMode: FeedMode;
}

export interface RealTradeEntry {
  id: string;
  signalId?: string;
  instrument: InstrumentSymbol;
  strategyName: string;
  direction: SignalDirection;
  entryPrice: number;
  exitPrice: number;
  contracts: number;
  points: number;
  pnlUsd: number;
  feesUsd: number;
  executedAt: string;
  notes: string;
}

export interface StrategyAnalysisResult {
  strategyId: StrategyId;
  strategyName: string;
  symbol: InstrumentSymbol;
  timeframe: Timeframe;
  trend: 'bullish' | 'bearish' | 'neutral';
  zonePosition: 'premium' | 'discount' | 'equilibrium';
  activeKillZone: string | null;
  zones: ChartZone[];
  lines: ChartLine[];
  markers: ChartMarker[];
  signals: SignalRecord[];
  ruleChecks: {
    key: string;
    label: string;
    active: boolean;
    count: number;
    detail: string;
  }[];
  rejectedSetups: {
    time: number;
    direction: SignalDirection;
    reason: string;
    price: number;
  }[];
  analyzedAt: string;
}

export interface StrategyVersion {
  version: string;
  createdAt: string;
  summary: string;
  parameters: Record<string, number | boolean | string>;
}

export interface CustomStrategySpec {
  objective: string;
  instruments: InstrumentSymbol[];
  timeframes: Timeframe[];
  entryLongRules: string[];
  entryShortRules: string[];
  stopLossRule: string;
  takeProfitRule: string;
  invalidationRule: string;
  indicators: string[];
  riskRewardTarget: number;
  completenessScore: number;
  readyToImplement: boolean;
  missingDetails: string[];
  baseEngine: 'ict' | 'smc' | 'second_entry';
}

export interface StrategyDefinition {
  id: StrategyId;
  name: string;
  shortName: string;
  description: string;
  isDefault: boolean;
  isCustom: boolean;
  approved: boolean;
  status: 'active' | 'draft' | 'archived';
  version: string;
  versions: StrategyVersion[];
  rules: string[];
  timeframes: Timeframe[];
  parameters: Record<string, number | boolean | string>;
  spec?: CustomStrategySpec;
  createdAt: string;
  updatedAt: string;
}

export interface NotificationItem {
  id: string;
  type: 'BUY' | 'SELL' | 'INFO' | 'DISCONNECT' | 'RECONNECT';
  title: string;
  message: string;
  instrument?: InstrumentSymbol;
  strategyId?: StrategyId;
  strategyName?: string;
  timeframe?: Timeframe;
  price?: number;
  signalId?: string;
  timestamp: string;
  read: boolean;
}

export interface AppSettings {
  defaultInstrument: InstrumentSymbol;
  defaultTimeframe: Timeframe;
  defaultStrategyId: StrategyId;
  liveAnalysisEnabled: boolean;
  pollIntervalSeconds: number;
  autoReconnect: boolean;
  soundEnabled: boolean;
  soundBuyEnabled: boolean;
  soundSellEnabled: boolean;
  soundDisconnectEnabled: boolean;
  alertInstruments: InstrumentSymbol[];
  alertStrategies: StrategyId[];
  duplicateCooldownMinutes: number;
  showZones: boolean;
  showOrderBlocks: boolean;
  showFvg: boolean;
  showStructure: boolean;
  showLiquidity: boolean;
  showSignalLevels: boolean;
  showKillZones: boolean;
  showPdhPdl: boolean;
  maxBarsVisible: number;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  provider: 'gemini' | 'openai';
  model: string;
  content: string;
  createdAt: string;
  extractedSpec?: CustomStrategySpec | null;
  strategyDraftName?: string | null;
  error?: boolean;
}

export interface PerformanceBreakdown {
  key: string;
  label: string;
  total: number;
  closed: number;
  wins: number;
  losses: number;
  winRate: number;
  netPoints: number;
  theoreticalUsd: number;
  profitFactor: number;
}

export interface StatsSummary {
  totalSignals: number;
  openSignals: number;
  closedSignals: number;
  wins: number;
  losses: number;
  expired: number;
  invalidated: number;
  winRate: number;
  avgWinPoints: number;
  avgLossPoints: number;
  profitFactor: number;
  maxDrawdownPoints: number;
  netPoints: number;
  theoreticalUsd: number;
  byInstrument: PerformanceBreakdown[];
  byStrategy: PerformanceBreakdown[];
  byTimeframe: PerformanceBreakdown[];
  realTradesCount: number;
  realTradesNetPoints: number;
  realTradesNetUsd: number;
  realTradesWinRate: number;
}

export interface AIProvidersStatus {
  gemini: { configured: boolean; model: string; label: string };
  openai: { configured: boolean; model: string; label: string };
}

export interface WsServerMessage {
  type: 'market_update' | 'analysis_update' | 'notification' | 'connection_status' | 'signals_updated' | 'heartbeat';
  payload: unknown;
}
