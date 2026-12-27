import { INSTRUMENTS } from './instruments.js';
import type {
  Candle,
  FeedMode,
  InstrumentSymbol,
  MarketDataPayload,
  MarketMeta,
  Timeframe,
} from '../src/shared/types.js';

const YAHOO_HOSTS = ['https://query1.finance.yahoo.com', 'https://query2.finance.yahoo.com'];

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';

interface CacheEntry {
  payload: MarketDataPayload;
  fetchedAtMs: number;
}

const cache = new Map<string, CacheEntry>();

const INTERVAL_MAP: Record<Timeframe, { yahooInterval: string; range: string; aggregateHours?: number }> = {
  '1m': { yahooInterval: '1m', range: '5d' },
  '2m': { yahooInterval: '2m', range: '5d' },
  '5m': { yahooInterval: '5m', range: '5d' },
  '15m': { yahooInterval: '15m', range: '1mo' },
  '30m': { yahooInterval: '30m', range: '1mo' },
  '1h': { yahooInterval: '60m', range: '1mo' },
  '4h': { yahooInterval: '60m', range: '3mo', aggregateHours: 4 },
};

const CACHE_TTL_MS: Record<Timeframe, number> = {
  '1m': 12_000,
  '2m': 15_000,
  '5m': 18_000,
  '15m': 25_000,
  '30m': 30_000,
  '1h': 45_000,
  '4h': 60_000,
};

interface YahooChartResponse {
  chart?: {
    result?: Array<{
      meta?: {
        symbol?: string;
        exchangeName?: string;
        fullExchangeName?: string;
        regularMarketPrice?: number;
        regularMarketTime?: number;
        regularMarketDayHigh?: number;
        regularMarketDayLow?: number;
        regularMarketVolume?: number;
        chartPreviousClose?: number;
        previousClose?: number;
        exchangeDataDelayedBy?: number;
        currency?: string;
      };
      timestamp?: number[];
      indicators?: {
        quote?: Array<{
          open?: Array<number | null>;
          high?: Array<number | null>;
          low?: Array<number | null>;
          close?: Array<number | null>;
          volume?: Array<number | null>;
        }>;
      };
    }>;
    error?: { code?: string; description?: string } | null;
  };
}

function aggregateCandles4h(candles1h: Candle[]): Candle[] {
  const buckets = new Map<number, Candle>();
  const FOUR_HOURS = 4 * 3600;
  for (const c of candles1h) {
    const bucketTime = Math.floor(c.time / FOUR_HOURS) * FOUR_HOURS;
    const existing = buckets.get(bucketTime);
    if (!existing) {
      buckets.set(bucketTime, {
        time: bucketTime,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
        volume: c.volume,
      });
    } else {
      existing.high = Math.max(existing.high, c.high);
      existing.low = Math.min(existing.low, c.low);
      existing.close = c.close;
      existing.volume += c.volume;
    }
  }
  return Array.from(buckets.values()).sort((a, b) => a.time - b.time);
}

/**
 * Determine if the market data represents an active delayed feed or historical/closed session.
 * Yahoo Finance CME/COMEX/CBOT futures feeds carry an exchange delay (typically ~10 minutes)
 * and never claim zero-latency direct exchange execution.
 */
function classifyFeedMode(lastMarketTimeSec: number, exchangeDataDelayedBy?: number): {
  feedMode: FeedMode;
  marketOpen: boolean;
  delayMinutes: number | null;
  sourceNote: string;
} {
  const nowSec = Math.floor(Date.now() / 1000);
  const ageMinutes = Math.max(0, (nowSec - lastMarketTimeSec) / 60);

  if (ageMinutes <= 25) {
    const delayMin =
      typeof exchangeDataDelayedBy === 'number' && exchangeDataDelayedBy > 0
        ? Math.round(exchangeDataDelayedBy)
        : Math.max(10, Math.round(ageMinutes));
    return {
      feedMode: 'delayed',
      marketOpen: true,
      delayMinutes: delayMin,
      sourceNote: `Flux différé (~${delayMin} min) via Yahoo Finance · Données authentiques CME/COMEX/CBOT.`,
    };
  }

  return {
    feedMode: 'historical',
    marketOpen: false,
    delayMinutes: null,
    sourceNote: `Données historiques de la dernière séance (marché actuellement fermé ou hors cotation, dernière mise à jour il y a ${
      ageMinutes >= 120 ? `${Math.round(ageMinutes / 60)} h` : `${Math.round(ageMinutes)} min`
    }).`,
  };
}

