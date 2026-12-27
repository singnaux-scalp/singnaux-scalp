import { analyzeICT } from './ict.js';
import { analyzeSecondEntry } from './secondEntry.js';
import { analyzeSMC } from './smc.js';
import type {
  Candle,
  FeedMode,
  InstrumentSymbol,
  StrategyAnalysisResult,
  StrategyDefinition,
  Timeframe,
} from '../../src/shared/types.js';

export function runStrategyAnalysis(
  candles: Candle[],
  symbol: InstrumentSymbol,
  timeframe: Timeframe,
  strategy: StrategyDefinition,
  dataMode: FeedMode
): StrategyAnalysisResult {
  if (strategy.id === 'ict') {
    return analyzeICT(candles, symbol, timeframe, strategy, dataMode);
  }
  if (strategy.id === 'smc') {
    return analyzeSMC(candles, symbol, timeframe, strategy, dataMode);
  }
  if (strategy.id === 'second_entry') {
    return analyzeSecondEntry(candles, symbol, timeframe, strategy, dataMode);
  }

  // Approved custom AI strategies dispatch cleanly onto their selected base quantitative engine
  const baseEngine = strategy.spec?.baseEngine || 'ict';
  if (baseEngine === 'smc') {
    return analyzeSMC(candles, symbol, timeframe, strategy, dataMode);
  }
  if (baseEngine === 'second_entry') {
    return analyzeSecondEntry(candles, symbol, timeframe, strategy, dataMode);
  }
  return analyzeICT(candles, symbol, timeframe, strategy, dataMode);
}
