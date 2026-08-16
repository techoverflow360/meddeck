import { MongoClient, ServerApiVersion } from "mongodb";
import { databaseConfig } from "./config.js";

const GLOBAL_STATE = Symbol.for("meddeck.mongodb.state");
export const MONGODB_SCHEMA_VERSION = 3;

export const COLLECTIONS = Object.freeze({
  users: "app_users",
  sessions: "auth_sessions",
  events: "study_events",
  progress: "question_progress",
  settings: "user_settings",
  syncState: "user_sync_state",
  metadata: "meddeck_metadata",
});

const STRING_ID = { bsonType: "string", minLength: 1, maxLength: 160 };
const EPOCH_NUMBER = { bsonType: ["int", "long", "double"], minimum: 0 };

const COLLECTION_VALIDATORS = Object.freeze({
  [COLLECTIONS.users]: {
    $jsonSchema: {
      bsonType: "object",
      required: ["_id", "username", "usernameNormalized", "passwordHash", "createdAt", "updatedAt"],
      properties: {
        _id: { bsonType: "string", pattern: "^[0-9a-f-]{36}$" },
        username: { bsonType: "string", minLength: 5, maxLength: 32 },
        usernameNormalized: { bsonType: "string", minLength: 5, maxLength: 32 },
        passwordHash: { bsonType: "string", pattern: "^scrypt\\$1\\$" },
        createdAt: { bsonType: "date" },
        updatedAt: { bsonType: "date" },
      },
    },
  },
  [COLLECTIONS.sessions]: {
    $jsonSchema: {
      bsonType: "object",
      required: ["_id", "userId", "createdAt", "lastSeenAt", "expiresAt"],
      properties: {
        _id: { bsonType: "string", pattern: "^[0-9a-f]{64}$" },
        userId: STRING_ID,
        createdAt: { bsonType: "date" },
        lastSeenAt: { bsonType: "date" },
        expiresAt: { bsonType: "date" },
      },
    },
  },
  [COLLECTIONS.events]: {
    $and: [
      {
        $jsonSchema: {
          bsonType: "object",
          required: [
            "userId", "eventId", "deviceId", "deviceSeq", "questionId", "questionRevision",
            "eventType", "payload", "durationSeconds", "contentVersion", "occurredAt",
            "receivedAt", "serverSeq",
          ],
          properties: {
            userId: STRING_ID,
            eventId: { bsonType: "string", minLength: 8, maxLength: 100 },
            deviceId: { bsonType: "string", minLength: 8, maxLength: 100 },
            deviceSeq: { bsonType: ["int", "long", "double"], minimum: 1 },
            questionId: { bsonType: "string", pattern: "^[a-z0-9][a-z0-9-]{2,99}$" },
            questionRevision: { bsonType: ["int", "long", "double"], minimum: 1 },
            eventType: { enum: ["mcq_submitted", "written_revealed", "written_rated", "bookmark_set"] },
            payload: { bsonType: "object" },
            durationSeconds: { bsonType: ["int", "long", "double"], minimum: 0, maximum: 7200 },
            contentVersion: { bsonType: "string", minLength: 1, maxLength: 100 },
            occurredAt: EPOCH_NUMBER,
            receivedAt: { bsonType: "date" },
            serverSeq: { bsonType: ["int", "long", "double"], minimum: 1 },
          },
        },
      },
    ],
  },
  [COLLECTIONS.progress]: {
    $and: [
      {
        $jsonSchema: {
          bsonType: "object",
          required: [
            "_id", "userId", "questionId", "questionRevision", "attemptCount", "correctCount",
            "wrongCount", "writtenRevealed", "saved", "totalSeconds", "lastEventSeq",
          ],
          properties: {
            _id: { bsonType: "string", minLength: 10, maxLength: 220 },
            userId: STRING_ID,
            questionId: { bsonType: "string", pattern: "^[a-z0-9][a-z0-9-]{2,99}$" },
            questionRevision: { bsonType: ["int", "long", "double"], minimum: 1 },
            attemptCount: EPOCH_NUMBER,
            correctCount: EPOCH_NUMBER,
            wrongCount: EPOCH_NUMBER,
            lastSelectedOption: { bsonType: ["string", "null"], enum: ["A", "B", "C", "D", null] },
            lastIsCorrect: { bsonType: ["bool", "null"] },
            writtenRevealed: { bsonType: "bool" },
            selfRating: { bsonType: ["int", "long", "double", "null"], minimum: 0, maximum: 2 },
            saved: { bsonType: "bool" },
            totalSeconds: EPOCH_NUMBER,
            firstActivityAt: { bsonType: ["int", "long", "double", "null"], minimum: 0 },
            lastActivityAt: { bsonType: ["int", "long", "double", "null"], minimum: 0 },
            nextReviewAt: { bsonType: ["int", "long", "double", "null"], minimum: 0 },
            lastEventSeq: EPOCH_NUMBER,
          },
        },
      },
      { $expr: { $eq: [{ $add: ["$correctCount", "$wrongCount"] }, "$attemptCount"] } },
    ],
  },
  [COLLECTIONS.settings]: {
    $jsonSchema: {
      bsonType: "object",
      required: ["_id", "timezone", "settings", "updatedAt"],
      properties: {
        _id: STRING_ID,
        timezone: { bsonType: "string", minLength: 1, maxLength: 100 },
        settings: { bsonType: "object" },
        updatedAt: { bsonType: "date" },
      },
    },
  },
  [COLLECTIONS.syncState]: {
    $jsonSchema: {
      bsonType: "object",
      required: ["_id", "lastServerSeq", "lockVersion", "updatedAt"],
      properties: {
        _id: STRING_ID,
        lastServerSeq: EPOCH_NUMBER,
        lockVersion: EPOCH_NUMBER,
        updatedAt: { bsonType: "date" },
      },
    },
  },
  [COLLECTIONS.metadata]: {
    $jsonSchema: {
      bsonType: "object",
      required: ["_id", "schemaVersion", "updatedAt"],
      properties: {
        _id: { bsonType: "string", minLength: 1, maxLength: 100 },
        schemaVersion: { bsonType: ["int", "long", "double"], minimum: 1 },
        updatedAt: { bsonType: "date" },
      },
    },
  },
});

