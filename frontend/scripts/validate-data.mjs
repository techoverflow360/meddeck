import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { createCatalogue } from "../src/utils/catalogue.js";

const EXPECTED_PROGRESS_CONTENT_VERSION = "ffbb6aceca82987c";
const ORIGINAL_QUESTION_COUNT = 2686;
const ORIGINAL_STABLE_DIGEST = "9ce41f1a7d35c917db1eceec6087d63141a4a9fdc22d90dd037a780347d7b000";
const STABLE_FIELDS = [
  "id", "subject", "collection", "collectionTitle", "chapter", "chapterNumber",
  "chapterTitle", "category", "categoryTitle", "order", "type", "prompt",
  "options", "answer", "correctOption", "objective", "source",
];
const ROUTE_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,79}$/;
const QUESTION_ID_PATTERN = /^[a-z0-9][a-z0-9-]{2,99}$/;
const SCRIPT_DIRECTORY = new URL("./", import.meta.url);
const FRONTEND_DIRECTORY = new URL("../", SCRIPT_DIRECTORY);
const SECRET_SCAN_TARGETS = [
  new URL("../src/", SCRIPT_DIRECTORY),
  new URL("../public/", SCRIPT_DIRECTORY),
  new URL("../index.html", SCRIPT_DIRECTORY),
  new URL("../vite.config.js", SCRIPT_DIRECTORY),
  new URL("../.env.example", SCRIPT_DIRECTORY),
];
const SECRET_PATTERNS = [
  [/mongodb\+srv:\/\//i, "a MongoDB connection string"],
  [/mongodb(?:\+srv)?:\/\/[^\s:@/]+:[^\s@/]+@/i, "database credentials"],
  [/\bMONGODB_URI\b/, "the MONGODB_URI server setting"],
  [/\bAUTH_PASSWORD_PEPPER\b/, "the password-pepper server setting"],
];

function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

function metadataRecords(value) {
  if (Array.isArray(value)) return value;
  if (value && typeof value === "object") {
    return Object.entries(value).map(([id, entry]) => ({ id, ...(entry || {}) }));
  }
  return [];
}

function nonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0;
}

async function sourceFiles(target) {
  const entries = await readdir(target, { withFileTypes: true }).catch((error) => {
    if (error?.code === "ENOTDIR") return null;
    throw error;
  });
  if (entries === null) return [target];
  const files = [];
  for (const entry of entries) {
    if (["node_modules", "vendor", "dist"].includes(entry.name)) continue;
    const child = new URL(`${encodeURIComponent(entry.name)}${entry.isDirectory() ? "/" : ""}`, target);
    if (entry.isDirectory()) files.push(...await sourceFiles(child));
    else if (entry.isFile()) files.push(child);
  }
  return files;
}

function countBy(values, keyFor) {
  const counts = {};
  for (const value of values) {
    const key = keyFor(value);
    counts[key] = (counts[key] || 0) + 1;
  }
  return counts;
}

function isOriginalQuestion(question) {
  return /^pha-v[12]-c\d{2}-q\d{3}$/.test(question.id)
    || /^pat-(renal-male-genitourinary|cardiovascular-lung)-q\d{3}$/.test(question.id)
    || /^mic-ssti-q\d{3}$/.test(question.id);
}

const questionFile = new URL("../public/data/questions.json", import.meta.url);
const data = JSON.parse(await readFile(questionFile, "utf8"));
const meta = data?.meta;
const questions = data?.questions;
const errors = [];
const check = (condition, message) => { if (!condition) errors.push(message); };

check(meta && typeof meta === "object" && !Array.isArray(meta), "Catalogue meta must be an object.");
check(Array.isArray(questions), "Catalogue questions must be an array.");

if (!meta || !Array.isArray(questions)) {
  for (const error of errors) console.error(`ERROR: ${error}`);
  process.exit(1);
}

check(Number.isSafeInteger(meta.schemaVersion) && meta.schemaVersion >= 1, "meta.schemaVersion must be a positive integer.");
check(
  meta.contentVersion === EXPECTED_PROGRESS_CONTENT_VERSION,
  `meta.contentVersion must remain ${EXPECTED_PROGRESS_CONTENT_VERSION} while published question IDs and revisions are unchanged. Use catalogueRevision for additive bank updates.`,
);
check(meta.catalogueRevision === undefined || nonEmptyString(meta.catalogueRevision), "meta.catalogueRevision must be a non-empty string when supplied.");
check(meta.updatedAt === undefined || !Number.isNaN(Date.parse(meta.updatedAt)), "meta.updatedAt must be an ISO-compatible date when supplied.");

