import "dotenv/config";

import { mongoStartupDiagnostic } from "./lib/mongo-diagnostics.js";

const [
  {
    databaseConfig,
    frontendOrigins,
    passwordPepper,
    serverHost,
    serverPort,
    sessionDays,
    trustProxySetting,
  },
  {
    closeMongoConnection,
    ensureMongoSchema,
    initializeMongoSchema,
    verifyMongoSchema,
  },
] = await Promise.all([
  import("./lib/config.js"),
  import("./lib/mongodb.js"),
]);

let app;
let host;
let port;
try {
  // Validate every required setting before opening the HTTP port.
  databaseConfig();
  passwordPepper();
  sessionDays();
  frontendOrigins();
  trustProxySetting();
  host = serverHost();
  port = serverPort();

  console.log("Checking MongoDB Atlas...");
  await ensureMongoSchema();
  let schemaReport = await verifyMongoSchema();
  if (!schemaReport.ok) {
    // Keep first-run setup automatic, and repair missing required validators or indexes.
    await initializeMongoSchema();
    schemaReport = await verifyMongoSchema();
  }
  if (!schemaReport.ok) {
    const error = new Error("MongoDB schema verification failed.");
    error.code = "DATABASE_SCHEMA_INVALID";
    throw error;
  }
  ({ default: app } = await import("./app.js"));
  console.log("MongoDB Atlas is connected and ready.");
} catch (error) {
  const diagnostic = mongoStartupDiagnostic(error);
  console.error(`MedDeck API could not start [${diagnostic.code}]: ${diagnostic.message}`);
  await closeMongoConnection().catch(() => {});
  process.exit(1);
}

const server = app.listen(port, host, () => {
  console.log(`MedDeck API is running at http://127.0.0.1:${port}`);
  if (host !== "127.0.0.1" && host !== "localhost") {
    console.log(`Listening for local-network or hosting traffic on ${host}:${port}.`);
  }
});

server.keepAliveTimeout = 65_000;
server.headersTimeout = 66_000;
server.requestTimeout = 30_000;

server.on("error", (error) => {
  if (error?.code === "EADDRINUSE") {
    console.error(`Port ${port} is already in use. Stop the other server or choose a different PORT.`);
  } else {
    console.error("The MedDeck API could not start.", error?.code || error?.name || "SERVER_ERROR");
  }
  process.exitCode = 1;
  closeMongoConnection()
    .catch(() => {})
    .finally(() => process.exit(1));
});

let shuttingDown = false;
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`${signal} received. Stopping the MedDeck API...`);

  const forceTimer = setTimeout(() => {
    console.error("The API did not stop in time and will now exit.");
    server.closeAllConnections?.();
    process.exit(1);
  }, 10_000);
  forceTimer.unref();

  server.close(async (serverError) => {
    try {
      await closeMongoConnection();
    } catch (databaseError) {
      console.error("MongoDB connection cleanup failed.", databaseError?.code || databaseError?.name || "DATABASE_ERROR");
      process.exitCode = 1;
    } finally {
      clearTimeout(forceTimer);
      if (serverError) process.exitCode = 1;
    }
  });
  server.closeIdleConnections?.();
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
