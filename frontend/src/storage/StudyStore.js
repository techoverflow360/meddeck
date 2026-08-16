import { apiFetch } from "../api/client.js";

const DB_PREFIX = "meddeck-study-v2";
const DB_VERSION = 1;
const EVENT_STORE = "events";
const PROGRESS_STORE = "progress";
const META_STORE = "meta";
const EVENT_TYPES = new Set(["mcq_submitted", "written_revealed", "written_rated", "bookmark_set"]);
// IDs are catalogue-owned and must stay stable once published. Do not couple
// progress storage to a fixed list of subjects so newly added subjects work.
const QUESTION_ID_PATTERN = /^[a-z0-9][a-z0-9-]{2,99}$/;

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function transactionDone(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error || new Error("Storage transaction was cancelled."));
  });
}

function openDatabase(databaseName) {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(EVENT_STORE)) {
        const events = db.createObjectStore(EVENT_STORE, { keyPath: "id" });
        events.createIndex("status", "status", { unique: false });
        events.createIndex("occurredAt", "occurredAt", { unique: false });
      }
      if (!db.objectStoreNames.contains(PROGRESS_STORE)) {
        const progress = db.createObjectStore(PROGRESS_STORE, { keyPath: "questionId" });
        progress.createIndex("lastActivityAt", "lastActivityAt", { unique: false });
      }
      if (!db.objectStoreNames.contains(META_STORE)) {
        db.createObjectStore(META_STORE, { keyPath: "key" });
      }
    };
    request.onsuccess = () => {
      request.result.onversionchange = () => request.result.close();
      resolve(request.result);
    };
    request.onerror = () => reject(request.error);
  });
}

