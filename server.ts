import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import { WebSocket, WebSocketServer } from 'ws';
import { createServer as createViteServer } from 'vite';
import { extractStrategySpec, getAIProvidersStatus, sendAIChat } from './server/aiLab.js';
import { INSTRUMENT_LIST, INSTRUMENTS, isValidInstrument, isValidTimeframe, TIMEFRAMES } from './server/instruments.js';
import {
  fetchMarketData,
  getCachedPayload,
  getCachedQuotes,
  getConnectionHealth,
} from './server/marketData.js';
import { computeStatsSummary } from './server/stats.js';
import { getStoreInfo, loadStore, saveStore } from './server/storage.js';
import { runStrategyAnalysis } from './server/strategies/index.js';
import type {
  ChatMessage,
  InstrumentSymbol,
  NotificationItem,
  RealTradeEntry,
  SignalRecord,
  StrategyDefinition,
  Timeframe,
  WsServerMessage,
} from './src/shared/types.js';

const PORT = Number(process.env.PORT || 3000);
const isProd = process.env.NODE_ENV === 'production';

const app = express();
app.use(express.json({ limit: '1mb' }));

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

let activeSubscription: { symbol: InstrumentSymbol; timeframe: Timeframe; strategyId: string } = {
  symbol: loadStore().settings.defaultInstrument,
  timeframe: loadStore().settings.defaultTimeframe,
  strategyId: loadStore().settings.defaultStrategyId,
};

let lastBroadcastConnected = true;

function broadcast(msg: WsServerMessage) {
  const serialized = JSON.stringify(msg);
  for (const client of wss.clients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(serialized);
    }
  }
}

function addNotification(item: Omit<NotificationItem, 'id' | 'timestamp' | 'read'>): NotificationItem | null {
  const store = loadStore();
  // Anti-duplicate protection window
  const cooldownMs = Math.max(1, store.settings.duplicateCooldownMinutes) * 60_000;
  const nowMs = Date.now();
  const duplicate = store.notifications.find(
    (n) =>
      n.type === item.type &&
      n.instrument === item.instrument &&
      n.strategyId === item.strategyId &&
      n.title === item.title &&
      nowMs - new Date(n.timestamp).getTime() < cooldownMs
  );
  if (duplicate) return null;

  const created: NotificationItem = {
    ...item,
    id: `notif_${nowMs}_${Math.random().toString(36).slice(2, 7)}`,
    timestamp: new Date(nowMs).toISOString(),
    read: false,
  };
  store.notifications.unshift(created);
  saveStore(store);
  broadcast({ type: 'notification', payload: created });
  return created;
}

/**
 * Sync detected signals into persistent history without duplicates.
 * Updates existing OPEN signals with their latest real-market evaluation (TP1/TP2/SL/EXPIRED).
 */
function syncSignalsToStore(detected: SignalRecord[]): { newSignals: SignalRecord[]; changed: boolean } {
  const store = loadStore();
  let changed = false;
  const newSignals: SignalRecord[] = [];

  for (const sig of detected) {
    const existingIdx = store.signals.findIndex((s) => s.fingerprint === sig.fingerprint);
    if (existingIdx === -1) {
      store.signals.push(sig);
      newSignals.push(sig);
      changed = true;
    } else {
      const prev = store.signals[existingIdx];
      if (
        prev.outcome !== sig.outcome ||
        prev.stage !== sig.stage ||
        prev.resultPoints !== sig.resultPoints
      ) {
        store.signals[existingIdx] = {
          ...prev,
          outcome: sig.outcome,
          stage: sig.stage,
          resultPoints: sig.resultPoints,
          theoreticalUsd: sig.theoreticalUsd,
          resolvedAt: sig.resolvedAt,
          resolvedPrice: sig.resolvedPrice,
        };
        changed = true;
      }
    }
  }

  if (changed) {
    store.signals.sort((a, b) => b.timestamp - a.timestamp);
    saveStore(store);

    for (const s of newSignals) {
      if (
        store.settings.alertInstruments.includes(s.instrument) &&
        store.settings.alertStrategies.includes(s.strategyId)
      ) {
        addNotification({
          type: s.direction,
          title: `Signal ${s.direction} ${s.stage === 'FORMING' ? 'en formation' : 'confirmé'}`,
          message: `${s.instrument} (${s.timeframe}) · ${s.strategyName} @ ${s.entryPrice} · SL ${s.stopLoss} · TP1 ${s.tp1}`,
          instrument: s.instrument,
          strategyId: s.strategyId,
          strategyName: s.strategyName,
          timeframe: s.timeframe,
          price: s.entryPrice,
          signalId: s.id,
        });
      }
    }
    broadcast({ type: 'signals_updated', payload: { count: store.signals.length } });
  }

  return { newSignals, changed };
}

