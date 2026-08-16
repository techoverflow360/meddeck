import { ensureMongoSchema, mongoClient, mongoCollections } from "./mongodb.js";

const EVENT_TYPES = new Set(["mcq_submitted", "written_revealed", "written_rated", "bookmark_set"]);
const MAX_EXPORTED_ROWS = 250_000;
const TRANSACTION_OPTIONS = {
  readPreference: "primary",
  readConcern: { level: "snapshot" },
  writeConcern: { w: "majority" },
  maxCommitTimeMS: 10_000,
};

function toSafeInteger(value) {
  const number = Number(value);
  return Number.isSafeInteger(number) ? number : 0;
}

export function progressRow(row) {
  return {
    questionId: row.questionId,
    questionRevision: toSafeInteger(row.questionRevision),
    attemptCount: toSafeInteger(row.attemptCount),
    correctCount: toSafeInteger(row.correctCount),
    wrongCount: toSafeInteger(row.wrongCount),
    lastSelectedOption: row.lastSelectedOption ?? null,
    lastIsCorrect: row.lastIsCorrect === null || row.lastIsCorrect === undefined ? null : Boolean(row.lastIsCorrect),
    writtenRevealed: Boolean(row.writtenRevealed),
    selfRating: row.selfRating === null || row.selfRating === undefined ? null : toSafeInteger(row.selfRating),
    saved: Boolean(row.saved),
    totalSeconds: toSafeInteger(row.totalSeconds),
    firstActivityAt: row.firstActivityAt === null || row.firstActivityAt === undefined ? null : toSafeInteger(row.firstActivityAt),
    lastActivityAt: row.lastActivityAt === null || row.lastActivityAt === undefined ? null : toSafeInteger(row.lastActivityAt),
    nextReviewAt: row.nextReviewAt === null || row.nextReviewAt === undefined ? null : toSafeInteger(row.nextReviewAt),
    lastEventSeq: toSafeInteger(row.lastEventSeq),
  };
}

export function validateEvent(event, catalogue) {
  if (!event || typeof event !== "object" || Array.isArray(event)) return "Event must be an object.";
  if (typeof event.id !== "string" || event.id.length < 8 || event.id.length > 100) return "Invalid event id.";
  if (typeof event.deviceId !== "string" || event.deviceId.length < 8 || event.deviceId.length > 100) return "Invalid device id.";
  if (!Number.isSafeInteger(event.deviceSeq) || event.deviceSeq < 1) return "Invalid device sequence.";
  if (typeof event.questionId !== "string" || !/^[a-z0-9][a-z0-9-]{2,99}$/.test(event.questionId)) return "Invalid question id.";
  if (!Number.isSafeInteger(event.questionRevision) || event.questionRevision < 1) return "Invalid question revision.";
  if (!EVENT_TYPES.has(event.type)) return "Invalid event type.";
  if (event.contentVersion !== catalogue.contentVersion) return "Question catalogue version mismatch.";
  const now = Math.floor(Date.now() / 1000);
  if (!Number.isSafeInteger(event.occurredAt) || event.occurredAt < 1577836800 || event.occurredAt > now + 600) return "Invalid event time.";
  if (!Number.isSafeInteger(event.durationSeconds) || event.durationSeconds < 0 || event.durationSeconds > 7200) return "Invalid duration.";
  if (!event.payload || typeof event.payload !== "object" || Array.isArray(event.payload)) return "Invalid payload.";
  if (JSON.stringify(event.payload).length > 1000) return "Payload is too large.";

  const question = catalogue.questions.get(event.questionId);
  if (!question) return "Question is not in this catalogue.";
  if (event.questionRevision !== question.revision) return "Question revision mismatch.";
  if (event.type === "mcq_submitted" && question.type !== "mcq") return "This is not an MCQ.";
  if (["written_revealed", "written_rated"].includes(event.type) && question.type !== "written") return "This is not a written question.";
  if (event.type === "mcq_submitted" && !/^[A-D]$/.test(event.payload.selectedOptionId || "")) return "Invalid selected option.";
  if (event.type === "written_rated" && ![0, 1, 2].includes(event.payload.rating)) return "Invalid written rating.";
  if (event.type === "bookmark_set" && typeof event.payload.saved !== "boolean") return "Invalid bookmark state.";
  return null;
}