export const REQUIRED_INDEXES = Object.freeze({
  [COLLECTIONS.users]: [
    { key: { usernameNormalized: 1 }, name: "uq_users_username_normalized", unique: true },
  ],
  [COLLECTIONS.sessions]: [
    { key: { userId: 1 }, name: "ix_sessions_user" },
    { key: { expiresAt: 1 }, name: "ttl_sessions_expires", expireAfterSeconds: 0 },
  ],
  [COLLECTIONS.events]: [
    { key: { userId: 1, eventId: 1 }, name: "uq_events_user_event", unique: true },
    { key: { userId: 1, deviceId: 1, deviceSeq: 1 }, name: "uq_events_user_device_seq", unique: true },
    { key: { userId: 1, serverSeq: 1 }, name: "uq_events_user_server_seq", unique: true },
    { key: { userId: 1, questionId: 1, serverSeq: 1 }, name: "ix_events_user_question_seq" },
    { key: { userId: 1, eventType: 1, occurredAt: 1 }, name: "ix_events_user_activity" },
  ],
  [COLLECTIONS.progress]: [
    { key: { userId: 1, questionId: 1 }, name: "uq_progress_user_question", unique: true },
    { key: { userId: 1, lastActivityAt: -1 }, name: "ix_progress_user_activity" },
    {
      key: { userId: 1, saved: 1, questionId: 1 },
      name: "ix_progress_user_saved",
      partialFilterExpression: { saved: true },
    },
    { key: { userId: 1, nextReviewAt: 1, questionId: 1 }, name: "ix_progress_user_review" },
  ],
  [COLLECTIONS.settings]: [],
  [COLLECTIONS.syncState]: [],
  [COLLECTIONS.metadata]: [],
});