export interface ConnectionHealth {
  connected: boolean;
  feedMode: FeedMode;
  provider: string;
  lastSuccessfulFetch: string | null;
  lastError: string | null;
  consecutiveFailures: number;
  reconnectAttempts: number;
  latencyMs: number | null;
}

const health: ConnectionHealth = {
  connected: false,
  feedMode: 'disconnected',
  provider: 'Yahoo Finance Chart API (CME / COMEX / CBOT)',
  lastSuccessfulFetch: null,
  lastError: null,
  consecutiveFailures: 0,
  reconnectAttempts: 0,
  latencyMs: null,
};

export function getConnectionHealth(): ConnectionHealth {
  return { ...health };
}

export function getCachedQuotes(): Record<InstrumentSymbol, MarketMeta | null> {
  const result: Record<InstrumentSymbol, MarketMeta | null> = {
    NQ: null,
    ES: null,
    GC: null,
    YM: null,
  };
  for (const sym of ['NQ', 'ES', 'GC', 'YM'] as InstrumentSymbol[]) {
    for (const [key, entry] of cache.entries()) {
      if (key.startsWith(`${sym}:`)) {
        if (
          !result[sym] ||
          new Date(entry.payload.meta.lastFetchedAt).getTime() >
            new Date(result[sym]!.lastFetchedAt).getTime()
        ) {
          result[sym] = entry.payload.meta;
        }
      }
    }
  }
  return result;
}