async function performLivePoll() {
  const store = loadStore();
  if (!store.settings.liveAnalysisEnabled) return;

  const { symbol, timeframe, strategyId } = activeSubscription;
  try {
    const market = await fetchMarketData(symbol, timeframe, true);
    const strategy =
      store.strategies.find((s) => s.id === strategyId) || store.strategies[0];
    const analysis = runStrategyAnalysis(
      market.candles,
      symbol,
      timeframe,
      strategy,
      market.meta.feedMode
    );
    syncSignalsToStore(analysis.signals);

    if (!lastBroadcastConnected && market.meta.feedMode !== 'disconnected') {
      lastBroadcastConnected = true;
      addNotification({
        type: 'RECONNECT',
        title: 'Connexion rétablie',
        message: `Flux ${market.meta.provider} restauré pour ${symbol}.`,
        instrument: symbol,
      });
    }

    broadcast({ type: 'market_update', payload: market });
    broadcast({ type: 'analysis_update', payload: analysis });
    broadcast({ type: 'connection_status', payload: getConnectionHealth() });
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    if (lastBroadcastConnected) {
      lastBroadcastConnected = false;
      addNotification({
        type: 'DISCONNECT',
        title: 'Perte de connexion aux données',
        message: `Impossible de joindre la source (${errMsg}). Reconnexion automatique en cours...`,
        instrument: symbol,
      });
    }
    broadcast({ type: 'connection_status', payload: getConnectionHealth() });
  }
}

let pollTimer: NodeJS.Timeout | null = null;
function schedulePoller() {
  if (pollTimer) clearInterval(pollTimer);
  const store = loadStore();
  const intervalMs = Math.max(10, Math.min(120, store.settings.pollIntervalSeconds)) * 1000;
  pollTimer = setInterval(() => {
    const curStore = loadStore();
    if (curStore.settings.autoReconnect || lastBroadcastConnected) {
      void performLivePoll();
    }
  }, intervalMs);
}

// WebSocket subscription handler
wss.on('connection', (ws) => {
  ws.send(JSON.stringify({ type: 'connection_status', payload: getConnectionHealth() }));
  ws.on('message', (data) => {
    try {
      const msg = JSON.parse(data.toString()) as {
        type?: string;
        symbol?: string;
        timeframe?: string;
        strategyId?: string;
      };
      if (msg.type === 'subscribe') {
        if (msg.symbol && isValidInstrument(msg.symbol)) activeSubscription.symbol = msg.symbol;
        if (msg.timeframe && isValidTimeframe(msg.timeframe)) activeSubscription.timeframe = msg.timeframe;
        if (typeof msg.strategyId === 'string') activeSubscription.strategyId = msg.strategyId;
      }
    } catch {
      // Ignore malformed client message
    }
  });
});

// ======================== REST API ROUTES ========================

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    connection: getConnectionHealth(),
    aiProviders: getAIProvidersStatus(),
    storage: getStoreInfo(),
  });
});

app.get('/api/bootstrap', (_req, res) => {
  const store = loadStore();
  res.json({
    instruments: INSTRUMENT_LIST,
    timeframes: TIMEFRAMES,
    settings: store.settings,
    strategies: store.strategies,
    signals: store.signals.slice(0, 200),
    realTrades: store.realTrades,
    notifications: store.notifications.slice(0, 100),
    chatMessages: store.chatMessages.slice(-80),
    stats: computeStatsSummary(store.signals, store.realTrades),
    connection: getConnectionHealth(),
    quotes: getCachedQuotes(),
    aiProviders: getAIProvidersStatus(),
    storage: getStoreInfo(),
  });
});

