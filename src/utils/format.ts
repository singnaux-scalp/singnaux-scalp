import type { FeedMode, InstrumentSymbol, SignalOutcome } from '../shared/types';

export const MOROCCO_TZ = 'Africa/Casablanca';
export const MARKET_TZ = 'America/New_York';

export function getDecimals(symbol: InstrumentSymbol): number {
  return symbol === 'YM' ? 0 : 2;
}

export function formatPrice(value: number | undefined | null, symbol: InstrumentSymbol): string {
  if (value === undefined || value === null || !Number.isFinite(value)) return '—';
  const decimals = getDecimals(symbol);
  return value.toLocaleString('fr-FR', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function formatSignedPoints(value: number): string {
  if (!Number.isFinite(value)) return '0,00 pts';
  const sign = value > 0 ? '+' : '';
  return `${sign}${value.toLocaleString('fr-FR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} pts`;
}

export function formatUsd(value: number): string {
  if (!Number.isFinite(value)) return '0 $';
  const sign = value > 0 ? '+' : '';
  return `${sign}${value.toLocaleString('fr-FR', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  })} $`;
}

function toDate(isoOrUnix: string | number | Date): Date | null {
  const date =
    isoOrUnix instanceof Date
      ? isoOrUnix
      : typeof isoOrUnix === 'number'
      ? new Date(isoOrUnix * 1000)
      : new Date(isoOrUnix);
  return Number.isNaN(date.getTime()) ? null : date;
}

const fullMoroccoFormatter = new Intl.DateTimeFormat('fr-FR', {
  timeZone: MOROCCO_TZ,
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});

const shortMoroccoFormatter = new Intl.DateTimeFormat('fr-FR', {
  timeZone: MOROCCO_TZ,
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

const timeMoroccoFormatter = new Intl.DateTimeFormat('fr-FR', {
  timeZone: MOROCCO_TZ,
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

const timeSecMoroccoFormatter = new Intl.DateTimeFormat('fr-FR', {
  timeZone: MOROCCO_TZ,
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});

const dayMonthMoroccoFormatter = new Intl.DateTimeFormat('fr-FR', {
  timeZone: MOROCCO_TZ,
  day: '2-digit',
  month: '2-digit',
});

const marketNyFormatter = new Intl.DateTimeFormat('fr-FR', {
  timeZone: MARKET_TZ,
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

/**
 * Full date & time in Morocco local timezone (Africa/Casablanca), handling DST automatically.
 */
export function formatDateTime(isoOrUnix: string | number | Date): string {
  const date = toDate(isoOrUnix);
  if (!date) return '—';
  return fullMoroccoFormatter.format(date);
}

/**
 * Short DD/MM HH:mm in Africa/Casablanca.
 */
export function formatShortDateTime(isoOrUnix: string | number | Date): string {
  const date = toDate(isoOrUnix);
  if (!date) return '—';
  return shortMoroccoFormatter.format(date);
}

/**
 * HH:mm in Africa/Casablanca.
 */
export function formatTimeOnly(isoOrUnix: string | number | Date): string {
  const date = toDate(isoOrUnix);
  if (!date) return '—';
  return timeMoroccoFormatter.format(date);
}

/**
 * HH:mm:ss in Africa/Casablanca (live clock).
 */
export function formatTimeWithSeconds(isoOrUnix: string | number | Date): string {
  const date = toDate(isoOrUnix);
  if (!date) return '—';
  return timeSecMoroccoFormatter.format(date);
}

/**
 * Exchange time in America/New_York (CME / COMEX / CBOT reference clock).
 */
export function formatMarketTimeNY(isoOrUnix: string | number | Date): string {
  const date = toDate(isoOrUnix);
  if (!date) return '—';
  return marketNyFormatter.format(date);
}

/**
 * Concise X-axis label in Africa/Casablanca.
 */
export function formatChartAxisTime(unixSec: number, isHigherTf: boolean): string {
  const date = toDate(unixSec);
  if (!date) return '';
  if (isHigherTf) {
    return `${dayMonthMoroccoFormatter.format(date)} ${timeMoroccoFormatter.format(date)}`;
  }
  return timeMoroccoFormatter.format(date);
}

/**
 * Returns the current UTC offset label for Africa/Casablanca (e.g., "UTC+1" or "UTC+0")
 * automatically adapting to Morocco DST / Ramadan time changes.
 */
export function getMoroccoOffsetLabel(date: Date = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: MOROCCO_TZ,
      timeZoneName: 'shortOffset',
    }).formatToParts(date);
    const tzName = parts.find((p) => p.type === 'timeZoneName')?.value;
    return tzName ? tzName.replace('GMT', 'UTC') : 'UTC+1';
  } catch {
    return 'UTC+1';
  }
}

export function formatFeedMode(mode: FeedMode, delayMinutes: number | null): {
  label: string;
  shortLabel: string;
  colorClass: string;
  dotClass: string;
} {
  if (mode === 'realtime') {
    return {
      label: 'Marché ouvert · Temps réel',
      shortLabel: 'Temps réel',
      colorClass: 'text-emerald-400',
      dotClass: 'bg-emerald-400',
    };
  }
  if (mode === 'delayed') {
    const delayTxt = delayMinutes ? `~${delayMinutes} min` : '~10 min';
    return {
      label: `Marché ouvert · Différé (${delayTxt})`,
      shortLabel: `Différé ${delayTxt}`,
      colorClass: 'text-amber-400',
      dotClass: 'bg-amber-400',
    };
  }
  if (mode === 'historical') {
    return {
      label: 'Marché fermé · Données historiques',
      shortLabel: 'Fermé (hist.)',
      colorClass: 'text-cyan-400',
      dotClass: 'bg-cyan-400',
    };
  }
  return {
    label: 'Connexion interrompue',
    shortLabel: 'Déconnecté',
    colorClass: 'text-rose-400',
    dotClass: 'bg-rose-400',
  };
}

export function formatOutcomeLabel(outcome: SignalOutcome): {
  label: string;
  colorClass: string;
} {
  switch (outcome) {
    case 'TP2_HIT':
      return { label: 'TP2 atteint', colorClass: 'text-emerald-400' };
    case 'TP1_HIT':
      return { label: 'TP1 atteint', colorClass: 'text-emerald-400' };
    case 'SL_HIT':
      return { label: 'SL touché', colorClass: 'text-rose-400' };
    case 'EXPIRED':
      return { label: 'Expiré', colorClass: 'text-slate-400' };
    case 'INVALIDATED':
      return { label: 'Invalidé', colorClass: 'text-amber-400' };
    default:
      return { label: 'En cours', colorClass: 'text-cyan-400' };
  }
}
