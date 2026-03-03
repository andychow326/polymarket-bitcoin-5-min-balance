import { BotConfig } from "../config.js";
import { Logger } from "../log.js";
import { parseOutcomes, PolymarketClient } from "../polymarket/client.js";
import { EligibleEvent } from "../types.js";

function asTitle(market: Record<string, unknown>): string {
  return String(market.question ?? market.title ?? "").trim();
}

export async function discoverBtc5MinEvents(
  client: PolymarketClient,
  config: BotConfig,
  logger: Logger
): Promise<EligibleEvent[]> {
  const markets = await client.fetchCandidateMarkets();
  const results: EligibleEvent[] = [];
  for (const marketUnknown of markets) {
    const market = marketUnknown as Record<string, unknown>;
    const title = asTitle(market);
    if (!title || !config.marketTitleRegex.test(title.toLowerCase())) {
      continue;
    }
    const parsed = parseOutcomes(marketUnknown);
    if (!parsed) {
      logger.warn("skip ambiguous outcome mapping", { title, marketId: String(market.id ?? market.conditionId ?? "") });
      continue;
    }
    const active = market.active !== false;
    const closed = market.closed === true || market.archived === true;
    const enableOrderBook = market.enableOrderBook !== false;
    const tradable = active && !closed && enableOrderBook;
    const marketId = String(market.id ?? market.conditionId ?? "");
    const eventId = String(market.conditionId ?? market.id ?? "");
    if (!marketId || !eventId) {
      continue;
    }
    const event: EligibleEvent = {
      eventId,
      marketId,
      title,
      upTokenId: parsed.upTokenId,
      downTokenId: parsed.downTokenId,
      tradable
    };
    if (market.startDate) {
      event.startTime = String(market.startDate);
    }
    if (market.endDate) {
      event.endTime = String(market.endDate);
    }
    results.push(event);
  }
  if (config.maxConcurrentEvents && results.length > config.maxConcurrentEvents) {
    results.sort((a, b) => {
      const aEnd = a.endTime ? Date.parse(a.endTime) : Number.MAX_SAFE_INTEGER;
      const bEnd = b.endTime ? Date.parse(b.endTime) : Number.MAX_SAFE_INTEGER;
      return aEnd - bEnd;
    });
    return results.slice(0, config.maxConcurrentEvents);
  }
  return results;
}
