const LEGACY_SUBJECT_PRESENTATION = Object.freeze({
  pharmacology: {
    short: "Rx",
    accent: "var(--pharma)",
    softAccent: "var(--pharma-soft)",
    unitSingular: "chapter",
    unitPlural: "chapters",
    showUnitNumber: true,
  },
  pathology: {
    short: "Pa",
    accent: "var(--path)",
    softAccent: "var(--path-soft)",
    unitSingular: "system",
    unitPlural: "systems",
  },
  microbiology: {
    short: "Mi",
    accent: "var(--micro)",
    softAccent: "var(--micro-soft)",
    unitSingular: "topic",
    unitPlural: "topics",
  },
});

const LEGACY_CATEGORY_DESCRIPTIONS = Object.freeze({
  "case-scenario": "Apply knowledge to a short clinical situation.",
  "conceptual-application": "Use mechanisms and principles to select an answer.",
  "direct-recall": "Recall important facts from the source chapters.",
  "memory-mcqs": "Review important facts and associations.",
  "conceptual-mcqs": "Connect mechanisms, morphology and interpretation.",
  "give-reason": "Explain the clinical or pathological link.",
  "applied-cases": "Work through diagnosis, mechanism, tests and complications.",
  "short-notes": "Practise a structured university answer.",
  "structured-essays": "Organise a complete system-based answer.",
  "case-based-mcqs": "Choose the best answer from a clinical case.",
  "recall-associations": "Review important associations and identifying features.",
  "clinical-cases": "Connect presentation, pathogenesis and management.",
  "conceptual-connections": "Link mechanisms across topics and organ systems.",
  "laboratory-diagnosis": "Review specimens, microscopy, culture and confirmation.",
  "image-based": "Interpret descriptions of visual and microscopic findings.",
});

const SUBJECT_PALETTE = Object.freeze([
  ["var(--pharma)", "var(--pharma-soft)"],
  ["var(--path)", "var(--path-soft)"],
  ["var(--micro)", "var(--micro-soft)"],
  ["#276678", "#e2f1f4"],
  ["#7a4f82", "#f1e7f3"],
  ["#9a6412", "#fbefd9"],
]);

function records(value) {
  if (Array.isArray(value)) return value.filter((entry) => entry && typeof entry === "object");
  if (value && typeof value === "object") {
    return Object.entries(value).map(([id, entry]) => ({ id, ...(entry || {}) }));
  }
  return [];
}

