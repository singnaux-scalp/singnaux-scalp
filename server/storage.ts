import fs from 'fs';
import path from 'path';
import type {
  AppSettings,
  ChatMessage,
  NotificationItem,
  RealTradeEntry,
  SignalRecord,
  StrategyDefinition,
} from '../src/shared/types.js';

export interface PersistedStore {
  settings: AppSettings;
  strategies: StrategyDefinition[];
  signals: SignalRecord[];
  realTrades: RealTradeEntry[];
  notifications: NotificationItem[];
  chatMessages: ChatMessage[];
  lastUpdated: string;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_PATH = path.join(DATA_DIR, 'store.json');

export const DEFAULT_SETTINGS: AppSettings = {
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

const NOW_ISO = new Date().toISOString();

export const DEFAULT_STRATEGIES: StrategyDefinition[] = [
  {
    id: 'ict',
    name: 'ICT',
    shortName: 'ICT',
    description:
      'Inner Circle Trader : Liquidity Sweeps, Fair Value Gaps (FVG), Order Blocks, Breaker Blocks, Market Structure Shift (MSS), BOS/CHoCH, Premium/Discount, Kill Zones, PDH/PDL et PWH/PWL.',
    isDefault: true,
    isCustom: false,
    approved: true,
    status: 'active',
    version: '1.0.0',
    versions: [
      {
        version: '1.0.0',
        createdAt: NOW_ISO,
        summary: 'Moteur ICT initial indépendant avec règles programmées vérifiables.',
        parameters: {
          swingLength: 4,
          fvgMinAtrRatio: 0.2,
          sweepLookback: 18,
          rr1: 1.5,
          rr2: 2.5,
          requireKillZoneBonus: true,
          usePremiumDiscount: true,
          minConfidence: 60,
        },
      },
    ],
    rules: [
      'Liquidity Sweep (balayage d’un plus haut/plus bas récent ou PDH/PDL/PWH/PWL)',
      'Market Structure Shift (MSS) / BOS / CHoCH confirmé par clôture',
      'Fair Value Gap (FVG) à 3 bougies avec déséquilibre minimum',
      'Order Block institutionnel & Breaker Block après cassure',
      'Positionnement Premium (> 50%) pour SELL et Discount (< 50%) pour BUY',
      'Pondération horaire Kill Zones (Londres, New York AM, New York PM)',
      'Niveaux de référence Previous Day High/Low & Previous Week High/Low',
    ],
    timeframes: ['1m', '2m', '5m', '15m', '30m', '1h', '4h'],
    parameters: {
      swingLength: 4,
      fvgMinAtrRatio: 0.2,
      sweepLookback: 18,
      rr1: 1.5,
      rr2: 2.5,
      requireKillZoneBonus: true,
      usePremiumDiscount: true,
      minConfidence: 60,
    },
    createdAt: NOW_ISO,
    updatedAt: NOW_ISO,
  },
  {
    id: 'smc',
    name: 'SMC',
    shortName: 'SMC',
    description:
      'Smart Money Concepts : Market Structure, Order Blocks, Fair Value Gaps, Liquidité interne & externe, BOS, CHoCH, Inducement (IDM), Zones Supply & Demand, retests et confirmations.',
    isDefault: false,
    isCustom: false,
    approved: true,
    status: 'active',
    version: '1.0.0',
    versions: [
      {
        version: '1.0.0',
        createdAt: NOW_ISO,
        summary: 'Moteur SMC indépendant axé sur la structure, Supply/Demand et Inducement.',
        parameters: {
          swingLength: 5,
          impulseAtrMultiplier: 1.3,
          fvgMinAtrRatio: 0.18,
          rr1: 1.8,
          rr2: 3.0,
          requireRetestConfirmation: true,
          detectInducement: true,
          minConfidence: 60,
        },
      },
    ],
    rules: [
      'Identification de la structure externe (BOS) et interne (CHoCH)',
      'Zones Supply & Demand créées par une impulsion > 1.3x ATR',
      'Order Blocks non mitigés et Fair Value Gaps associés',
      'Détection de l’Inducement (IDM) avant retour en zone',
      'Liquidité interne et externe (equal highs / equal lows)',
      'Validation par retest et bougie de confirmation dans la zone',
    ],
    timeframes: ['1m', '2m', '5m', '15m', '30m', '1h', '4h'],
    parameters: {
      swingLength: 5,
      impulseAtrMultiplier: 1.3,
      fvgMinAtrRatio: 0.18,
      rr1: 1.8,
      rr2: 3.0,
      requireRetestConfirmation: true,
      detectInducement: true,
      minConfidence: 60,
    },
    createdAt: NOW_ISO,
    updatedAt: NOW_ISO,
  },
  {
    id: 'second_entry',
    name: 'Second Entry',
    shortName: '2nd Entry',
    description:
      'Price Action Second Entry (2EL / 2ES) : identification de tendance via EMA21 et structure, comptage précis des pullbacks (1st Entry -> 2nd Entry), bougies de confirmation et invalidation stricte.',
    isDefault: false,
    isCustom: false,
    approved: true,
    status: 'active',
    version: '1.0.0',
    versions: [
      {
        version: '1.0.0',
        createdAt: NOW_ISO,
        summary: 'Moteur Second Entry Long/Short indépendant basé sur le price action.',
        parameters: {
          emaPeriod: 21,
          minTrendSlopeAtr: 0.08,
          maxPullbackBars: 12,
          rr1: 1.5,
          rr2: 2.2,
          requireSignalBarClose: true,
          minConfidence: 58,
        },
      },
    ],
    rules: [
      'Identification stricte de tendance (EMA21 pente + séquences HH/HL ou LH/LL)',
      'Détection du pullback à deux jambes (comptage 1st Entry puis 2nd Entry)',
      'Second Entry Long (2EL) en tendance haussière sur bougie de signal haussière',
      'Second Entry Short (2ES) en tendance baissière sur bougie de signal baissière',
      'Validation par corps/mèche de la bougie de confirmation',
      'Invalidation immédiate si cassure du swing de tendance opposé',
    ],
    timeframes: ['1m', '2m', '5m', '15m', '30m', '1h', '4h'],
    parameters: {
      emaPeriod: 21,
      minTrendSlopeAtr: 0.08,
      maxPullbackBars: 12,
      rr1: 1.5,
      rr2: 2.2,
      requireSignalBarClose: true,
      minConfidence: 58,
    },
    createdAt: NOW_ISO,
    updatedAt: NOW_ISO,
  },
];

function createEmptyStore(): PersistedStore {
  return {
    settings: { ...DEFAULT_SETTINGS },
    strategies: JSON.parse(JSON.stringify(DEFAULT_STRATEGIES)),
    signals: [],
    realTrades: [],
    notifications: [],
    chatMessages: [
      {
        id: 'welcome-msg',
        role: 'assistant',
        provider: 'gemini',
        model: 'gemini-helium',
        content:
          "Bonjour ! Je suis prêt à analyser les signaux réels détectés (ICT, SMC, Second Entry), expliquer pourquoi une configuration est validée ou rejetée, et concevoir de nouvelles stratégies structurées à partir de vos idées.",
        createdAt: new Date().toISOString(),
      },
    ],
    lastUpdated: new Date().toISOString(),
  };
}

let memoryStore: PersistedStore | null = null;

function ensureDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

export function loadStore(): PersistedStore {
  if (memoryStore) return memoryStore;
  ensureDir();
  try {
    if (fs.existsSync(STORE_PATH)) {
      const raw = fs.readFileSync(STORE_PATH, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<PersistedStore>;
      const defaults = createEmptyStore();
      // Merge built-in strategies ensuring defaults are always present while preserving user parameters & custom strategies
      const storedStrategies = Array.isArray(parsed.strategies) ? parsed.strategies : [];
      const mergedStrategies: StrategyDefinition[] = [];
      for (const def of DEFAULT_STRATEGIES) {
        const existing = storedStrategies.find((s) => s.id === def.id);
        if (existing) {
          mergedStrategies.push({
            ...def,
            ...existing,
            isDefault: def.isDefault,
            isCustom: false,
            parameters: { ...def.parameters, ...(existing.parameters || {}) },
          });
        } else {
          mergedStrategies.push(JSON.parse(JSON.stringify(def)));
        }
      }
      for (const custom of storedStrategies) {
        if (custom.isCustom && !mergedStrategies.some((s) => s.id === custom.id)) {
          mergedStrategies.push(custom);
        }
      }

      memoryStore = {
        settings: { ...defaults.settings, ...(parsed.settings || {}) },
        strategies: mergedStrategies,
        signals: Array.isArray(parsed.signals) ? parsed.signals : [],
        realTrades: Array.isArray(parsed.realTrades) ? parsed.realTrades : [],
        notifications: Array.isArray(parsed.notifications) ? parsed.notifications : [],
        chatMessages:
          Array.isArray(parsed.chatMessages) && parsed.chatMessages.length > 0
            ? parsed.chatMessages
            : defaults.chatMessages,
        lastUpdated: parsed.lastUpdated || new Date().toISOString(),
      };
      return memoryStore;
    }
  } catch (err) {
    console.error('Failed to read store.json, initializing fresh store:', err);
  }
  memoryStore = createEmptyStore();
  saveStore(memoryStore);
  return memoryStore;
}

export function saveStore(store: PersistedStore): void {
  ensureDir();
  store.lastUpdated = new Date().toISOString();
  // Trim very old unbounded lists while keeping plenty of history
  if (store.signals.length > 1000) {
    store.signals = store.signals.slice(-1000);
  }
  if (store.notifications.length > 500) {
    store.notifications = store.notifications.slice(0, 500);
  }
  if (store.chatMessages.length > 200) {
    store.chatMessages = store.chatMessages.slice(-200);
  }
  memoryStore = store;
  const tmpPath = `${STORE_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(store, null, 2), 'utf-8');
  fs.renameSync(tmpPath, STORE_PATH);
}

export function getStoreInfo() {
  ensureDir();
  const exists = fs.existsSync(STORE_PATH);
  const sizeBytes = exists ? fs.statSync(STORE_PATH).size : 0;
  return {
    backend: 'Persistance serveur locale (JSON atomique — data/store.json)',
    path: 'data/store.json',
    exists,
    sizeBytes,
  };
}
