import { createApp } from "./app.js";
import { env } from "./config/env.js";
import { startJobSyncScheduler, stopJobSyncScheduler } from "./jobs/services/jobAggregator.js";
import { logger } from "./lib/logger.js";
import { startSyncWorker, stopSyncWorker } from "./services/syncService.js";

const app = createApp();
startSyncWorker();
startJobSyncScheduler();

const server = app.listen(env.port, () => {
  logger.info("Nova API server listening", {
    port: env.port,
    databaseMode: env.databaseMode,
    nodeEnv: env.nodeEnv,
  });
});

async function shutdown() {
  stopJobSyncScheduler();
  await stopSyncWorker();
  server.close(() => {
    process.exit(0);
  });
}

process.on("SIGINT", () => void shutdown());
process.on("SIGTERM", () => void shutdown());