function canonicalEvent(event, catalogue) {
  let payload = {};
  if (event.type === "mcq_submitted") {
    const selectedOptionId = event.payload.selectedOptionId;
    payload = {
      selectedOptionId,
      isCorrect: selectedOptionId === catalogue.questions.get(event.questionId).answer,
    };
  } else if (event.type === "written_rated") {
    payload = { rating: event.payload.rating };
  } else if (event.type === "bookmark_set") {
    payload = { saved: event.payload.saved };
  }
  return {
    id: event.id,
    deviceId: event.deviceId,
    deviceSeq: event.deviceSeq,
    questionId: event.questionId,
    questionRevision: event.questionRevision,
    type: event.type,
    payload,
    durationSeconds: event.durationSeconds,
    contentVersion: event.contentVersion,
    occurredAt: event.occurredAt,
  };
}

function samePayload(left, right, type) {
  if (type === "mcq_submitted") {
    return left?.selectedOptionId === right?.selectedOptionId && Boolean(left?.isCorrect) === Boolean(right?.isCorrect);
  }
  if (type === "written_rated") return left?.rating === right?.rating;
  if (type === "bookmark_set") return left?.saved === right?.saved;
  return Object.keys(left || {}).length === 0 && Object.keys(right || {}).length === 0;
}

function sameStoredEvent(stored, event) {
  return stored.eventId === event.id
    && stored.deviceId === event.deviceId
    && toSafeInteger(stored.deviceSeq) === event.deviceSeq
    && stored.questionId === event.questionId
    && toSafeInteger(stored.questionRevision) === event.questionRevision
    && stored.eventType === event.type
    && samePayload(stored.payload, event.payload, event.type)
    && toSafeInteger(stored.durationSeconds) === event.durationSeconds
    && stored.contentVersion === event.contentVersion
    && toSafeInteger(stored.occurredAt) === event.occurredAt;
}

function blankProgress(userId, questionId) {
  return {
    _id: `${userId}:${questionId}`,
    userId,
    questionId,
    questionRevision: 1,
    attemptCount: 0,
    correctCount: 0,
    wrongCount: 0,
    lastSelectedOption: null,
    lastIsCorrect: null,
    writtenRevealed: false,
    selfRating: null,
    saved: false,
    totalSeconds: 0,
    firstActivityAt: null,
    lastActivityAt: null,
    nextReviewAt: null,
    lastEventSeq: 0,
  };
}

function applyEvent(state, event) {
  const occurredAt = toSafeInteger(event.occurredAt);
  state.questionRevision = toSafeInteger(event.questionRevision);
  state.firstActivityAt = state.firstActivityAt === null ? occurredAt : Math.min(state.firstActivityAt, occurredAt);
  state.lastActivityAt = state.lastActivityAt === null ? occurredAt : Math.max(state.lastActivityAt, occurredAt);
  state.totalSeconds += toSafeInteger(event.durationSeconds);
  state.lastEventSeq = Math.max(state.lastEventSeq, toSafeInteger(event.serverSeq));

  if (event.eventType === "mcq_submitted") {
    state.attemptCount += 1;
    state.lastSelectedOption = event.payload.selectedOptionId;
    state.lastIsCorrect = Boolean(event.payload.isCorrect);
    if (state.lastIsCorrect) state.correctCount += 1;
    else state.wrongCount += 1;
    state.nextReviewAt = occurredAt + (state.lastIsCorrect ? (state.correctCount >= 2 ? 7 : 3) : 1) * 86400;
  } else if (event.eventType === "written_revealed") {
    state.writtenRevealed = true;
    state.nextReviewAt = occurredAt + 86400;
  } else if (event.eventType === "written_rated") {
    state.writtenRevealed = true;
    state.selfRating = toSafeInteger(event.payload.rating);
    state.nextReviewAt = occurredAt + [1, 3, 7][state.selfRating] * 86400;
  } else if (event.eventType === "bookmark_set") {
    state.saved = Boolean(event.payload.saved);
  }
}

