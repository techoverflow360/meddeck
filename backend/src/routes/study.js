import { Router } from "express";
import { authenticatedUser, publicUser } from "../lib/auth.js";
import { loadCatalogue } from "../lib/catalogue.js";
import { MAX_SYNC_EVENTS, SERVER_MODE } from "../lib/config.js";
import { apiEndpoint, HttpError, readJson, sendJson } from "../lib/http.js";
import { bootstrapProgress, exportProgress, syncEvents, validateEvent } from "../lib/progress.js";

export const bootstrapHandler = apiEndpoint(["GET"], async (request, response) => {
  const user = await authenticatedUser(request, response);
  const catalogue = await loadCatalogue();
  const data = await bootstrapProgress(user.id);
  sendJson(response, 200, {
    schemaVersion: 1,
    serverMode: SERVER_MODE,
    contentVersion: catalogue.contentVersion,
    serverTime: Math.floor(Date.now() / 1000),
    user: publicUser(user),
    ...data,
  });
});

export const syncHandler = apiEndpoint(["POST"], async (request, response) => {
  const user = await authenticatedUser(request, response);
  const body = await readJson(request, 250_000);
  if (!Array.isArray(body.events) || body.events.length > MAX_SYNC_EVENTS) {
    throw new HttpError(400, `Send no more than ${MAX_SYNC_EVENTS} events at once.`, "INVALID_EVENT_BATCH");
  }

  const catalogue = await loadCatalogue();
  if (body.contentVersion && body.contentVersion !== catalogue.contentVersion) {
    throw new HttpError(409, "The question bank has changed. Refresh the page and try again.", "CONTENT_VERSION_MISMATCH");
  }

  const accepted = [];
  const rejected = [];
  const eventIdCounts = new Map();
  const deviceSequenceCounts = new Map();
  for (const event of body.events) {
    if (!event || typeof event !== "object") continue;
    if (typeof event.id === "string") eventIdCounts.set(event.id, (eventIdCounts.get(event.id) || 0) + 1);
    const sequenceKey = `${event.deviceId}\u0000${event.deviceSeq}`;
    deviceSequenceCounts.set(sequenceKey, (deviceSequenceCounts.get(sequenceKey) || 0) + 1);
  }

  for (const event of body.events) {
    const reason = validateEvent(event, catalogue);
    const sequenceKey = event && typeof event === "object"
      ? `${event.deviceId}\u0000${event.deviceSeq}`
      : null;
    if (reason) {
      rejected.push({ id: event?.id || null, reason });
    } else if (eventIdCounts.get(event.id) > 1) {
      rejected.push({ id: event.id, reason: "This event appears twice in the same update." });
    } else if (deviceSequenceCounts.get(sequenceKey) > 1) {
      rejected.push({ id: event.id, reason: "This device update appears twice in the same request." });
    } else {
      accepted.push(event);
    }
  }

  const result = await syncEvents(user.id, accepted, catalogue);
  result.rejected.push(...rejected);
  sendJson(response, 200, result);
}, { sameOrigin: true });

export const exportHandler = apiEndpoint(["GET"], async (request, response) => {
  const user = await authenticatedUser(request, response);
  const catalogue = await loadCatalogue();
  const data = await exportProgress(user.id);
  sendJson(response, 200, {
    ...data,
    accountId: user.id,
    contentVersion: catalogue.contentVersion,
  }, {
    "Content-Disposition": `attachment; filename="meddeck-progress-${new Date().toISOString().slice(0, 10)}.json"`,
  });
});

const router = Router();
router.all("/bootstrap", bootstrapHandler);
router.all("/sync", syncHandler);
router.all("/export", exportHandler);

export default router;
