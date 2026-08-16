import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { loadCatalogue } from "../src/lib/catalogue.js";

const ORIGINAL_ANSWER_KEY_CANONICAL_SHA256 = "7d67132d486ca2bdffe344feea2b24ae0be54257c4619476ede16c7cb3f9bacf";
const ORIGINAL_QUESTION_COUNT = 2_686;

function isOriginalQuestion(questionId) {
  return /^pha-v[12]-c\d{2}-q\d{3}$/.test(questionId)
    || /^pat-(renal-male-genitourinary|cardiovascular-lung)-q\d{3}$/.test(questionId)
    || /^mic-ssti-q\d{3}$/.test(questionId);
}

function originalCatalogue(answerKey) {
  const keep = (entries) => Object.fromEntries(entries.filter(([questionId]) => isOriginalQuestion(questionId)));
  return {
    answers: keep(Object.entries(answerKey.answers)),
    questionTypes: keep(Object.entries(answerKey.questionTypes)),
    questionRevisions: keep(Object.entries(answerKey.questionRevisions)),
  };
}

function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

test("the private answer catalogue loads with every stable question id", async () => {
  const answerKeyText = await readFile(new URL("../data/answer-key.json", import.meta.url), "utf8");
  const answerKey = JSON.parse(answerKeyText);
  const catalogue = await loadCatalogue();

  assert.equal(
    createHash("sha256").update(canonical(originalCatalogue(answerKey))).digest("hex"),
    ORIGINAL_ANSWER_KEY_CANONICAL_SHA256,
  );
  assert.equal(catalogue.contentVersion, "ffbb6aceca82987c");
  assert.ok(catalogue.questions.size >= ORIGINAL_QUESTION_COUNT);
  assert.equal(Object.keys(answerKey.questionTypes).length, catalogue.questions.size);
  assert.equal(Object.keys(answerKey.questionRevisions).length, catalogue.questions.size);
  assert.equal(
    Object.keys(answerKey.answers).length,
    [...catalogue.questions.values()].filter((question) => question.type === "mcq").length,
  );

  for (const [questionId, question] of catalogue.questions) {
    assert.match(questionId, /^[a-z0-9][a-z0-9-]{2,99}$/);
    assert.equal(question.revision, 1);
    assert.ok(question.type === "written" || /^[A-D]$/.test(question.answer));
    assert.equal(answerKey.questionTypes[questionId], question.type);
    assert.equal(answerKey.questionRevisions[questionId], 1);
    if (question.type === "mcq") assert.equal(answerKey.answers[questionId], question.answer);
    else assert.equal(Object.hasOwn(answerKey.answers, questionId), false);
  }
});