async function rebuildQuestionProgress(collections, userId, questionId, session) {
  const storedEvents = await collections.events
    .find({ userId, questionId }, { session })
    .sort({ serverSeq: 1 })
    .toArray();
  const state = blankProgress(userId, questionId);
  for (const event of storedEvents) applyEvent(state, event);
  await collections.progress.replaceOne(
    { _id: state._id },
    state,
    { upsert: true, session },
  );
  return state;
}

async function transactionAttempt(client, userId, canonical) {
  return client.withSession((session) => session.withTransaction(async () => {
    const collections = await mongoCollections();
    const acknowledgedEventIds = [];
    const rejected = [];
    const affectedQuestionIds = new Set();
    const now = new Date();

    await collections.syncState.updateOne(
      { _id: userId },
      {
        $setOnInsert: { lastServerSeq: 0 },
        $inc: { lockVersion: 1 },
        $set: { updatedAt: now },
      },
      { upsert: true, session },
    );

    for (const event of canonical) {
      const existingById = await collections.events.findOne(
        { userId, eventId: event.id },
        { session },
      );
      if (existingById) {
        if (sameStoredEvent(existingById, event)) {
          acknowledgedEventIds.push(event.id);
          affectedQuestionIds.add(event.questionId);
        } else {
          rejected.push({ id: event.id, reason: "Event id collision." });
        }
        continue;
      }

      const existingByDeviceSequence = await collections.events.findOne(
        { userId, deviceId: event.deviceId, deviceSeq: event.deviceSeq },
        { session },
      );
      if (existingByDeviceSequence) {
        rejected.push({ id: event.id, reason: "Device sequence conflict." });
        continue;
      }

      const sequenceState = await collections.syncState.findOneAndUpdate(
        { _id: userId },
        { $inc: { lastServerSeq: 1 }, $set: { updatedAt: now } },
        { returnDocument: "after", session },
      );
      const serverSeq = toSafeInteger(sequenceState?.lastServerSeq);
      if (serverSeq < 1) throw new Error("MongoDB did not allocate a valid study-event sequence.");

      await collections.events.insertOne({
        userId,
        eventId: event.id,
        deviceId: event.deviceId,
        deviceSeq: event.deviceSeq,
        questionId: event.questionId,
        questionRevision: event.questionRevision,
        eventType: event.type,
        payload: event.payload,
        durationSeconds: event.durationSeconds,
        contentVersion: event.contentVersion,
        occurredAt: event.occurredAt,
        receivedAt: now,
        serverSeq,
      }, { session });
      acknowledgedEventIds.push(event.id);
      affectedQuestionIds.add(event.questionId);
    }

    for (const questionId of [...affectedQuestionIds].sort()) {
      await rebuildQuestionProgress(collections, userId, questionId, session);
    }

    const sequenceState = await collections.syncState.findOne({ _id: userId }, { session });
    return {
      acknowledgedEventIds,
      rejected,
      affectedQuestionIds: [...affectedQuestionIds],
      serverSeq: toSafeInteger(sequenceState?.lastServerSeq),
    };
  }, TRANSACTION_OPTIONS));
}

async function progressForQuestions(userId, questionIds) {
  if (!questionIds.length) return [];
  const { progress } = await mongoCollections();
  const rows = await progress.find({ userId, questionId: { $in: questionIds } }).sort({ questionId: 1 }).toArray();
  return rows.map(progressRow);
}

