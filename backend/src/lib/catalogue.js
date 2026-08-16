import { readFile } from "node:fs/promises";

let cataloguePromise;

export function loadCatalogue() {
  if (!cataloguePromise) {
    cataloguePromise = readFile(new URL("../../data/answer-key.json", import.meta.url), "utf8")
      .then((text) => JSON.parse(text))
      .then((source) => {
        if (typeof source.contentVersion !== "string" || !source.contentVersion) {
          throw new Error("The answer catalogue has no content version.");
        }
        const questions = new Map();
        for (const [questionId, type] of Object.entries(source.questionTypes || {})) {
          const revision = source.questionRevisions?.[questionId];
          const answer = type === "mcq" ? source.answers?.[questionId] : null;
          if (!/^[a-z0-9][a-z0-9-]{2,99}$/.test(questionId)
            || !["mcq", "written"].includes(type)
            || !Number.isSafeInteger(revision) || revision < 1
            || (type === "mcq" && !/^[A-D]$/.test(answer || ""))) {
            throw new Error(`Invalid answer catalogue entry: ${questionId}`);
          }
          questions.set(questionId, { type, revision, answer });
        }
        if (!questions.size) throw new Error("The answer catalogue is empty.");
        return { contentVersion: source.contentVersion, questions };
      })
      .catch((error) => {
        cataloguePromise = null;
        throw error;
      });
  }
  return cataloguePromise;
}
