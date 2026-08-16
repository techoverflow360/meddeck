import assert from "node:assert/strict";
import { createCatalogue } from "../src/utils/catalogue.js";

const questions = [
  {
    id: "bio-energy-q001",
    subject: "biochemistry",
    collection: "foundations",
    chapter: "energy-metabolism",
    category: "mechanisms",
    type: "mcq",
    collectionTitle: "Row collection title",
    chapterTitle: "Row chapter title",
    categoryTitle: "Row category title",
  },
  {
    id: "community-screening-q001",
    subject: "community-medicine",
    collection: "core-bank",
    chapter: "screening",
    category: "applied-recall",
    type: "written",
    chapterTitle: "Screening programmes",
  },
];

const meta = {
  subjects: [
    { id: "biochemistry", title: "Biochemistry", order: 2, unitSingular: "module", unitPlural: "modules" },
    { id: "anatomy", title: "Anatomy", order: 1, unitSingular: "region" },
  ],
  collections: [
    { subject: "biochemistry", id: "foundations", title: "Foundation science", order: 1 },
  ],
  chapters: [
    { subject: "biochemistry", id: "energy-metabolism", collection: "foundations", title: "Energy metabolism", number: 7, order: 1 },
  ],
  categories: [
    { id: "mechanisms", title: "Mechanism questions", description: "Connect pathway steps.", order: 4 },
  ],
};

const catalogue = createCatalogue(meta, questions);
assert.deepEqual(catalogue.subjectIds, ["anatomy", "biochemistry", "community-medicine"]);
assert.equal(catalogue.getSubject("anatomy").questionCount, 0, "Metadata-only subjects should render.");
assert.equal(catalogue.getSubject("biochemistry").unitPlural, "modules");
assert.equal(catalogue.getSubject("community-medicine").title, "Community Medicine", "Unknown subjects need a readable fallback.");
assert.equal(catalogue.getCollection("biochemistry", "foundations").title, "Foundation science");
assert.equal(catalogue.getChapter("biochemistry", "energy-metabolism").title, "Energy metabolism");
assert.equal(catalogue.getChapter("biochemistry", "energy-metabolism").questionCount, 1);
assert.equal(catalogue.getCategory("biochemistry", "mechanisms").title, "Mechanism questions");
assert.equal(catalogue.getCategory("biochemistry", "mechanisms").description, "Connect pathway steps.");
assert.equal(catalogue.getCategory("community-medicine", "applied-recall").title, "Applied Recall");
assert.equal(catalogue.totalQuestions, 2);

console.log("Catalogue accessor valid: metadata ordering, titles, counts and unknown-value fallbacks passed.");