function state() {
  if (!globalThis[GLOBAL_STATE]) {
    globalThis[GLOBAL_STATE] = { client: null, clientPromise: null, schemaReadyPromise: null };
  }
  return globalThis[GLOBAL_STATE];
}

export async function mongoClient() {
  const current = state();
  if (!current.clientPromise) {
    const { uri } = databaseConfig();
    current.client = new MongoClient(uri, {
      appName: "MedDeck",
      serverApi: {
        version: ServerApiVersion.v1,
        strict: true,
        deprecationErrors: true,
      },
      family: 4,
      maxPoolSize: 10,
      minPoolSize: 0,
      maxIdleTimeMS: 60_000,
      serverSelectionTimeoutMS: 10_000,
      connectTimeoutMS: 10_000,
      waitQueueTimeoutMS: 10_000,
      retryWrites: true,
    });
    current.clientPromise = current.client.connect()
      .then(() => current.client)
      .catch((error) => {
        current.clientPromise = null;
        current.client = null;
        throw error;
      });
  }
  return current.clientPromise;
}

export async function mongoDatabase() {
  const client = await mongoClient();
  return client.db(databaseConfig().databaseName);
}

export async function mongoCollections() {
  const database = await ensureMongoSchema();
  return Object.fromEntries(Object.entries(COLLECTIONS).map(([key, name]) => [key, database.collection(name)]));
}

async function createOrUpdateCollection(database, name, validator) {
  const exists = await database.listCollections({ name }, { nameOnly: true }).hasNext();
  if (!exists) {
    try {
      await database.createCollection(name, { validator, validationLevel: "strict", validationAction: "error" });
      return;
    } catch (error) {
      if (error?.code !== 48) throw error;
    }
  }
  await database.command({
    collMod: name,
    validator,
    validationLevel: "strict",
    validationAction: "error",
  });
}

export async function initializeMongoSchema() {
  const database = await mongoDatabase();
  for (const [name, validator] of Object.entries(COLLECTION_VALIDATORS)) {
    await createOrUpdateCollection(database, name, validator);
  }
  for (const [name, indexes] of Object.entries(REQUIRED_INDEXES)) {
    if (indexes.length) await database.collection(name).createIndexes(indexes);
  }
  await database.collection(COLLECTIONS.metadata).updateOne(
    { _id: "schema" },
    { $set: { schemaVersion: MONGODB_SCHEMA_VERSION, updatedAt: new Date() } },
    { upsert: true },
  );
  return database;
}

// The first database operation checks the schema version. A new database is set up
// automatically; an existing current-version database is opened without repeated collMod
// work. The promise resets after a failure so Atlas can recover without a restart.
export async function ensureMongoSchema() {
  const current = state();
  if (!current.schemaReadyPromise) {
    current.schemaReadyPromise = (async () => {
      const database = await mongoDatabase();
      const version = await schemaVersionForDatabase(database);
      return version === MONGODB_SCHEMA_VERSION ? database : initializeMongoSchema();
    })().catch((error) => {
      current.schemaReadyPromise = null;
      throw error;
    });
  }
  return current.schemaReadyPromise;
}

export async function pingMongoDatabase() {
  const database = await mongoDatabase();
  await database.command({ ping: 1 });
  return true;
}

function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

function equalDocuments(left, right) {
  return canonical(left) === canonical(right);
}

function normalizedCollectionOptions(info) {
  const options = info?.options || {};
  return {
    type: info?.type || null,
    validator: options.validator || {},
    validationLevel: options.validationLevel || "strict",
    validationAction: options.validationAction || "error",
  };
}