export async function syncEvents(userId, events, catalogue) {
  await ensureMongoSchema();
  const canonical = events.map((event) => canonicalEvent(event, catalogue));
  const { syncState } = await mongoCollections();
  if (!canonical.length) {
    const current = await syncState.findOne({ _id: userId });
    return {
      acknowledgedEventIds: [],
      rejected: [],
      changedProgress: [],
      serverSeq: toSafeInteger(current?.lastServerSeq),
    };
  }

  const client = await mongoClient();
  let outcome;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      outcome = await transactionAttempt(client, userId, canonical);
      break;
    } catch (error) {
      if (error?.code !== 11000 || attempt === 2) throw error;
    }
  }
  if (!outcome) throw new Error("MongoDB did not return a sync result.");

  const changedProgress = await progressForQuestions(userId, outcome.affectedQuestionIds);
  const current = await syncState.findOne({ _id: userId });
  return {
    acknowledgedEventIds: outcome.acknowledgedEventIds,
    rejected: outcome.rejected,
    changedProgress,
    serverSeq: toSafeInteger(current?.lastServerSeq ?? outcome.serverSeq),
  };
}

function indiaDay(epochSeconds) {
  return new Date((toSafeInteger(epochSeconds) + 19_800) * 1000).toISOString().slice(0, 10);
}

function activityRows(events) {
  const days = new Map();
  for (const event of events) {
    const day = indiaDay(event.occurredAt);
    const record = days.get(day) || { day, count: 0, correct: 0 };
    record.count += 1;
    if (event.eventType === "mcq_submitted" && event.payload?.isCorrect === true) record.correct += 1;
    days.set(day, record);
  }
  return [...days.values()].sort((left, right) => left.day.localeCompare(right.day));
}

export async function bootstrapProgress(userId) {
  await ensureMongoSchema();
  const since = Math.floor(Date.now() / 1000) - 35 * 86400;
  const { progress, events, syncState } = await mongoCollections();
  const [progressRows, activity, sequence] = await Promise.all([
    progress.find({ userId }).sort({ lastActivityAt: -1 }).toArray(),
    events.find(
      { userId, eventType: { $in: ["mcq_submitted", "written_revealed"] }, occurredAt: { $gte: since } },
      { projection: { eventType: 1, payload: 1, occurredAt: 1 } },
    ).sort({ occurredAt: 1 }).toArray(),
    syncState.findOne({ _id: userId }),
  ]);
  return {
    progress: progressRows.map(progressRow),
    dailyActivity: activityRows(activity),
    serverSeq: toSafeInteger(sequence?.lastServerSeq),
  };
}

function exportedEvent(row) {
  return {
    id: row.eventId,
    deviceId: row.deviceId,
    deviceSeq: toSafeInteger(row.deviceSeq),
    questionId: row.questionId,
    questionRevision: toSafeInteger(row.questionRevision),
    type: row.eventType,
    payload: row.payload,
    durationSeconds: toSafeInteger(row.durationSeconds),
    contentVersion: row.contentVersion,
    occurredAt: toSafeInteger(row.occurredAt),
    receivedAt: Math.floor(row.receivedAt.getTime() / 1000),
    serverSeq: toSafeInteger(row.serverSeq),
  };
}

export async function exportProgress(userId) {
  await ensureMongoSchema();
  const { events, progress, settings } = await mongoCollections();
  const [eventRows, progressRows, userSettings] = await Promise.all([
    events.find({ userId }).sort({ serverSeq: 1 }).limit(MAX_EXPORTED_ROWS + 1).toArray(),
    progress.find({ userId }).sort({ questionId: 1 }).limit(MAX_EXPORTED_ROWS + 1).toArray(),
    settings.findOne({ _id: userId }),
  ]);
  if (eventRows.length > MAX_EXPORTED_ROWS || progressRows.length > MAX_EXPORTED_ROWS) {
    throw new Error("The progress history is too large to export safely.");
  }
  return {
    schemaVersion: 1,
    exportedAt: Math.floor(Date.now() / 1000),
    events: eventRows.map(exportedEvent),
    progress: progressRows.map(progressRow),
    settings: userSettings
      ? { timezone: userSettings.timezone, settings: userSettings.settings, updated_at: userSettings.updatedAt.toISOString() }
      : null,
  };
}
