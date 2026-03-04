import { BotConfig } from "../config.js";
import { Logger } from "../log.js";
import { parseOutcomes, PolymarketClient } from "../polymarket/client.js";
import { EligibleEvent } from "../types.js";

const INTERVAL_SECONDS = 300;

export async function discoverBtc5MinEvents(
  client: PolymarketClient,
  config: BotConfig,
  logger: Logger,
  nowSeconds = Math.floor(Date.now() / 1000),
): Promise<EligibleEvent[]> {
  const intervalStart =
    Math.floor(nowSeconds / INTERVAL_SECONDS) * INTERVAL_SECONDS;
  const timeRemaining = intervalStart + INTERVAL_SECONDS - nowSeconds;
  const slug = `${config.marketSlugPrefix}${intervalStart}`;

  const event = await client.fetchEventBySlug(slug);
  if (!event) {
    logger.info("event_not_found", { slug });
    return [];
  }

  logger.info("event_fetched", { slug, time_remaining_seconds: timeRemaining });

  const withinTradingWindow = timeRemaining >= config.tradingCutoffSeconds;
  const eventActive = event.active !== false;
  const eventClosed = event.closed === true || event.archived === true;
  const eventTradable = eventActive && !eventClosed && withinTradingWindow;

  const results: EligibleEvent[] = [];

  for (const market of event.markets ?? []) {
    const parsed = parseOutcomes(market);
    if (!parsed) {
      logger.warn("skip_ambiguous_outcome_mapping", {
        slug,
        marketId: String(market.id ?? market.conditionId ?? ""),
      });
      continue;
    }

    const active = market.active !== false;
    const closed = market.closed === true || market.archived === true;
    const enableOrderBook = market.enableOrderBook !== false;
    const tradable = eventTradable && active && !closed && enableOrderBook;

    const marketId = String(market.id ?? market.conditionId ?? "");
    const eventId = String(market.conditionId ?? market.id ?? "");
    if (!marketId || !eventId) {
      continue;
    }

    const title = String(market.question ?? market.title ?? slug).trim();
    const eligibleEvent: EligibleEvent = {
      eventId,
      marketId,
      title,
      upTokenId: parsed.upTokenId,
      downTokenId: parsed.downTokenId,
      tradable,
    };
    if (market.startDate) {
      eligibleEvent.startTime = String(market.startDate);
    }
    if (market.endDate) {
      eligibleEvent.endTime = String(market.endDate);
    }
    results.push(eligibleEvent);
  }

  if (
    config.maxConcurrentEvents &&
    results.length > config.maxConcurrentEvents
  ) {
    results.sort((a, b) => {
      const aEnd = a.endTime ? Date.parse(a.endTime) : Number.MAX_SAFE_INTEGER;
      const bEnd = b.endTime ? Date.parse(b.endTime) : Number.MAX_SAFE_INTEGER;
      return aEnd - bEnd;
    });
    return results.slice(0, config.maxConcurrentEvents);
  }

  return results;
}