const ids = new Set();
const chapterKeys = new Set();
let mcqs = 0;
let written = 0;
let distractors = 0;

for (const [index, question] of questions.entries()) {
  const label = nonEmptyString(question?.id) ? question.id : `Question at index ${index}`;
  check(question && typeof question === "object" && !Array.isArray(question), `${label}: question must be an object.`);
  if (!question || typeof question !== "object") continue;
  check(QUESTION_ID_PATTERN.test(question.id || ""), `${label}: invalid stable question id.`);
  check(!ids.has(question.id), `${label}: duplicate question id.`);
  ids.add(question.id);
  for (const field of ["subject", "collection", "chapter", "category"]) {
    check(ROUTE_ID_PATTERN.test(question[field] || ""), `${label}: ${field} must be a lowercase URL-safe id.`);
  }
  chapterKeys.add(`${question.subject}:${question.chapter}`);
  check(nonEmptyString(question.prompt), `${label}: missing question text.`);
  check(nonEmptyString(question.explanation), `${label}: missing answer explanation.`);
  check(question.objective === undefined || typeof question.objective === "string", `${label}: learning objective has an invalid type.`);
  check(nonEmptyString(question.source), `${label}: missing source label.`);
  check(question.order === undefined || (Number.isFinite(Number(question.order)) && Number(question.order) >= 0), `${label}: order must be numeric when supplied.`);

  if (question.type === "mcq") {
    mcqs += 1;
    check(Array.isArray(question.options) && question.options.length === 4 && new Set(question.options).size === 4, `${label}: MCQs need four unique options.`);
    check(/^[A-D]$/.test(question.answer || ""), `${label}: invalid answer letter.`);
    const answerIndex = typeof question.answer === "string" ? question.answer.charCodeAt(0) - 65 : -1;
    check(question.options?.[answerIndex] === question.correctOption, `${label}: answer text mismatch.`);
    const letters = Object.keys(question.distractorExplanations || {});
    check(
      letters.length === 3 && letters.every((letter) => (
        letter !== question.answer
        && /^[A-D]$/.test(letter)
        && nonEmptyString(question.distractorExplanations[letter])
      )),
      `${label}: each incorrect option needs an explanation.`,
    );
    distractors += letters.length;
  } else if (question.type === "written") {
    written += 1;
    check(Array.isArray(question.options) && question.options.length === 0, `${label}: written question has MCQ options.`);
    check(question.answer === "" && question.correctOption === "", `${label}: written question has an MCQ answer marker.`);
    check(question.distractorExplanations === undefined, `${label}: written question has distractor explanations.`);
  } else {
    errors.push(`${label}: type must be mcq or written.`);
  }
}

const subjectCounts = countBy(questions, (question) => question.subject);
const categoryCounts = countBy(questions, (question) => `${question.subject}:${question.category}`);
const optionalExactCounts = [
  ["chapterCount", chapterKeys.size],
  ["mcqCount", mcqs],
  ["writtenCount", written],
  ["distractorExplanationCount", distractors],
];
check(meta.totalQuestions === questions.length, `meta.totalQuestions is ${meta.totalQuestions}; derived value is ${questions.length}.`);
for (const [field, actual] of optionalExactCounts) {
  check(meta[field] === undefined || meta[field] === actual, `meta.${field} is ${meta[field]}; derived value is ${actual}.`);
}
check(meta.subjectCounts === undefined || canonical(meta.subjectCounts) === canonical(subjectCounts), "meta.subjectCounts does not match the questions.");
check(meta.categoryCounts === undefined || canonical(meta.categoryCounts) === canonical(categoryCounts), "meta.categoryCounts does not match the questions.");

