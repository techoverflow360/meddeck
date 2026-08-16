import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { StudyStore } from "../storage/StudyStore.js";
import { createCatalogue } from "../utils/catalogue.js";
import { emptyProgress } from "../utils/progress.js";
import { useAuth } from "./AuthContext.jsx";

const StudyContext = createContext(null);

function catalogueUrl() {
  const base = String(import.meta.env.BASE_URL || "/").replace(/\/?$/, "/");
  return `${base}data/questions.json`;
}

function validateCatalogue(payload) {
  if (!payload?.meta || !Array.isArray(payload.questions)) {
    throw new Error("The question bank file is invalid.");
  }
  if (typeof payload.meta.contentVersion !== "string" || !payload.meta.contentVersion) {
    throw new Error("The question bank version is missing.");
  }
  if (payload.questions.length !== Number(payload.meta.totalQuestions)) {
    throw new Error("The question bank is incomplete.");
  }
  return payload;
}

async function importedPayload(source) {
  if (source instanceof Blob) return JSON.parse(await source.text());
  if (typeof source === "string") return JSON.parse(source);
  return source;
}

export function StudyProvider({ children }) {
  const auth = useAuth();
  const [status, setStatus] = useState("idle");
  const [error, setError] = useState("");
  const [questions, setQuestions] = useState([]);
  const [meta, setMeta] = useState(null);
  const [store, setStore] = useState(null);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    if (auth.status !== "authenticated" || !auth.user?.id) {
      setStatus("idle");
      setQuestions([]);
      setMeta(null);
      setStore(null);
      setError("");
      return undefined;
    }

    let cancelled = false;
    let activeStore = null;
    const onChange = () => setRevision((value) => value + 1);
    const onSyncState = () => setRevision((value) => value + 1);
    const onAuthRequired = () => void auth.retry();

    const initialize = async () => {
      setStatus("loading");
      setError("");
      try {
        const response = await fetch(catalogueUrl(), { cache: "no-cache" });
        if (!response.ok) throw new Error("The question bank could not be loaded.");
        const catalogue = validateCatalogue(await response.json());
        if (cancelled) return;

        activeStore = new StudyStore(catalogue.meta.contentVersion, auth.user.id);
        activeStore.addEventListener("change", onChange);
        activeStore.addEventListener("syncstate", onSyncState);
        activeStore.addEventListener("authrequired", onAuthRequired);
        await activeStore.init();
        if (cancelled) return;

        setQuestions(catalogue.questions);
        setMeta(catalogue.meta);
        setStore(activeStore);
        setRevision((value) => value + 1);
        setStatus("ready");
      } catch (initializationError) {
        if (cancelled) return;
        activeStore?.destroy();
        activeStore = null;
        setStatus("error");
        setError(initializationError?.message || "Study data could not be opened.");
      }
    };

    void initialize();
    return () => {
      cancelled = true;
      if (activeStore) {
        activeStore.removeEventListener("change", onChange);
        activeStore.removeEventListener("syncstate", onSyncState);
        activeStore.removeEventListener("authrequired", onAuthRequired);
        activeStore.destroy();
      }
    };
  }, [auth.status, auth.user?.id, auth.retry]);

  const questionById = useMemo(
    () => new Map(questions.map((question) => [question.id, question])),
    [questions],
  );

  const catalogue = useMemo(
    () => createCatalogue(meta || {}, questions),
    [meta, questions],
  );

  const getQuestion = useCallback(
    (questionId) => questionById.get(questionId) || null,
    [questionById],
  );

  const getProgress = useCallback((questionOrId) => {
    const questionId = typeof questionOrId === "string" ? questionOrId : questionOrId?.id;
    if (!questionId) return emptyProgress("");
    return store?.getProgress(questionId) || emptyProgress(questionId);
  }, [store, revision]);

  const record = useCallback(async (questionOrId, type, payload = {}, durationSeconds = 0) => {
    if (!store) throw new Error("Study progress is still loading.");
    const question = typeof questionOrId === "string" ? questionById.get(questionOrId) : questionOrId;
    if (!question) throw new Error("This question was not found.");
    return store.record(question, type, payload, durationSeconds);
  }, [store, questionById]);

  const setBookmark = useCallback(async (questionOrId, saved) => (
    record(questionOrId, "bookmark_set", { saved: Boolean(saved) })
  ), [record]);

  const exportBackup = useCallback(async () => {
    if (!store) throw new Error("Study progress is still loading.");
    return store.exportBackup();
  }, [store]);

  const importBackup = useCallback(async (source) => {
    if (!store) throw new Error("Study progress is still loading.");
    const payload = await importedPayload(source);
    return store.importBackup(payload);
  }, [store]);

  const sync = useCallback(async () => {
    if (store) await store.sync();
  }, [store]);

  const value = useMemo(() => ({
    status,
    error,
    questions,
    meta,
    catalogue,
    store,
    revision,
    questionById,
    getQuestion,
    getProgress,
    record,
    setBookmark,
    exportBackup,
    importBackup,
    sync,
    syncState: store?.syncState || "preparing",
    syncMessage: store?.syncMessage || "Preparing study progress…",
  }), [
    status,
    error,
    questions,
    meta,
    catalogue,
    store,
    revision,
    questionById,
    getQuestion,
    getProgress,
    record,
    setBookmark,
    exportBackup,
    importBackup,
    sync,
  ]);

  return <StudyContext.Provider value={value}>{children}</StudyContext.Provider>;
}

export function useStudy() {
  const context = useContext(StudyContext);
  if (!context) throw new Error("useStudy must be used inside StudyProvider.");
  return context;
}