function expectedCollectionOptions(validator) {
  return {
    type: "collection",
    validator,
    validationLevel: "strict",
    validationAction: "error",
  };
}

function normalizedIndexSpec(spec) {
  return {
    name: spec?.name || null,
    // Compound-index field order is significant, so retain insertion order here.
    key: Object.entries(spec?.key || {}).map(([field, direction]) => [field, Number(direction)]),
    unique: spec?.unique === true,
    sparse: spec?.sparse === true,
    expireAfterSeconds: spec?.expireAfterSeconds === undefined ? null : Number(spec.expireAfterSeconds),
    partialFilterExpression: spec?.partialFilterExpression || null,
    collation: spec?.collation || null,
    hidden: spec?.hidden === true,
    wildcardProjection: spec?.wildcardProjection || null,
  };
}

async function schemaVersionForDatabase(database) {
  const metadata = await database.collection(COLLECTIONS.metadata).findOne(
    { _id: "schema" },
    { projection: { _id: 0, schemaVersion: 1 } },
  );
  const version = Number(metadata?.schemaVersion);
  return Number.isSafeInteger(version) ? version : null;
}

export async function readMongoSchemaVersion() {
  return schemaVersionForDatabase(await mongoDatabase());
}

export async function verifyMongoSchema() {
  const database = await mongoDatabase();
  const collectionInfo = new Map(
    (await database.listCollections({}, { nameOnly: false }).toArray()).map((item) => [item.name, item]),
  );
  const missingCollections = Object.values(COLLECTIONS).filter((name) => !collectionInfo.has(name));
  const mismatchedCollections = [];
  for (const [name, validator] of Object.entries(COLLECTION_VALIDATORS)) {
    const info = collectionInfo.get(name);
    if (!info) continue;
    const expected = expectedCollectionOptions(validator);
    const actual = normalizedCollectionOptions(info);
    if (!equalDocuments(actual, expected)) mismatchedCollections.push(name);
  }

  const missingIndexes = [];
  const mismatchedIndexes = [];
  const unexpectedIndexes = [];
  for (const [name, requirements] of Object.entries(REQUIRED_INDEXES)) {
    if (!collectionInfo.has(name)) continue;
    const indexes = await database.collection(name).listIndexes().toArray();
    const indexesByName = new Map(indexes.map((index) => [index.name, index]));
    const requiredNames = new Set(requirements.map((requirement) => requirement.name));
    for (const requirement of requirements) {
      const identifier = `${name}.${requirement.name}`;
      const actual = indexesByName.get(requirement.name);
      if (!actual) {
        missingIndexes.push(identifier);
      } else if (!equalDocuments(normalizedIndexSpec(actual), normalizedIndexSpec(requirement))) {
        mismatchedIndexes.push(identifier);
      }
    }
    for (const index of indexes) {
      if (index.name !== "_id_" && !requiredNames.has(index.name)) {
        unexpectedIndexes.push(`${name}.${index.name}`);
      }
    }
  }
  const schemaVersion = await readMongoSchemaVersion();
  return {
    ok: missingCollections.length === 0
      && mismatchedCollections.length === 0
      && missingIndexes.length === 0
      && mismatchedIndexes.length === 0
      && unexpectedIndexes.length === 0
      && schemaVersion === MONGODB_SCHEMA_VERSION,
    database: database.databaseName,
    collectionCount: Object.values(COLLECTIONS).length,
    indexCount: Object.values(REQUIRED_INDEXES).reduce((sum, indexes) => sum + indexes.length, 0),
    expectedSchemaVersion: MONGODB_SCHEMA_VERSION,
    schemaVersion,
    missingCollections,
    mismatchedCollections,
    missingIndexes,
    mismatchedIndexes,
    unexpectedIndexes,
  };
}

export async function closeMongoConnection() {
  const current = state();
  if (current.client) await current.client.close();
  current.client = null;
  current.clientPromise = null;
  current.schemaReadyPromise = null;
}