// Additive catalogue releases keep the original questions byte-for-byte stable
// at the semantic field level so existing progress remains attached correctly.
const originalQuestions = questions.filter(isOriginalQuestion);
const originalStableRows = originalQuestions.map((question) => (
  Object.fromEntries(STABLE_FIELDS.map((field) => [field, question[field]]))
));
const originalDigest = createHash("sha256").update(canonical(originalStableRows)).digest("hex");
check(originalQuestions.length === ORIGINAL_QUESTION_COUNT, `Expected ${ORIGINAL_QUESTION_COUNT} original questions; found ${originalQuestions.length}.`);
check(originalDigest === ORIGINAL_STABLE_DIGEST, "A published original question id, prompt, option, answer or classification changed.");

const subjectRows = metadataRecords(meta.subjects);
const topLevelTypes = ["collections", "chapters", "categories"];
const metadataGroups = [
  ["subjects", subjectRows],
  ...topLevelTypes.map((key) => [key, metadataRecords(meta[key])]),
];
for (const [groupName, rows] of metadataGroups) {
  const seen = new Set();
  rows.forEach((row, index) => {
    const subjectPrefix = groupName === "subjects" || groupName === "categories" && !row.subject ? "" : `${row.subject || ""}:`;
    const key = `${subjectPrefix}${row.id || ""}`;
    check(ROUTE_ID_PATTERN.test(row.id || ""), `meta.${groupName}[${index}] has an invalid id.`);
    if (groupName !== "subjects" && groupName !== "categories") {
      check(ROUTE_ID_PATTERN.test(row.subject || ""), `meta.${groupName}[${index}] needs a valid subject id.`);
    }
    if (groupName === "categories" && row.subject !== undefined) {
      check(ROUTE_ID_PATTERN.test(row.subject || ""), `meta.categories[${index}] has an invalid subject id.`);
    }
    check(!seen.has(key), `meta.${groupName} contains duplicate ${key}.`);
    seen.add(key);
    check(row.title === undefined || nonEmptyString(row.title), `meta.${groupName}[${index}].title must be a non-empty string.`);
    check(row.description === undefined || typeof row.description === "string", `meta.${groupName}[${index}].description must be a string.`);
    check(row.order === undefined || Number.isFinite(Number(row.order)), `meta.${groupName}[${index}].order must be numeric.`);
  });
}

subjectRows.forEach((subject, subjectIndex) => {
  for (const groupName of topLevelTypes) {
    const rows = metadataRecords(subject[groupName]);
    const seen = new Set();
    rows.forEach((row, index) => {
      check(ROUTE_ID_PATTERN.test(row.id || ""), `meta.subjects[${subjectIndex}].${groupName}[${index}] has an invalid id.`);
      check(!seen.has(row.id), `meta.subjects[${subjectIndex}].${groupName} contains duplicate ${row.id}.`);
      seen.add(row.id);
      check(row.title === undefined || nonEmptyString(row.title), `Nested ${groupName} title must be a non-empty string.`);
      check(row.order === undefined || Number.isFinite(Number(row.order)), `Nested ${groupName} order must be numeric.`);
    });
  }
});

const catalogue = createCatalogue(meta, questions);
check(catalogue.totalQuestions === questions.length, "Catalogue accessor returned the wrong total.");
check(catalogue.subjects.reduce((sum, subject) => sum + subject.questionCount, 0) === questions.length, "Catalogue subject counts do not cover every question.");
for (const question of questions) {
  check(nonEmptyString(catalogue.getSubject(question.subject)?.title), `${question.id}: subject metadata did not resolve.`);
  check(nonEmptyString(catalogue.getChapter(question.subject, question.chapter)?.title), `${question.id}: chapter metadata did not resolve.`);
  check(nonEmptyString(catalogue.getCategory(question.subject, question.category)?.title), `${question.id}: category metadata did not resolve.`);
}

const scanFiles = (await Promise.all(SECRET_SCAN_TARGETS.map(sourceFiles))).flat();
for (const file of scanFiles) {
  const source = await readFile(file, "utf8").catch(() => null);
  if (source === null) continue;
  for (const [pattern, description] of SECRET_PATTERNS) {
    check(!pattern.test(source), `${file.pathname.replace(FRONTEND_DIRECTORY.pathname, "")}: frontend contains ${description}.`);
  }
}

if (errors.length) {
  for (const error of errors) console.error(`ERROR: ${error}`);
  process.exit(1);
}
console.log(`Data valid: ${questions.length} questions in ${catalogue.subjects.length} subjects, ${mcqs} MCQs, ${written} written answers and ${distractors} distractor explanations.`);
