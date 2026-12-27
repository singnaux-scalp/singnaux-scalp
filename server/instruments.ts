import type { InstrumentConfig, InstrumentSymbol, Timeframe } from '../src/shared/types.js';

export const INSTRUMENTS: Record<InstrumentSymbol, InstrumentConfig> = {
  NQ: {
    symbol: 'NQ',
    yahooSymbol: 'NQ=F',
    name: 'Nasdaq 100 Futures',
    shortName: 'NQ',
    exchange: 'CME Globex',
    currency: 'USD',
    tickSize: 0.25,
    pointValue: 20,
    decimals: 2,
    description: 'Contrat E-mini Nasdaq 100 Futures continu (NQ=F)',
  },
  ES: {
    symbol: 'ES',
    yahooSymbol: 'ES=F',
    name: 'E-mini S&P 500 Futures',
    shortName: 'ES',
    exchange: 'CME Globex',
    currency: 'USD',
    tickSize: 0.25,
    pointValue: 50,
    decimals: 2,
    description: 'Contrat E-mini S&P 500 Futures continu (ES=F)',
  },
  GC: {
    symbol: 'GC',
    yahooSymbol: 'GC=F',
    name: 'Gold Futures',
    shortName: 'GC',
    exchange: 'COMEX',
    currency: 'USD',
    tickSize: 0.1,
    pointValue: 100,
    decimals: 2,
    description: 'Contrat Gold Futures continu (GC=F)',
  },
  YM: {
    symbol: 'YM',
    yahooSymbol: 'YM=F',
    name: 'Dow Jones Futures',
    shortName: 'YM',
    exchange: 'CBOT',
    currency: 'USD',
    tickSize: 1,
    pointValue: 5,
    decimals: 0,
    description: 'Contrat E-mini Dow Jones Futures continu (YM=F)',
  },
};

export const INSTRUMENT_LIST: InstrumentConfig[] = Object.values(INSTRUMENTS);

export const TIMEFRAMES: Timeframe[] = ['1m', '2m', '5m', '15m', '30m', '1h', '4h'];

export function isValidInstrument(value: string): value is InstrumentSymbol {
  return value === 'NQ' || value === 'ES' || value === 'GC' || value === 'YM';
}

export function isValidTimeframe(value: string): value is Timeframe {
  return TIMEFRAMES.includes(value as Timeframe);
}

export function roundToTick(price: number, symbol: InstrumentSymbol): number {
  const cfg = INSTRUMENTS[symbol];
  const factor = Math.round(1 / cfg.tickSize);
  const rounded = Math.round(price * factor) / factor;
  return Number(rounded.toFixed(cfg.decimals));
}
