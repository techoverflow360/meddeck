import { Router } from "express";
import { apiEndpoint, HttpError, sendJson } from "../lib/http.js";
import {
  MONGODB_SCHEMA_VERSION,
  pingMongoDatabase,
  verifyMongoSchema,
} from "../lib/mongodb.js";

export const healthHandler = apiEndpoint(["GET"], async (_request, response) => {
  await pingMongoDatabase();
  const report = await verifyMongoSchema();
  if (!report.ok) {
    throw new HttpError(503, "The database setup is incomplete.", "DATABASE_SCHEMA_NOT_READY");
  }
  sendJson(response, 200, {
    ok: true,
    database: "connected",
    storage: "mongodb-atlas",
    schemaVersion: report.schemaVersion,
    expectedSchemaVersion: MONGODB_SCHEMA_VERSION,
  });
});

const router = Router();
router.all("/", healthHandler);

export default router;