function text(value, fallback = "") {
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

function humanize(value, fallback = "Question bank") {
  const source = text(value);
  if (!source) return fallback;
  return source
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function identifier(value, fallback) {
  return text(value, fallback).toLocaleLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "") || fallback;
}

function numericOrder(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function initials(title) {
  const words = text(title, "Q").split(/\s+/).filter(Boolean);
  if (words.length > 1) return words.slice(0, 2).map((word) => word[0]).join("").toUpperCase();
  return words[0].slice(0, 2).replace(/[^a-z0-9]/gi, "").toUpperCase() || "Q";
}

function pluralize(value) {
  if (value.endsWith("s")) return value;
  if (value.endsWith("y") && !/[aeiou]y$/i.test(value)) return `${value.slice(0, -1)}ies`;
  return `${value}s`;
}

function sorted(values) {
  return [...values].sort((left, right) => (
    left.order - right.order
      || left.sourceIndex - right.sourceIndex
      || left.title.localeCompare(right.title, undefined, { numeric: true })
  ));
}

function metadataRows(meta, key) {
  const topLevel = records(meta?.[key]);
  const nested = records(meta?.subjects).flatMap((subject) => (
    records(subject?.[key]).map((entry) => ({ ...entry, subject: entry.subject || subject.id }))
  ));
  return [...topLevel, ...nested];
}

export function createCatalogue(meta = {}, questionRows = []) {
  const questions = Array.isArray(questionRows) ? questionRows : [];
  const rawSubjectMetadata = records(meta.subjects);
  const subjectMetadata = new Map(rawSubjectMetadata.map((entry, index) => [text(entry.id), { ...entry, sourceIndex: index }]));
  const subjectSeeds = new Map();

  rawSubjectMetadata.forEach((entry, index) => {
    const id = text(entry.id);
    if (!id) return;
    subjectSeeds.set(id, { id, sourceIndex: index, questionCount: 0 });
  });
  questions.forEach((question, index) => {
    const id = text(question.subject, "unknown-subject");
    const seed = subjectSeeds.get(id) || { id, sourceIndex: rawSubjectMetadata.length + index, questionCount: 0 };
    seed.questionCount += 1;
    subjectSeeds.set(id, seed);
  });

  const subjectList = sorted([...subjectSeeds.values()].map((seed, index) => {
    const metadata = subjectMetadata.get(seed.id) || {};
    const legacy = LEGACY_SUBJECT_PRESENTATION[seed.id] || {};
    const title = text(metadata.title, humanize(seed.id, "Unknown subject"));
    const palette = SUBJECT_PALETTE[index % SUBJECT_PALETTE.length];
    const unitSingular = text(metadata.unitSingular || metadata.unit, legacy.unitSingular || "chapter").toLocaleLowerCase();
    return {
      id: seed.id,
      title,
      description: text(metadata.description, `Study ${title} questions organised by ${pluralize(unitSingular)} and category.`),
      short: text(metadata.short, legacy.short || initials(title)),
      className: identifier(metadata.className || seed.id, "subject"),
      accent: text(metadata.accent, legacy.accent || palette[0]),
      softAccent: text(metadata.softAccent, legacy.softAccent || palette[1]),
      unitSingular,
      unitPlural: text(metadata.unitPlural, legacy.unitPlural || pluralize(unitSingular)).toLocaleLowerCase(),
      unitKicker: text(metadata.unitKicker, ""),
      showUnitNumber: metadata.showUnitNumber ?? legacy.showUnitNumber ?? false,
      order: numericOrder(metadata.order, seed.sourceIndex),
      sourceIndex: seed.sourceIndex,
      questionCount: seed.questionCount,
    };
  }));
  const subjectById = new Map(subjectList.map((subject) => [subject.id, subject]));

  const collectionMetadata = new Map();
  metadataRows(meta, "collections").forEach((entry, index) => {
    const subject = text(entry.subject);
    const id = text(entry.id);
    if (subject && id) collectionMetadata.set(`${subject}:${id}`, { ...entry, sourceIndex: index });
  });
  const collectionSeeds = new Map();
  collectionMetadata.forEach((entry, key) => {
    const [subject, id] = key.split(":");
    collectionSeeds.set(key, { subject, id, sourceIndex: entry.sourceIndex, questionCount: 0 });
  });
  questions.forEach((question, index) => {
    const subject = text(question.subject, "unknown-subject");
    const id = text(question.collection, "question-bank");
    const key = `${subject}:${id}`;
    const seed = collectionSeeds.get(key) || { subject, id, sourceIndex: collectionSeeds.size + index, questionCount: 0 };
    seed.questionCount += 1;
    seed.rowTitle ||= text(question.collectionTitle);
    seed.rowOrder ??= question.collectionOrder;
    collectionSeeds.set(key, seed);
  });
  const collectionList = sorted([...collectionSeeds.values()].map((seed) => {
    const metadata = collectionMetadata.get(`${seed.subject}:${seed.id}`) || {};
    return {
      id: seed.id,
      subject: seed.subject,
      title: text(metadata.title, seed.rowTitle || humanize(seed.id, "Question bank")),
      description: text(metadata.description, ""),
      order: numericOrder(metadata.order ?? seed.rowOrder, seed.sourceIndex),
      sourceIndex: seed.sourceIndex,
      questionCount: seed.questionCount,
      chapters: [],
    };
  }));
  const collectionByKey = new Map(collectionList.map((collection) => [`${collection.subject}:${collection.id}`, collection]));

  const chapterMetadata = new Map();
  metadataRows(meta, "chapters").forEach((entry, index) => {
    const subject = text(entry.subject);
    const id = text(entry.id);
    if (subject && id) chapterMetadata.set(`${subject}:${id}`, { ...entry, sourceIndex: index });
  });
  const chapterSeeds = new Map();
  chapterMetadata.forEach((entry, key) => {
    const [subject, id] = key.split(":");
    chapterSeeds.set(key, { subject, id, sourceIndex: entry.sourceIndex, questionCount: 0 });
  });
  questions.forEach((question, index) => {
    const subject = text(question.subject, "unknown-subject");
    const id = text(question.chapter, "question-bank");
    const key = `${subject}:${id}`;
    const seed = chapterSeeds.get(key) || { subject, id, sourceIndex: chapterSeeds.size + index, questionCount: 0 };
    seed.questionCount += 1;
    seed.collection ||= text(question.collection, "question-bank");
    seed.rowTitle ||= text(question.chapterTitle);
    seed.rowNumber ??= question.chapterNumber;
    seed.rowOrder ??= question.chapterOrder;
    chapterSeeds.set(key, seed);
  });
  const chapterList = sorted([...chapterSeeds.values()].map((seed) => {
    const metadata = chapterMetadata.get(`${seed.subject}:${seed.id}`) || {};
    const collectionId = text(metadata.collection, seed.collection || "question-bank");
    const collection = collectionByKey.get(`${seed.subject}:${collectionId}`);
    const number = metadata.number ?? seed.rowNumber ?? null;
    return {
      id: seed.id,
      subject: seed.subject,
      collection: collectionId,
      collectionTitle: collection?.title || humanize(collectionId, "Question bank"),
      title: text(metadata.title, seed.rowTitle || humanize(seed.id, "Question bank")),
      description: text(metadata.description, ""),
      number,
      order: numericOrder(metadata.order ?? seed.rowOrder ?? number, seed.sourceIndex),
      sourceIndex: seed.sourceIndex,
      questionCount: seed.questionCount,
    };
  }));
  const chapterByKey = new Map(chapterList.map((chapter) => [`${chapter.subject}:${chapter.id}`, chapter]));
  chapterList.forEach((chapter) => {
    const collection = collectionByKey.get(`${chapter.subject}:${chapter.collection}`);
    if (collection) collection.chapters.push(chapter);
  });
  collectionList.forEach((collection) => { collection.chapters = sorted(collection.chapters); });

  const globalCategoryMetadata = new Map();
  const subjectCategoryMetadata = new Map();
  metadataRows(meta, "categories").forEach((entry, index) => {
    const id = text(entry.id);
    if (!id) return;
    const record = { ...entry, sourceIndex: index };
    if (text(entry.subject)) subjectCategoryMetadata.set(`${entry.subject}:${id}`, record);
    else globalCategoryMetadata.set(id, record);
  });
  const categorySeeds = new Map();
  questions.forEach((question, index) => {
    const subject = text(question.subject, "unknown-subject");
    const id = text(question.category, "general");
    const key = `${subject}:${id}`;
    const seed = categorySeeds.get(key) || { subject, id, sourceIndex: categorySeeds.size + index, questionCount: 0 };
    seed.questionCount += 1;
    seed.rowTitle ||= text(question.categoryTitle);
    seed.rowType ||= text(question.type);
    seed.rowOrder ??= question.categoryOrder;
    categorySeeds.set(key, seed);
  });
  subjectCategoryMetadata.forEach((entry, key) => {
    if (categorySeeds.has(key)) return;
    const [subject, id] = key.split(":");
    categorySeeds.set(key, { subject, id, sourceIndex: entry.sourceIndex, questionCount: 0 });
  });
  const categoryList = sorted([...categorySeeds.values()].map((seed) => {
    const metadata = subjectCategoryMetadata.get(`${seed.subject}:${seed.id}`) || globalCategoryMetadata.get(seed.id) || {};
    const title = text(metadata.title, seed.rowTitle || humanize(seed.id, "General questions"));
    return {
      id: seed.id,
      subject: seed.subject,
      title,
      description: text(metadata.description, LEGACY_CATEGORY_DESCRIPTIONS[seed.id] || `Focused practice for ${title.toLocaleLowerCase()}.`),
      type: text(metadata.type, seed.rowType || "mixed"),
      order: numericOrder(metadata.order ?? seed.rowOrder, seed.sourceIndex),
      sourceIndex: seed.sourceIndex,
      questionCount: seed.questionCount,
    };
  }));
  const categoryByKey = new Map(categoryList.map((category) => [`${category.subject}:${category.id}`, category]));

  const collectionsBySubject = new Map(subjectList.map((subject) => [
    subject.id,
    sorted(collectionList.filter((collection) => collection.subject === subject.id)),
  ]));
  const chaptersBySubject = new Map(subjectList.map((subject) => [
    subject.id,
    sorted(chapterList.filter((chapter) => chapter.subject === subject.id)),
  ]));

  function getSubject(subjectId) {
    return subjectById.get(subjectId) || null;
  }

  function getCollection(subjectId, collectionId) {
    return collectionByKey.get(`${subjectId}:${collectionId}`) || null;
  }

  function getChapter(subjectId, chapterId) {
    return chapterByKey.get(`${subjectId}:${chapterId}`) || null;
  }

  function getCategory(subjectId, categoryId) {
    return categoryByKey.get(`${subjectId}:${categoryId}`) || {
      id: categoryId,
      subject: subjectId,
      title: humanize(categoryId, "General questions"),
      description: "Focused question practice.",
      type: "mixed",
      order: Number.MAX_SAFE_INTEGER,
      sourceIndex: Number.MAX_SAFE_INTEGER,
      questionCount: 0,
    };
  }

  function categoriesForQuestions(rows) {
    const seen = new Set();
    return sorted(rows.flatMap((question) => {
      const key = `${question.subject}:${question.category}`;
      if (seen.has(key)) return [];
      seen.add(key);
      return [getCategory(question.subject, question.category)];
    }));
  }

  function unitLabel(subjectId, count = 2) {
    const subject = getSubject(subjectId);
    if (!subject) return count === 1 ? "section" : "sections";
    return count === 1 ? subject.unitSingular : subject.unitPlural;
  }

  function unitKicker(subjectId, chapter) {
    const subject = getSubject(subjectId);
    if (!subject) return "Question bank";
    if (subject.unitKicker) return subject.unitKicker;
    if (subject.showUnitNumber && chapter?.number !== null && chapter?.number !== undefined && chapter?.number !== "") {
      return `${humanize(subject.unitSingular)} ${String(chapter.number).padStart(2, "0")}`;
    }
    return `${humanize(subject.unitSingular)} question bank`;
  }

  return Object.freeze({
    meta,
    subjects: subjectList,
    subjectIds: subjectList.map((subject) => subject.id),
    collections: collectionList,
    chapters: chapterList,
    categories: categoryList,
    totalQuestions: questions.length,
    getSubject,
    getCollection,
    getChapter,
    getCategory,
    collectionsForSubject: (subjectId) => collectionsBySubject.get(subjectId) || [],
    chaptersForSubject: (subjectId) => chaptersBySubject.get(subjectId) || [],
    categoriesForQuestions,
    unitLabel,
    unitKicker,
  });
}

export function questionsForSubject(questions, subjectId) {
  return questions.filter((question) => question.subject === subjectId);
}

export function questionsForChapter(questions, subjectId, chapterId) {
  return questions.filter((question) => question.subject === subjectId && question.chapter === chapterId);
}

export function uniqueChapters(questions, catalogue = null) {
  const seen = new Set();
  const chapters = [];
  for (const question of questions) {
    const key = `${question.subject}:${question.chapter}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const chapter = catalogue?.getChapter(question.subject, question.chapter) || {
      id: question.chapter,
      subject: question.subject,
      collection: question.collection,
      collectionTitle: text(question.collectionTitle, humanize(question.collection)),
      title: text(question.chapterTitle, humanize(question.chapter)),
      number: question.chapterNumber,
      order: numericOrder(question.chapterOrder ?? question.chapterNumber, chapters.length),
      sourceIndex: chapters.length,
    };
    chapters.push(chapter);
  }
  return sorted(chapters);
}

export function uniqueCategories(questions, catalogue = null) {
  if (catalogue) return catalogue.categoriesForQuestions(questions);
  const seen = new Set();
  return questions.flatMap((question, index) => {
    const key = `${question.subject}:${question.category}`;
    if (seen.has(key)) return [];
    seen.add(key);
    return [{
      id: question.category,
      subject: question.subject,
      title: text(question.categoryTitle, humanize(question.category)),
      type: question.type,
      description: LEGACY_CATEGORY_DESCRIPTIONS[question.category] || "Focused question practice.",
      order: numericOrder(question.categoryOrder, index),
      sourceIndex: index,
    }];
  });
}

export function collectionGroups(questions, catalogue = null, subjectId = questions[0]?.subject) {
  if (catalogue && subjectId) {
    const presentChapters = new Set(questions.map((question) => question.chapter));
    return catalogue.collectionsForSubject(subjectId).map((collection) => ({
      ...collection,
      chapters: collection.chapters.filter((chapter) => presentChapters.has(chapter.id)),
    })).filter((collection) => collection.chapters.length > 0);
  }
  const chapters = uniqueChapters(questions);
  const groups = new Map();
  for (const chapter of chapters) {
    const key = `${chapter.subject}:${chapter.collection}`;
    const group = groups.get(key) || {
      id: chapter.collection,
      subject: chapter.subject,
      title: chapter.collectionTitle,
      chapters: [],
    };
    group.chapters.push(chapter);
    groups.set(key, group);
  }
  return [...groups.values()];
}

export function questionMatchesSearch(question, search) {
  const term = String(search || "").trim().toLocaleLowerCase();
  if (!term) return true;
  return [
    question.prompt,
    question.chapterTitle,
    question.categoryTitle,
    question.objective,
    ...(question.options || []),
  ].some((value) => String(value || "").toLocaleLowerCase().includes(term));
}

export function createStudyPool(questions, descriptor, getProgress) {
  const now = Math.floor(Date.now() / 1000);
  let pool = questions;
  if (descriptor.subject) pool = pool.filter((question) => question.subject === descriptor.subject);
  if (descriptor.chapter) pool = pool.filter((question) => question.chapter === descriptor.chapter);
  if (descriptor.category) pool = pool.filter((question) => question.category === descriptor.category);

  const filter = descriptor.filter || "all";
  if (filter !== "all") {
    pool = pool.filter((question) => {
      const progress = getProgress(question.id);
      const attempted = progress.attemptCount > 0 || progress.writtenRevealed;
      if (filter === "unseen") return !attempted;
      if (filter === "studied") return attempted;
      if (filter === "saved") return progress.saved;
      if (filter === "wrong") return progress.lastIsCorrect === false;
      if (filter === "due") return Boolean(progress.nextReviewAt && progress.nextReviewAt <= now);
      return true;
    });
  }
  return pool;
}

export function formatQuestionCount(value) {
  return new Intl.NumberFormat("en-IN").format(Number(value || 0));
}