function emptyProgress(questionId) {
  return {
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

function applyEventToProgress(source, event) {
  const state = { ...emptyProgress(event.questionId), ...(source || {}) };
  const occurredAt = event.occurredAt;
  state.questionRevision = event.questionRevision || 1;
  state.firstActivityAt ??= occurredAt;
  state.lastActivityAt = Math.max(state.lastActivityAt || 0, occurredAt);
  state.totalSeconds = Number(state.totalSeconds || 0) + Number(event.durationSeconds || 0);
  if (event.serverSeq) state.lastEventSeq = Math.max(state.lastEventSeq || 0, event.serverSeq);

  if (event.type === "mcq_submitted") {
    state.attemptCount += 1;
    state.lastSelectedOption = event.payload.selectedOptionId;
    state.lastIsCorrect = event.payload.isCorrect === true || event.payload.isCorrect === 1;
    if (state.lastIsCorrect) state.correctCount += 1;
    else state.wrongCount += 1;
    state.nextReviewAt = occurredAt + (state.lastIsCorrect ? (state.correctCount >= 2 ? 7 : 3) : 1) * 86400;
  } else if (event.type === "written_revealed") {
    state.writtenRevealed = true;
    state.nextReviewAt = occurredAt + 86400;
  } else if (event.type === "written_rated") {
    state.writtenRevealed = true;
    state.selfRating = event.payload.rating;
    state.nextReviewAt = occurredAt + [1, 3, 7][event.payload.rating] * 86400;
  } else if (event.type === "bookmark_set") {
    state.saved = Boolean(event.payload.saved);
  }
  return state;
}

function pendingEventOrder(left, right) {
  if (left.deviceId === right.deviceId) {
    return (left.deviceSeq - right.deviceSeq) || left.id.localeCompare(right.id);
  }
  return (left.occurredAt - right.occurredAt)
    || left.deviceId.localeCompare(right.deviceId)
    || left.id.localeCompare(right.id);
}

function projectionEventOrder(left, right) {
  const leftSynced = Number.isSafeInteger(left.serverSeq) && left.serverSeq > 0;
  const rightSynced = Number.isSafeInteger(right.serverSeq) && right.serverSeq > 0;
  if (leftSynced && rightSynced) return left.serverSeq - right.serverSeq;
  if (leftSynced !== rightSynced) return leftSynced ? -1 : 1;
  return pendingEventOrder(left, right);
}

function rebuildLocalProgress(events) {
  const states = new Map();
  for (const event of [...events].filter((item) => item.status !== "rejected").sort(projectionEventOrder)) {
    const state = states.get(event.questionId) || emptyProgress(event.questionId);
    states.set(event.questionId, applyEventToProgress(state, event));
  }
  return states;
}

function normalizedRecordPayload(question, type, payload) {
  if (!question || typeof question.id !== "string" || !QUESTION_ID_PATTERN.test(question.id)) {
    throw new Error("This question cannot be saved.");
  }
  if (!EVENT_TYPES.has(type)) throw new Error("Unknown study action.");
  if (type === "mcq_submitted") {
    if (question.type !== "mcq" || !/^[A-D]$/.test(payload?.selectedOptionId || "") || !/^[A-D]$/.test(question.answer || "")) {
      throw new Error("Choose a valid MCQ option.");
    }
    return {
      selectedOptionId: payload.selectedOptionId,
      isCorrect: payload.selectedOptionId === question.answer,
    };
  }
  if (["written_revealed", "written_rated"].includes(type) && question.type !== "written") {
    throw new Error("This action belongs to a written question.");
  }
  if (type === "written_rated") {
    if (![0, 1, 2].includes(payload?.rating)) throw new Error("Choose a valid confidence rating.");
    return { rating: payload.rating };
  }
  if (type === "bookmark_set") {
    if (typeof payload?.saved !== "boolean") throw new Error("Invalid saved-question state.");
    return { saved: payload.saved };
  }
  return {};
}

function sanitizedImportedEvent(raw, contentVersion) {
  if (!raw || typeof raw !== "object"
    || raw.status === "rejected"
    || typeof raw.id !== "string" || raw.id.length < 8 || raw.id.length > 100
    || typeof raw.deviceId !== "string" || raw.deviceId.length < 8 || raw.deviceId.length > 100
    || !Number.isSafeInteger(raw.deviceSeq) || raw.deviceSeq < 1
    || typeof raw.questionId !== "string" || !QUESTION_ID_PATTERN.test(raw.questionId)
    || raw.questionRevision !== 1
    || !EVENT_TYPES.has(raw.type)
    || !Number.isSafeInteger(raw.occurredAt) || raw.occurredAt < 1577836800
    || !Number.isSafeInteger(raw.durationSeconds) || raw.durationSeconds < 0 || raw.durationSeconds > 7200
    || !raw.payload || typeof raw.payload !== "object" || Array.isArray(raw.payload)) {
    return null;
  }

  let payload;
  if (raw.type === "mcq_submitted") {
    if (!/^[A-D]$/.test(raw.payload.selectedOptionId || "") || ![true, false, 0, 1].includes(raw.payload.isCorrect)) return null;
    payload = { selectedOptionId: raw.payload.selectedOptionId, isCorrect: raw.payload.isCorrect === true || raw.payload.isCorrect === 1 };
  } else if (raw.type === "written_rated") {
    if (![0, 1, 2].includes(raw.payload.rating)) return null;
    payload = { rating: raw.payload.rating };
  } else if (raw.type === "bookmark_set") {
    if (typeof raw.payload.saved !== "boolean") return null;
    payload = { saved: raw.payload.saved };
  } else {
    payload = {};
  }

  return {
    id: raw.id,
    deviceId: raw.deviceId,
    deviceSeq: raw.deviceSeq,
    questionId: raw.questionId,
    questionRevision: 1,
    type: raw.type,
    payload,
    durationSeconds: raw.durationSeconds,
    contentVersion,
    occurredAt: raw.occurredAt,
    status: "pending",
  };
}

function sameEventContent(left, right) {
  return left.id === right.id
    && left.deviceId === right.deviceId
    && left.deviceSeq === right.deviceSeq
    && left.questionId === right.questionId
    && left.questionRevision === right.questionRevision
    && left.type === right.type
    && JSON.stringify(left.payload) === JSON.stringify(right.payload)
    && left.durationSeconds === right.durationSeconds
    && left.contentVersion === right.contentVersion
    && left.occurredAt === right.occurredAt;
}

function sanitizedProgress(raw) {
  if (!raw || typeof raw !== "object" || typeof raw.questionId !== "string" || !QUESTION_ID_PATTERN.test(raw.questionId)) return null;
  const integers = [raw.attemptCount, raw.correctCount, raw.wrongCount, raw.totalSeconds, raw.lastEventSeq];
  if (!integers.every((value) => Number.isSafeInteger(value) && value >= 0)
    || raw.correctCount + raw.wrongCount !== raw.attemptCount
    || raw.questionRevision !== 1
    || ![null, "A", "B", "C", "D"].includes(raw.lastSelectedOption)
    || ![null, true, false].includes(raw.lastIsCorrect)
    || typeof raw.writtenRevealed !== "boolean"
    || ![null, 0, 1, 2].includes(raw.selfRating)
    || typeof raw.saved !== "boolean") return null;
  const timestamps = [raw.firstActivityAt, raw.lastActivityAt, raw.nextReviewAt];
  if (!timestamps.every((value) => value === null || (Number.isSafeInteger(value) && value >= 1577836800))) return null;
  return {
    questionId: raw.questionId,
    questionRevision: 1,
    attemptCount: raw.attemptCount,
    correctCount: raw.correctCount,
    wrongCount: raw.wrongCount,
    lastSelectedOption: raw.lastSelectedOption,
    lastIsCorrect: raw.lastIsCorrect,
    writtenRevealed: raw.writtenRevealed,
    selfRating: raw.selfRating,
    saved: raw.saved,
    totalSeconds: raw.totalSeconds,
    firstActivityAt: raw.firstActivityAt,
    lastActivityAt: raw.lastActivityAt,
    nextReviewAt: raw.nextReviewAt,
    lastEventSeq: raw.lastEventSeq,
  };
}

export class StudyStore extends EventTarget {
  constructor(contentVersion, accountId) {
    super();
    if (typeof accountId !== "string" || accountId.length < 8 || accountId.length > 128) {
      throw new Error("A signed-in account is required before study storage can start.");
    }
    const accountScope = accountId.replace(/[^a-zA-Z0-9_-]/g, "-").slice(0, 128);
    this.contentVersion = contentVersion;
    this.accountId = accountId;
    this.databaseName = `${DB_PREFIX}-${accountScope}`;
    this.db = null;
    this.deviceId = null;
    this.deviceSeq = 0;
    this.progress = new Map();
    this.events = new Map();
    this.dailyActivity = [];
    this.user = null;
    this.serverMode = "unknown";
    this.serverSeq = 0;
    this.syncPromise = null;
    this.syncRequested = false;
    this.syncState = "preparing";
    this.syncMessage = "Preparing study progress…";
    this.channel = "BroadcastChannel" in window ? new BroadcastChannel(`meddeck-progress-${accountScope}`) : null;
    this.handleChannelMessage = () => void this.refreshFromDisk().then(() => {
      this.syncRequested = true;
      return this.sync();
    }).catch(() => {});
    this.handleOnline = () => {
      this.syncRequested = true;
      void this.sync();
    };
    this.handleFocus = () => {
      this.syncRequested = true;
      void this.sync();
    };
    this.channel?.addEventListener("message", this.handleChannelMessage);
    window.addEventListener("online", this.handleOnline);
    window.addEventListener("focus", this.handleFocus);
  }

  async init() {
    this.db = await openDatabase(this.databaseName);
    const transaction = this.db.transaction([META_STORE, EVENT_STORE, PROGRESS_STORE], "readonly");
    const meta = transaction.objectStore(META_STORE);
    const [deviceRecord, sequenceRecord, events, progress] = await Promise.all([
      requestResult(meta.get("deviceId")),
      requestResult(meta.get("deviceSeq")),
      requestResult(transaction.objectStore(EVENT_STORE).getAll()),
      requestResult(transaction.objectStore(PROGRESS_STORE).getAll()),
    ]);
    await transactionDone(transaction);
    this.deviceId = deviceRecord?.value || crypto.randomUUID();
    this.deviceSeq = Number.isSafeInteger(sequenceRecord?.value) && sequenceRecord.value >= 0 ? sequenceRecord.value : 0;
    this.events = new Map(events.map((event) => [event.id, event]));
    this.progress = new Map(progress.map((item) => [item.questionId, item]));

    if (!deviceRecord) await this.setMeta("deviceId", this.deviceId);
    if (!sequenceRecord) await this.setMeta("deviceSeq", this.deviceSeq);
    if (navigator.storage?.persist) {
      try {
        const persistent = await navigator.storage.persist();
        await this.setMeta("persistentStorage", persistent);
      } catch {
        await this.setMeta("persistentStorage", false);
      }
    }
    this.emitChange();
    await this.sync();
  }

  async setMeta(key, value) {
    const transaction = this.db.transaction(META_STORE, "readwrite");
    transaction.objectStore(META_STORE).put({ key, value });
    await transactionDone(transaction);
  }

  async getMeta(key) {
    const transaction = this.db.transaction(META_STORE, "readonly");
    const result = await requestResult(transaction.objectStore(META_STORE).get(key));
    await transactionDone(transaction);
    return result?.value;
  }

  getProgress(questionId) {
    return this.progress.get(questionId) || emptyProgress(questionId);
  }

  allProgress() {
    return [...this.progress.values()];
  }

  allEvents() {
    return [...this.events.values()];
  }

  async record(question, type, payload = {}, durationSeconds = 0) {
    const normalizedPayload = normalizedRecordPayload(question, type, payload);
    const transaction = this.db.transaction([META_STORE, EVENT_STORE, PROGRESS_STORE], "readwrite");
    const metaStore = transaction.objectStore(META_STORE);
    const eventStore = transaction.objectStore(EVENT_STORE);
    const progressStore = transaction.objectStore(PROGRESS_STORE);
    const currentSequence = await requestResult(metaStore.get("deviceSeq"));
    const deviceSeq = Number(currentSequence?.value || this.deviceSeq) + 1;
    if (!Number.isSafeInteger(deviceSeq)) {
      transaction.abort();
      throw new Error("This device's study sequence is invalid. Export a backup before continuing.");
    }
    const occurredAt = Math.floor(Date.now() / 1000);
    const measuredDuration = Number.isFinite(Number(durationSeconds)) ? Math.round(Number(durationSeconds)) : 0;
    const event = {
      id: crypto.randomUUID(),
      deviceId: this.deviceId,
      deviceSeq,
      questionId: question.id,
      questionRevision: 1,
      type,
      payload: normalizedPayload,
      durationSeconds: Math.max(0, Math.min(7200, measuredDuration)),
      contentVersion: this.contentVersion,
      occurredAt,
      status: "pending",
    };
    const currentProgress = await requestResult(progressStore.get(question.id));
    const nextProgress = applyEventToProgress(currentProgress, event);
    eventStore.put(event);
    progressStore.put(nextProgress);
    metaStore.put({ key: "deviceSeq", value: deviceSeq });
    await transactionDone(transaction);

    this.deviceSeq = deviceSeq;
    this.events.set(event.id, event);
    this.progress.set(question.id, nextProgress);
    this.emitChange();
    this.channel?.postMessage({ type: "progress-changed" });
    this.syncRequested = true;
    void this.sync();
    return nextProgress;
  }

  pendingEvents() {
    return [...this.events.values()]
      .filter((event) => event.status === "pending")
      .sort(pendingEventOrder);
  }

  async bootstrapFromServer() {
    const response = await apiFetch("/api/study/bootstrap");
    if (response.status === 401) throw Object.assign(new Error("Sign in to sync study progress."), { code: "AUTH" });
    if (!response.ok) throw new Error("Study progress is temporarily unavailable.");
    const data = await response.json();
    if (data.contentVersion !== this.contentVersion) throw new Error("Question catalogue versions do not match.");
    if (!data.user?.id || data.user.id !== this.accountId) {
      throw Object.assign(new Error("The signed-in account changed. Sign in again to continue."), { code: "AUTH" });
    }
    this.user = data.user;
    this.serverMode = data.serverMode || "private-cloud";
    this.serverSeq = data.serverSeq || 0;
    this.dailyActivity = data.dailyActivity || [];

    const serverMap = new Map((data.progress || []).map((item) => [item.questionId, item]));
    const transaction = this.db.transaction([EVENT_STORE, PROGRESS_STORE], "readwrite");
    const eventStore = transaction.objectStore(EVENT_STORE);
    const progressStore = transaction.objectStore(PROGRESS_STORE);
    const [diskEvents, diskProgress] = await Promise.all([
      requestResult(eventStore.getAll()),
      requestResult(progressStore.getAll()),
    ]);
    const localMap = new Map(diskProgress.map((item) => [item.questionId, item]));
    const localEvents = diskEvents.filter((event) => event.status !== "rejected");
    const eventsByQuestion = new Map();
    for (const event of localEvents) {
      const list = eventsByQuestion.get(event.questionId) || [];
      list.push(event);
      eventsByQuestion.set(event.questionId, list);
    }
    const merged = new Map();
    const allQuestionIds = new Set([...serverMap.keys(), ...localMap.keys(), ...eventsByQuestion.keys()]);
    for (const questionId of allQuestionIds) {
      const questionEvents = (eventsByQuestion.get(questionId) || []).sort(projectionEventOrder);
      if (serverMap.has(questionId)) {
        let state = { ...serverMap.get(questionId) };
        for (const event of questionEvents.filter((item) => item.status === "pending").sort(pendingEventOrder)) {
          state = applyEventToProgress(state, event);
        }
        merged.set(questionId, state);
      } else if (questionEvents.length) {
        let state = emptyProgress(questionId);
        for (const event of questionEvents) state = applyEventToProgress(state, event);
        merged.set(questionId, state);

        // A missing projection can follow an interrupted server write. Resending a
        // previously acknowledged event is safe and lets the server rebuild it.
        for (const event of questionEvents) {
          if (event.status === "synced") {
            event.status = "pending";
            eventStore.put(event);
          }
        }
      } else if (localMap.has(questionId)) {
        // Preserve legacy snapshot-only data. Current backups always include events.
        merged.set(questionId, { ...localMap.get(questionId) });
      }
    }
    progressStore.clear();
    for (const item of merged.values()) progressStore.put(item);
    await transactionDone(transaction);
    this.events = new Map(diskEvents.map((event) => [event.id, event]));
    this.progress = merged;
  }

  async sync() {
    if (!this.db) return;
    if (this.syncPromise) return this.syncPromise;
    if (!navigator.onLine) {
      this.setSyncState("offline", "Offline — progress saved on this device");
      return;
    }
    this.syncRequested = false;
    const run = async () => {
      this.setSyncState("syncing", "Saving…");
      let rejectedCount = 0;
      try {
        await this.bootstrapFromServer();
        let pending = this.pendingEvents();
        while (pending.length) {
          const batch = pending.slice(0, 100);
          const response = await apiFetch("/api/study/sync", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ schemaVersion: 1, contentVersion: this.contentVersion, events: batch }),
          });
          if (!response.ok) throw new Error("Cloud sync could not complete.");
          const result = await response.json();
          rejectedCount += await this.applySyncResult(result);
          pending = this.pendingEvents();
          if (!result.acknowledgedEventIds?.length && !result.rejected?.length && pending.length) {
            throw new Error("Cloud sync made no progress.");
          }
        }
        await this.bootstrapFromServer();
        await this.setMeta("lastSuccessfulSync", Date.now());
        if (rejectedCount) this.setSyncState("local", `${rejectedCount} imported record${rejectedCount === 1 ? "" : "s"} skipped`);
        else this.setSyncState("synced", "Progress saved");
        this.emitChange();
      } catch (error) {
        const state = error.code === "AUTH" ? "local" : "offline";
        const label = error.code === "AUTH" ? "Sign in required" : "Could not sync";
        this.setSyncState(state, label);
        if (error.code === "AUTH") this.dispatchEvent(new CustomEvent("authrequired"));
      }
    };
    const operation = navigator.locks?.request
      ? navigator.locks.request("meddeck-sync", { ifAvailable: true }, (lock) => lock && run())
      : run();
    this.syncPromise = Promise.resolve(operation);
    try {
      return await this.syncPromise;
    } catch {
      this.setSyncState("offline", "Could not sync");
      return undefined;
    } finally {
      const rerun = this.syncRequested;
      this.syncPromise = null;
      if (rerun) queueMicrotask(() => void this.sync());
    }
  }

  async applySyncResult(result) {
    const acknowledged = new Set(result.acknowledgedEventIds || []);
    const rejected = new Map(
      (result.rejected || [])
        .filter((item) => item?.id && !acknowledged.has(item.id))
        .map((item) => [item.id, item.reason || "Rejected by cloud storage."]),
    );
    const transaction = this.db.transaction([EVENT_STORE, PROGRESS_STORE], "readwrite");
    const eventStore = transaction.objectStore(EVENT_STORE);
    const progressStore = transaction.objectStore(PROGRESS_STORE);
    const [diskEvents, diskProgress] = await Promise.all([
      requestResult(eventStore.getAll()),
      requestResult(progressStore.getAll()),
    ]);
    const nextEvents = new Map();
    for (const diskEvent of diskEvents) {
      let event = diskEvent;
      if (acknowledged.has(event.id)) event = { ...event, status: "synced" };
      else if (rejected.has(event.id)) event = { ...event, status: "rejected", rejectionReason: rejected.get(event.id) };
      if (event !== diskEvent) eventStore.put(event);
      nextEvents.set(event.id, event);
    }

    const nextProgress = new Map(diskProgress.map((item) => [item.questionId, item]));
    for (const serverState of result.changedProgress || []) {
      if (!serverState?.questionId) continue;
      let state = { ...serverState };
      const remaining = [...nextEvents.values()]
        .filter((event) => event.questionId === state.questionId && event.status === "pending")
        .sort(pendingEventOrder);
      for (const event of remaining) state = applyEventToProgress(state, event);
      progressStore.put(state);
      nextProgress.set(state.questionId, state);
    }
    await transactionDone(transaction);
    this.events = nextEvents;
    this.progress = nextProgress;
    this.serverSeq = Math.max(this.serverSeq, result.serverSeq || 0);
    this.channel?.postMessage({ type: "progress-changed" });
    return rejected.size;
  }

  async refreshFromDisk() {
    if (!this.db) return;
    const transaction = this.db.transaction([EVENT_STORE, PROGRESS_STORE], "readonly");
    const [events, progress] = await Promise.all([
      requestResult(transaction.objectStore(EVENT_STORE).getAll()),
      requestResult(transaction.objectStore(PROGRESS_STORE).getAll()),
    ]);
    await transactionDone(transaction);
    this.events = new Map(events.map((event) => [event.id, event]));
    this.progress = new Map(progress.map((item) => [item.questionId, item]));
    this.emitChange();
  }

  setSyncState(state, message) {
    this.syncState = state;
    this.syncMessage = message;
    this.dispatchEvent(new CustomEvent("syncstate", { detail: { state, message } }));
  }

  emitChange() {
    this.dispatchEvent(new CustomEvent("change"));
  }

  async exportBackup() {
    let cloud = null;
    try {
      const response = await apiFetch("/api/study/export");
      if (response.ok) {
        const candidate = await response.json();
        const cloudAccountId = candidate?.accountId || candidate?.user?.id;
        if (cloudAccountId === this.accountId) cloud = candidate;
      }
    } catch {
      cloud = null;
    }
    return {
      product: "MedDeck",
      schemaVersion: 1,
      accountId: this.accountId,
      contentVersion: this.contentVersion,
      exportedAt: new Date().toISOString(),
      deviceId: this.deviceId,
      events: this.allEvents(),
      progress: this.allProgress(),
      cloud,
    };
  }

  async importBackup(payload) {
    if (!payload || payload.product !== "MedDeck" || payload.schemaVersion !== 1 || !Array.isArray(payload.events)) {
      throw new Error("This is not a valid MedDeck backup.");
    }
    if (payload.accountId && payload.accountId !== this.accountId) {
      throw new Error("This backup belongs to a different MedDeck account.");
    }
    if (payload.contentVersion !== this.contentVersion) throw new Error("This backup belongs to a different question-bank version.");
    const cloudAccountId = payload.cloud?.accountId || payload.cloud?.user?.id;
    const cloudMatches = cloudAccountId === this.accountId
      && payload.cloud?.contentVersion === this.contentVersion;
    const cloudEvents = cloudMatches && Array.isArray(payload.cloud.events)
      ? payload.cloud.events
      : [];
    const candidates = [...payload.events, ...cloudEvents];
    if (candidates.length > 250000) throw new Error("This backup is too large to import safely.");

    const transaction = this.db.transaction([META_STORE, EVENT_STORE, PROGRESS_STORE], "readwrite");
    const metaStore = transaction.objectStore(META_STORE);
    const eventStore = transaction.objectStore(EVENT_STORE);
    const progressStore = transaction.objectStore(PROGRESS_STORE);
    const [diskEvents, diskProgress, sequenceRecord] = await Promise.all([
      requestResult(eventStore.getAll()),
      requestResult(progressStore.getAll()),
      requestResult(metaStore.get("deviceSeq")),
    ]);
    const eventsById = new Map(diskEvents.map((event) => [event.id, event]));
    const eventsByDeviceSequence = new Map(diskEvents.map((event) => [`${event.deviceId}\u0000${event.deviceSeq}`, event]));
    const nextProgress = new Map(diskProgress.map((item) => [item.questionId, item]));
    let imported = 0;
    let deviceSeq = Number.isSafeInteger(sequenceRecord?.value) && sequenceRecord.value >= 0
      ? sequenceRecord.value
      : this.deviceSeq;
    const affectedQuestionIds = new Set();
    const seenCandidateIds = new Set();
    for (const raw of candidates) {
      const event = sanitizedImportedEvent(raw, this.contentVersion);
      if (!event || seenCandidateIds.has(event.id)) continue;
      seenCandidateIds.add(event.id);
      const existingById = eventsById.get(event.id);
      const existingBySequence = eventsByDeviceSequence.get(`${event.deviceId}\u0000${event.deviceSeq}`);
      if ((existingById && !sameEventContent(existingById, event))
        || (existingBySequence && existingBySequence.id !== event.id)) continue;
      if (existingById?.status === "rejected") continue;
      if (existingById) event.status = "pending";
      eventStore.put(event);
      eventsById.set(event.id, event);
      eventsByDeviceSequence.set(`${event.deviceId}\u0000${event.deviceSeq}`, event);
      affectedQuestionIds.add(event.questionId);
      if (event.deviceId === this.deviceId) deviceSeq = Math.max(deviceSeq, event.deviceSeq);
      imported += 1;
    }

    const progressCandidates = [
      ...(Array.isArray(payload.progress) ? payload.progress : []),
      ...(cloudMatches && Array.isArray(payload.cloud?.progress) ? payload.cloud.progress : []),
    ];
    for (const raw of progressCandidates) {
      const progress = sanitizedProgress(raw);
      if (!progress || nextProgress.has(progress.questionId)) continue;
      progressStore.put(progress);
      nextProgress.set(progress.questionId, progress);
    }

    // If a backup has events but no projection snapshot, restore an offline view
    // for previously unseen questions. Existing projections remain untouched until
    // the authoritative server deduplicates and recomputes the imported events.
    const rebuilt = rebuildLocalProgress([...eventsById.values()]);
    for (const questionId of affectedQuestionIds) {
      if (nextProgress.has(questionId) || !rebuilt.has(questionId)) continue;
      const progress = rebuilt.get(questionId);
      progressStore.put(progress);
      nextProgress.set(questionId, progress);
    }
    metaStore.put({ key: "deviceSeq", value: deviceSeq });
    await transactionDone(transaction);
    this.deviceSeq = deviceSeq;
    this.events = eventsById;
    this.progress = nextProgress;
    this.emitChange();
    this.channel?.postMessage({ type: "progress-changed" });
    this.syncRequested = true;
    await this.sync();
    return imported;
  }

  destroy() {
    window.removeEventListener("online", this.handleOnline);
    window.removeEventListener("focus", this.handleFocus);
    this.channel?.removeEventListener("message", this.handleChannelMessage);
    this.channel?.close();
    this.db?.close();
    this.db = null;
  }
}
