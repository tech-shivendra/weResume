import { createApp } from "./app.js";
import { env } from "./config/env.js";
import { startJobSyncScheduler, stopJobSyncScheduler } from "./jobs/services/jobAggregator.js";
import { logger } from "./lib/logger.js";
import { startSyncWorker, stopSyncWorker } from "./services/syncService.js";

const app = createApp();
startSyncWorker();
startJobSyncScheduler();

const server = app.listen(env.port, env.host, () => {
  logger.info("WeResume API server listening", {
    host: env.host,
    port: env.port,
    databaseMode: env.databaseMode,
    nodeEnv: env.nodeEnv,
    isCloudRun: env.isCloudRun,
    isRender: env.isRender,
    enableBackgroundPollers: env.enableBackgroundPollers,
  });
});

// Keep-alive slightly above Google Cloud Run Envoy proxy timeout prevents idle race 502s.
server.keepAliveTimeout = 65_000;
server.headersTimeout = 66_000;

let shuttingDown = false;

async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info("Shutting down WeResume API server", { signal });

  const forceExitTimer = setTimeout(() => {
    logger.warn("Graceful shutdown timed out; forcing exit");
    process.exit(0);
  }, 8_000);
  forceExitTimer.unref();

  stopJobSyncScheduler();
  await stopSyncWorker();
  server.close(() => {
    clearTimeout(forceExitTimer);
    process.exit(0);
  });
}

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));