app.get('/api/quotes', async (_req, res) => {
  try {
    const symbols: InstrumentSymbol[] = ['NQ', 'ES', 'GC', 'YM'];
    await Promise.allSettled(symbols.map((s) => fetchMarketData(s, '5m', false)));
    res.json({ quotes: getCachedQuotes(), connection: getConnectionHealth() });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Erreur de récupération des cotations' });
  }
});

app.get('/api/market/:symbol/:timeframe', async (req, res) => {
  const symbol = req.params.symbol.toUpperCase();
  const timeframe = req.params.timeframe;
  if (!isValidInstrument(symbol)) {
    return res.status(400).json({ error: `Instrument invalide : ${symbol}` });
  }
  if (!isValidTimeframe(timeframe)) {
    return res.status(400).json({ error: `Timeframe invalide : ${timeframe}` });
  }
  const force = req.query.force === '1';
  try {
    const payload = await fetchMarketData(symbol, timeframe, force);
    activeSubscription.symbol = symbol;
    activeSubscription.timeframe = timeframe;
    res.json(payload);
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Impossible de récupérer les données du marché',
      connection: getConnectionHealth(),
    });
  }
});

app.get('/api/analysis/:symbol/:timeframe/:strategyId', async (req, res) => {
  const symbol = req.params.symbol.toUpperCase();
  const timeframe = req.params.timeframe;
  const strategyId = req.params.strategyId;

  if (!isValidInstrument(symbol) || !isValidTimeframe(timeframe)) {
    return res.status(400).json({ error: 'Paramètres invalides' });
  }

  const store = loadStore();
  const strategy = store.strategies.find((s) => s.id === strategyId) || store.strategies[0];
  try {
    const market = await fetchMarketData(symbol, timeframe, false);
    const analysis = runStrategyAnalysis(
      market.candles,
      symbol,
      timeframe,
      strategy,
      market.meta.feedMode
    );
    activeSubscription = { symbol, timeframe, strategyId: strategy.id };
    syncSignalsToStore(analysis.signals);
    res.json({
      analysis,
      stats: computeStatsSummary(store.signals, store.realTrades),
      recentSignals: store.signals.slice(0, 100),
      notifications: store.notifications.slice(0, 50),
    });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Erreur d’analyse' });
  }
});

app.post('/api/reconnect', async (_req, res) => {
  try {
    const { symbol, timeframe, strategyId } = activeSubscription;
    const market = await fetchMarketData(symbol, timeframe, true);
    const store = loadStore();
    const strategy = store.strategies.find((s) => s.id === strategyId) || store.strategies[0];
    const analysis = runStrategyAnalysis(
      market.candles,
      symbol,
      timeframe,
      strategy,
      market.meta.feedMode
    );
    lastBroadcastConnected = true;
    broadcast({ type: 'connection_status', payload: getConnectionHealth() });
    broadcast({ type: 'market_update', payload: market });
    broadcast({ type: 'analysis_update', payload: analysis });
    res.json({ ok: true, connection: getConnectionHealth(), market, analysis });
  } catch (err) {
    res.status(502).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Échec de reconnexion',
      connection: getConnectionHealth(),
    });
  }
});

// ======================== STRATEGIES CRUD ========================

app.get('/api/strategies', (_req, res) => {
  res.json(loadStore().strategies);
});

