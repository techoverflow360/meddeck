import "dotenv/config";

import dns from "node:dns/promises";

import { databaseConfig, passwordPepper, sessionDays } from "../src/lib/config.js";
import { closeMongoConnection, pingMongoDatabase, readMongoSchemaVersion } from "../src/lib/mongodb.js";
import { mongoStartupDiagnostic, safeMongoErrorDetails } from "../src/lib/mongo-diagnostics.js";

function line(label, value) {
  console.log(`${label}: ${value}`);
}

function safeDetails(error) {
  const details = safeMongoErrorDetails(error);
  if (!details.length) return;
  const rendered = details.map((detail) => Object.entries(detail)
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => `${key}=${value}`)
    .join(", "));
  line("Safe driver details", rendered.join(" | "));
}

console.log("MedDeck MongoDB Atlas diagnostic");
console.log("No connection string, username, password, or pepper will be printed.\n");

let config;
try {
  config = databaseConfig();
  passwordPepper();
  sessionDays();
  line("Configuration", "OK");
  line("Database", config.databaseName);
} catch (error) {
  const diagnostic = mongoStartupDiagnostic(error);
  line("Configuration", `FAILED [${diagnostic.code}]`);
  line("Action", diagnostic.message);
  process.exit(1);
}

if (config.uri.toLowerCase().startsWith("mongodb+srv://")) {
  try {
    const parsed = new URL(config.uri);
    await dns.resolveSrv(`_mongodb._tcp.${parsed.hostname}`);
    line("Atlas SRV DNS", "OK");
  } catch (error) {
    const diagnostic = mongoStartupDiagnostic(error);
    line("Atlas SRV DNS", `FAILED [${diagnostic.code}]`);
    safeDetails(error);
    line("Action", diagnostic.message);
    process.exitCode = 1;
  }
}

if (!process.exitCode) {
  try {
    await pingMongoDatabase();
    line("Atlas connection", "OK");
  } catch (error) {
    const diagnostic = mongoStartupDiagnostic(error);
    line("Atlas connection", `FAILED [${diagnostic.code}]`);
    safeDetails(error);
    line("Action", diagnostic.message);
    process.exitCode = 1;
  }
}

if (!process.exitCode) {
  try {
    const schemaVersion = await readMongoSchemaVersion();
    line("MedDeck schema", schemaVersion === null ? "not initialized; npm start will prepare it" : `version ${schemaVersion}`);
  } catch (error) {
    const diagnostic = mongoStartupDiagnostic(error);
    line("MedDeck schema read", `FAILED [${diagnostic.code}]`);
    safeDetails(error);
    line("Action", diagnostic.message);
    process.exitCode = 1;
  }
}

await closeMongoConnection().catch(() => {});

if (!process.exitCode) console.log("\nAtlas is reachable. You can run npm start.");
