import type { PageFeature } from '@/utils/shared/page-loop';
import { createTradeStore, listenForTrades } from '@/utils/trades/trade-capture';
import { TRADE_PLACES } from '@/utils/trades/trade-dom';
import { updateTradeSummaries } from '@/utils/trades/trade-summary';
import type { PageHost } from './page-host';

export function installTradeTotals({ ctx, schedule }: PageHost): PageFeature {
  const tradeStore = createTradeStore();
  listenForTrades(tradeStore, schedule, ctx.signal);
  return { name: 'trade totals', place: TRADE_PLACES, sync: ({ database, settings }) => updateTradeSummaries(database, settings, tradeStore) };
}
