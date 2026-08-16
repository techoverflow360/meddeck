import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { COLLECTIONS, MONGODB_SCHEMA_VERSION } from "../src/lib/mongodb.js";

const studyRouteSource = await readFile(new URL("../src/routes/study.js", import.meta.url), "utf8");
const frontendStoreSource = await readFile(
  new URL("../../frontend/src/storage/StudyStore.js", import.meta.url),
  "utf8",
);
const backendAppSource = await readFile(new URL("../src/app.js", import.meta.url), "utf8");

test("progress export identifies the account that owns the backup", () => {
  assert.match(
    studyRouteSource,
    /accountId\s*:\s*user\.id/,
    "The authenticated account id must be present in the cloud export response.",
  );
});

test("MongoDB collection names and schema version preserve existing cloud data", () => {
  assert.equal(MONGODB_SCHEMA_VERSION, 3);
  assert.deepEqual(COLLECTIONS, {
    users: "app_users",
    sessions: "auth_sessions",
    events: "study_events",
    progress: "question_progress",
    settings: "user_settings",
    syncState: "user_sync_state",
    metadata: "meddeck_metadata",
  });
});

test("legacy browser progress and API aliases remain migration-compatible", () => {
  assert.match(frontendStoreSource, /const DB_PREFIX = "meddeck-study-v2"/);
  for (const eventType of ["mcq_submitted", "written_revealed", "written_rated", "bookmark_set"]) {
    assert.match(frontendStoreSource, new RegExp(`\\b${eventType}\\b`));
  }
  assert.match(frontendStoreSource, /accountId:\s*this\.accountId/);
  assert.match(frontendStoreSource, /\/api\/study\/bootstrap/);
  assert.match(frontendStoreSource, /\/api\/study\/sync/);
  assert.match(frontendStoreSource, /\/api\/study\/export/);
  assert.match(backendAppSource, /app\.all\("\/api\/bootstrap",\s*bootstrapHandler\)/);
  assert.match(backendAppSource, /app\.all\("\/api\/sync",\s*syncHandler\)/);
  assert.match(backendAppSource, /app\.all\("\/api\/export",\s*exportHandler\)/);
});