app.post('/api/strategies', (req, res) => {
  const store = loadStore();
  const body = req.body as Partial<StrategyDefinition>;
  if (!body.name || typeof body.name !== 'string') {
    return res.status(400).json({ error: 'Le nom de la stratégie est obligatoire.' });
  }
  const slug = body.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 28);
  const id = `custom_${slug || 'strat'}_${Date.now().toString(36)}`;
  const now = new Date().toISOString();
  const newStrategy: StrategyDefinition = {
    id,
    name: body.name.trim().slice(0, 60),
    shortName: body.shortName?.trim().slice(0, 18) || body.name.trim().slice(0, 18),
    description: body.description?.trim().slice(0, 400) || 'Stratégie personnalisée créée via AI Strategy Lab.',
    isDefault: false,
    isCustom: true,
    approved: Boolean(body.approved ?? true),
    status: body.approved ? 'active' : 'draft',
    version: '1.0.0',
    versions: [
      {
        version: '1.0.0',
        createdAt: now,
        summary: 'Création initiale depuis AI Strategy Lab après validation.',
        parameters: body.parameters || { rr1: 1.5, rr2: 2.5, minConfidence: 60 },
      },
    ],
    rules: Array.isArray(body.rules) && body.rules.length ? body.rules : ['Règles générées via AI Strategy Lab'],
    timeframes: Array.isArray(body.timeframes) && body.timeframes.length ? body.timeframes : ['5m', '15m'],
    parameters: body.parameters || { rr1: 1.5, rr2: 2.5, minConfidence: 60 },
    spec: body.spec,
    createdAt: now,
    updatedAt: now,
  };
  store.strategies.push(newStrategy);
  if (!store.settings.alertStrategies.includes(newStrategy.id)) {
    store.settings.alertStrategies.push(newStrategy.id);
  }
  saveStore(store);
  addNotification({
    type: 'INFO',
    title: 'Nouvelle stratégie enregistrée',
    message: `${newStrategy.name} (v${newStrategy.version}) est disponible dans le moteur.`,
    strategyId: newStrategy.id,
    strategyName: newStrategy.name,
  });
  res.status(201).json(newStrategy);
});