export async function fetchMarketData(
  symbol: InstrumentSymbol,
  timeframe: Timeframe,
  forceRefresh = false
): Promise<MarketDataPayload> {
  const key = `${symbol}:${timeframe}`;
  const cached = cache.get(key);
  const ttl = CACHE_TTL_MS[timeframe];

  if (!forceRefresh && cached && Date.now() - cached.fetchedAtMs < ttl) {
    return cached.payload;
  }

  const inst = INSTRUMENTS[symbol];
  const spec = INTERVAL_MAP[timeframe];
  const startMs = Date.now();
  let lastError: Error | null = null;

  for (const host of YAHOO_HOSTS) {
    const url = `${host}/v8/finance/chart/${encodeURIComponent(inst.yahooSymbol)}?interval=${
      spec.yahooInterval
    }&range=${spec.range}&includePrePost=true`;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 9000);

    try {
      const response = await fetch(url, {
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'application/json',
        },
        signal: controller.signal,
      });
      clearTimeout(timeout);

      if (!response.ok) {
        throw new Error(`HTTP ${response.status} depuis ${host}`);
      }

      const json = (await response.json()) as YahooChartResponse;
      if (json.chart?.error) {
        throw new Error(json.chart.error.description || json.chart.error.code || 'Erreur API Yahoo');
      }

      const res = json.chart?.result?.[0];
      if (!res || !res.meta) {
        throw new Error(`Réponse vide pour ${inst.yahooSymbol}`);
      }

      const meta = res.meta;
      const timestamps = res.timestamp || [];
      const quote = res.indicators?.quote?.[0] || {};
      const opens = quote.open || [];
      const highs = quote.high || [];
      const lows = quote.low || [];
      const closes = quote.close || [];
      const volumes = quote.volume || [];

      const rawCandles: Candle[] = [];
      for (let i = 0; i < timestamps.length; i++) {
        const o = opens[i];
        const h = highs[i];
        const l = lows[i];
        const c = closes[i];
        const t = timestamps[i];
        if (
          typeof t === 'number' &&
          typeof o === 'number' &&
          typeof h === 'number' &&
          typeof l === 'number' &&
          typeof c === 'number' &&
          Number.isFinite(o) &&
          Number.isFinite(h) &&
          Number.isFinite(l) &&
          Number.isFinite(c)
        ) {
          const factor = 10 ** inst.decimals;
          rawCandles.push({
            time: t,
            open: Math.round(o * factor) / factor,
            high: Math.round(h * factor) / factor,
            low: Math.round(l * factor) / factor,
            close: Math.round(c * factor) / factor,
            volume: typeof volumes[i] === 'number' && Number.isFinite(volumes[i]) ? Math.round(volumes[i]!) : 0,
          });
        }
      }

      // Deduplicate & sort
      const dedupedMap = new Map<number, Candle>();
      for (const c of rawCandles) dedupedMap.set(c.time, c);
      let candles = Array.from(dedupedMap.values()).sort((a, b) => a.time - b.time);

      if (spec.aggregateHours === 4) {
        candles = aggregateCandles4h(candles);
      }

      // Keep the most recent 450 bars for crisp chart + strategy context
      if (candles.length > 450) {
        candles = candles.slice(-450);
      }

      const lastCandle = candles[candles.length - 1];
      const lastPrice =
        typeof meta.regularMarketPrice === 'number' && Number.isFinite(meta.regularMarketPrice)
          ? Number(meta.regularMarketPrice.toFixed(inst.decimals))
          : lastCandle?.close ?? 0;
      const previousClose =
        typeof meta.previousClose === 'number'
          ? meta.previousClose
          : typeof meta.chartPreviousClose === 'number'
          ? meta.chartPreviousClose
          : candles[0]?.open ?? lastPrice;

      const change = Number((lastPrice - previousClose).toFixed(inst.decimals));
      const changePercent = previousClose ? Number(((change / previousClose) * 100).toFixed(2)) : 0;

      // Calculate day high/low from most recent 24h of candles when missing
      const recent24h = candles.filter((c) => lastCandle && lastCandle.time - c.time <= 86400);
      const dayHigh =
        typeof meta.regularMarketDayHigh === 'number' && meta.regularMarketDayHigh > 0
          ? Number(meta.regularMarketDayHigh.toFixed(inst.decimals))
          : recent24h.length
          ? Math.max(...recent24h.map((c) => c.high))
          : lastPrice;
      const dayLow =
        typeof meta.regularMarketDayLow === 'number' && meta.regularMarketDayLow > 0
          ? Number(meta.regularMarketDayLow.toFixed(inst.decimals))
          : recent24h.length
          ? Math.min(...recent24h.map((c) => c.low))
          : lastPrice;

      const lastMarketTimeSec =
        typeof meta.regularMarketTime === 'number' && meta.regularMarketTime > 0
          ? meta.regularMarketTime
          : lastCandle?.time ?? Math.floor(Date.now() / 1000);

      const { feedMode, marketOpen, delayMinutes, sourceNote } = classifyFeedMode(
        lastMarketTimeSec,
        meta.exchangeDataDelayedBy
      );

      const fetchedIso = new Date().toISOString();
      const latencyMs = Date.now() - startMs;

      health.connected = true;
      health.feedMode = feedMode;
      health.lastSuccessfulFetch = fetchedIso;
      health.lastError = null;
      health.consecutiveFailures = 0;
      health.latencyMs = latencyMs;

      const marketMeta: MarketMeta = {
        symbol,
        yahooSymbol: inst.yahooSymbol,
        exchange: meta.fullExchangeName || meta.exchangeName || inst.exchange,
        provider: 'Yahoo Finance · CME/COMEX/CBOT',
        feedMode,
        delayMinutes,
        marketOpen,
        lastPrice,
        previousClose: Number(previousClose.toFixed(inst.decimals)),
        change,
        changePercent,
        dayHigh,
        dayLow,
        lastMarketTime: new Date(lastMarketTimeSec * 1000).toISOString(),
        lastFetchedAt: fetchedIso,
        regularMarketVolume:
          typeof meta.regularMarketVolume === 'number' && meta.regularMarketVolume > 0
            ? meta.regularMarketVolume
            : lastCandle?.volume ?? 0,
      };

      const payload: MarketDataPayload = {
        symbol,
        timeframe,
        candles,
        meta: marketMeta,
        sourceNote,
      };

      cache.set(key, { payload, fetchedAtMs: Date.now() });
      return payload;
    } catch (err) {
      clearTimeout(timeout);
      lastError = err instanceof Error ? err : new Error(String(err));
    }
  }

  // Both Yahoo hosts failed
  health.consecutiveFailures += 1;
  health.reconnectAttempts += 1;
  health.lastError = lastError?.message || 'Impossible de joindre la source de données';

  if (cached) {
    // Return stale cached data explicitly flagged with error & historical/disconnected state
    const fallbackMeta: MarketMeta = {
      ...cached.payload.meta,
      feedMode: 'disconnected',
      marketOpen: false,
      error: `Connexion interrompue (${health.lastError}). Dernières données reçues conservées.`,
    };
    health.connected = false;
    health.feedMode = 'disconnected';
    return {
      ...cached.payload,
      meta: fallbackMeta,
      sourceNote: `Connexion interrompue — affichage des dernières données valides reçues (${fallbackMeta.lastFetchedAt}).`,
    };
  }

  health.connected = false;
  health.feedMode = 'disconnected';
  throw lastError || new Error('Source de données indisponible');
}

export function getCachedPayload(symbol: InstrumentSymbol, timeframe: Timeframe): MarketDataPayload | null {
  return cache.get(`${symbol}:${timeframe}`)?.payload || null;
}
