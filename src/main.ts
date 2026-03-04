import { loadConfig } from "./config.js";
import { Logger } from "./log.js";
import { PolymarketClient } from "./polymarket/client.js";
import { startHealthServer } from "./runtime/health.js";
import { runDaemonLoop } from "./runtime/loop.js";
import { HealthStatus } from "./types.js";

async function main(): Promise<void> {
  const config = loadConfig();
  const logger = new Logger(config.logLevel);
  const health: HealthStatus = {
    startedAt: new Date().toISOString(),
    consecutiveFailures: 0
  };
  const healthServer = startHealthServer(config.healthPort, health);
  const client = new PolymarketClient(config, logger);
  await client.initialize();

  const shutdown = (signal: NodeJS.Signals): void => {
    logger.info("shutdown_signal_received", { signal });
    healthServer.close((error) => {
      if (error) {
        logger.error("health_server_close_failed", { error: error.message });
      }
      process.exit(0);
    });
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);

  logger.info("bot_started", {
    dry_run: config.dryRun,
    scan_interval_seconds: config.scanIntervalSeconds,
    health_port: config.healthPort
  });
  await runDaemonLoop({ config, logger, client, health });
}

main().catch((error) => {
  const message = error instanceof Error ? error.stack ?? error.message : String(error);
  process.stderr.write(`${message}\n`);
  process.exit(1);
});