app.patch('/api/strategies/:id', (req, res) => {
  const store = loadStore();
  const idx = store.strategies.findIndex((s) => s.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Stratégie introuvable' });

  const existing = store.strategies[idx];
  const body = req.body as Partial<StrategyDefinition> & { versionNote?: string };
  const nextParams = body.parameters ? { ...existing.parameters, ...body.parameters } : existing.parameters;

  // Bump minor version when parameters or rules change
  const parts = existing.version.split('.').map(Number);
  const nextVersion = `${parts[0] || 1}.${(parts[1] || 0) + 1}.0`;
  const now = new Date().toISOString();

  const updated: StrategyDefinition = {
    ...existing,
    name: body.name ? body.name.trim().slice(0, 60) : existing.name,
    description: body.description ? body.description.trim().slice(0, 400) : existing.description,
    approved: typeof body.approved === 'boolean' ? body.approved : existing.approved,
    status: body.status || existing.status,
    rules: Array.isArray(body.rules) ? body.rules : existing.rules,
    parameters: nextParams,
    version: nextVersion,
    versions: [
      {
        version: nextVersion,
        createdAt: now,
        summary: body.versionNote || 'Mise à jour des paramètres de la stratégie.',
        parameters: { ...nextParams },
      },
      ...existing.versions.slice(0, 19),
    ],
    updatedAt: now,
  };
  store.strategies[idx] = updated;
  saveStore(store);
  res.json(updated);
});

app.delete('/api/strategies/:id', (req, res) => {
  const store = loadStore();
  const target = store.strategies.find((s) => s.id === req.params.id);
  if (!target) return res.status(404).json({ error: 'Stratégie introuvable' });
  if (!target.isCustom) {
    return res.status(400).json({ error: 'Les trois stratégies initiales (ICT, SMC, Second Entry) ne peuvent pas être supprimées.' });
  }
  store.strategies = store.strategies.filter((s) => s.id !== target.id);
  if (store.settings.defaultStrategyId === target.id) {
    store.settings.defaultStrategyId = 'ict';
  }
  saveStore(store);
  res.json({ ok: true });
});

// ======================== SIGNALS & REAL TRADES ========================

app.get('/api/signals', (_req, res) => {
  const store = loadStore();
  res.json({
    signals: store.signals,
    stats: computeStatsSummary(store.signals, store.realTrades),
  });
});

app.get('/api/signals/export.csv', (_req, res) => {
  const store = loadStore();
  const header = [
    'Date_Heure_UTC',
    'Instrument',
    'Timeframe',
    'Strategie',
    'Direction',
    'Etape',
    'Statut',
    'Entree',
    'StopLoss',
    'TP1',
    'TP2',
    'RR1',
    'Confiance_%',
    'Resultat_Points',
    'Resultat_Theorique_USD',
    'Source_Donnees',
    'Explication',
  ].join(';');

  const escapeCsv = (val: unknown) => `"${String(val ?? '').replace(/"/g, '""')}"`;
  const rows = store.signals.map((s) =>
    [
      s.detectedAt,
      s.instrument,
      s.timeframe,
      s.strategyName,
      s.direction,
      s.stage,
      s.outcome,
      s.entryPrice,
      s.stopLoss,
      s.tp1,
      s.tp2,
      s.riskReward1,
      s.confidence,
      s.resultPoints,
      s.theoreticalUsd,
      s.dataMode,
      s.explanation,
    ]
      .map(escapeCsv)
      .join(';')
  );

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="historique_signaux_ai01.csv"');
  res.send('\uFEFF' + [header, ...rows].join('\n'));
});

app.post('/api/signals/clear', (_req, res) => {
  const store = loadStore();
  store.signals = [];
  saveStore(store);
  res.json({ ok: true, stats: computeStatsSummary(store.signals, store.realTrades) });
});

app.get('/api/real-trades', (_req, res) => {
  res.json(loadStore().realTrades);
});

app.post('/api/real-trades', (req, res) => {
  const store = loadStore();
  const b = req.body as Partial<RealTradeEntry>;
  if (!b.instrument || !isValidInstrument(b.instrument)) {
    return res.status(400).json({ error: 'Instrument invalide' });
  }
  const entry = Number(b.entryPrice);
  const exit = Number(b.exitPrice);
  const contracts = Math.max(1, Math.round(Number(b.contracts) || 1));
  const fees = Math.max(0, Number(b.feesUsd) || 0);
  if (!Number.isFinite(entry) || !Number.isFinite(exit)) {
    return res.status(400).json({ error: 'Prix d’entrée et de sortie invalides' });
  }
  const direction = b.direction === 'SELL' ? 'SELL' : 'BUY';
  const points = Number((direction === 'BUY' ? exit - entry : entry - exit).toFixed(2));
  const pnlUsd = Number((points * INSTRUMENTS[b.instrument].pointValue * contracts).toFixed(2));
  const trade: RealTradeEntry = {
    id: `rt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    signalId: b.signalId,
    instrument: b.instrument,
    strategyName: b.strategyName?.slice(0, 50) || 'Manuel',
    direction,
    entryPrice: entry,
    exitPrice: exit,
    contracts,
    points,
    pnlUsd,
    feesUsd: fees,
    executedAt: b.executedAt || new Date().toISOString(),
    notes: (b.notes || '').slice(0, 300),
  };
  store.realTrades.unshift(trade);
  saveStore(store);
  res.status(201).json({ trade, stats: computeStatsSummary(store.signals, store.realTrades) });
});

app.delete('/api/real-trades/:id', (req, res) => {
  const store = loadStore();
  store.realTrades = store.realTrades.filter((t) => t.id !== req.params.id);
  saveStore(store);
  res.json({ ok: true, stats: computeStatsSummary(store.signals, store.realTrades) });
});

// ======================== NOTIFICATIONS ========================

app.get('/api/notifications', (_req, res) => {
  res.json(loadStore().notifications);
});

app.post('/api/notifications/read-all', (_req, res) => {
  const store = loadStore();
  for (const n of store.notifications) n.read = true;
  saveStore(store);
  res.json({ ok: true });
});

app.post('/api/notifications/clear', (_req, res) => {
  const store = loadStore();
  store.notifications = [];
  saveStore(store);
  res.json({ ok: true });
});

// ======================== SETTINGS ========================

app.get('/api/settings', (_req, res) => {
  res.json(loadStore().settings);
});

app.patch('/api/settings', (req, res) => {
  const store = loadStore();
  const patch = req.body as Partial<typeof store.settings>;
  store.settings = { ...store.settings, ...patch };
  saveStore(store);
  schedulePoller();
  res.json(store.settings);
});

// ======================== AI STRATEGY LAB ========================

app.post('/api/ai/chat', async (req, res) => {
  const { provider, message, symbol, timeframe, strategyId } = req.body as {
    provider?: 'gemini' | 'openai';
    message?: string;
    symbol?: string;
    timeframe?: string;
    strategyId?: string;
  };
  if (!message || typeof message !== 'string' || !message.trim()) {
    return res.status(400).json({ error: 'Message vide.' });
  }
  const activeProvider = provider === 'openai' ? 'openai' : 'gemini';
  const sym: InstrumentSymbol = symbol && isValidInstrument(symbol) ? symbol : activeSubscription.symbol;
  const tf: Timeframe = timeframe && isValidTimeframe(timeframe) ? timeframe : activeSubscription.timeframe;

  const store = loadStore();
  const userMsg: ChatMessage = {
    id: `msg_u_${Date.now()}`,
    role: 'user',
    provider: activeProvider,
    model: activeProvider === 'gemini' ? 'gemini-helium' : 'gpt-4o-mini',
    content: message.trim(),
    createdAt: new Date().toISOString(),
  };
  store.chatMessages.push(userMsg);

  const market = getCachedPayload(sym, tf);
  const strat = store.strategies.find((s) => s.id === (strategyId || activeSubscription.strategyId)) || store.strategies[0];
  const analysis = market
    ? runStrategyAnalysis(market.candles, sym, tf, strat, market.meta.feedMode)
    : null;

  try {
    const result = await sendAIChat({
      provider: activeProvider,
      message: message.trim(),
      history: store.chatMessages.slice(0, -1),
      context: {
        symbol: sym,
        timeframe: tf,
        meta: market?.meta || null,
        analysis,
        recentSignals: store.signals.filter((s) => s.instrument === sym).slice(0, 6),
      },
    });
    const assistantMsg: ChatMessage = {
      id: `msg_a_${Date.now()}`,
      role: 'assistant',
      provider: activeProvider,
      model: result.model,
      content: result.content,
      createdAt: new Date().toISOString(),
    };
    store.chatMessages.push(assistantMsg);
    saveStore(store);
    res.json({ userMsg, assistantMsg });
  } catch (err) {
    const errorText = err instanceof Error ? err.message : 'Erreur IA inconnue';
    const errMsg: ChatMessage = {
      id: `msg_e_${Date.now()}`,
      role: 'assistant',
      provider: activeProvider,
      model: activeProvider === 'gemini' ? 'gemini-helium' : 'gpt-4o-mini',
      content: errorText,
      createdAt: new Date().toISOString(),
      error: true,
    };
    store.chatMessages.push(errMsg);
    saveStore(store);
    res.status(502).json({ error: errorText, userMsg, assistantMsg: errMsg });
  }
});

app.post('/api/ai/extract-spec', async (req, res) => {
  const store = loadStore();
  try {
    const extracted = await extractStrategySpec({
      history: store.chatMessages,
      customDescription: typeof req.body?.description === 'string' ? req.body.description : undefined,
    });
    res.json(extracted);
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Échec de l’extraction JSON' });
  }
});

app.post('/api/ai/clear', (_req, res) => {
  const store = loadStore();
  store.chatMessages = [
    {
      id: `welcome_${Date.now()}`,
      role: 'assistant',
      provider: 'gemini',
      model: 'gemini-helium',
      content:
        "Nouvelle conversation initialisée. Décrivez une stratégie de trading ou demandez l'explication technique d'un signal.",
      createdAt: new Date().toISOString(),
    },
  ];
  saveStore(store);
  res.json({ chatMessages: store.chatMessages });
});

// ======================== SERVER BOOTSTRAP ========================

async function start() {
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`AI-01 Trading Assistant server running on http://localhost:${PORT}`);
    // Pre-warm real futures quotes asynchronously so first screen loads rapidly
    void (async () => {
      await Promise.allSettled([
        fetchMarketData('NQ', loadStore().settings.defaultTimeframe, false),
        fetchMarketData('ES', '5m', false),
        fetchMarketData('GC', '5m', false),
        fetchMarketData('YM', '5m', false),
      ]);
      schedulePoller();
    })();
  });
}

start().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
