import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { formatNumber } from "../config.js";
import { Breadcrumbs } from "../components/Breadcrumbs.jsx";
import { useStudy } from "../context/StudyContext.jsx";
import { questionMatchesSearch } from "../utils/catalogue.js";

function studyHref(parameters) {
  const search = new URLSearchParams();
  Object.entries(parameters).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== "") search.set(key, value);
  });
  return `/study?${search.toString()}`;
}

function groupSavedQuestions(questions) {
  const groups = new Map();
  for (const question of questions) {
    const key = `${question.subject}|${question.chapter}|${question.category}`;
    const group = groups.get(key) || { first: question, questions: [] };
    group.questions.push(question);
    groups.set(key, group);
  }
  return [...groups.values()];
}

export function SavedPage() {
  const { questions, catalogue, getProgress, revision } = useStudy();
  const [subjectFilter, setSubjectFilter] = useState("all");
  const [search, setSearch] = useState("");
  const savedQuestions = useMemo(
    () => questions.filter((question) => getProgress(question.id).saved),
    [questions, getProgress, revision],
  );
  const counts = useMemo(() => ({
    all: savedQuestions.length,
    ...Object.fromEntries(catalogue.subjectIds.map((subjectId) => [
      subjectId,
      savedQuestions.filter((question) => question.subject === subjectId).length,
    ])),
  }), [savedQuestions, catalogue]);
  const filtered = useMemo(() => savedQuestions.filter((question) => (
    (subjectFilter === "all" || question.subject === subjectFilter)
    && questionMatchesSearch(question, search)
  )), [savedQuestions, subjectFilter, search]);
  const groups = useMemo(() => groupSavedQuestions(filtered), [filtered]);
  const filters = ["all", ...catalogue.subjectIds];
  const filteredSubjectLabel = subjectFilter === "all"
    ? "all subjects"
    : catalogue.getSubject(subjectFilter)?.title || subjectFilter;

  return (
    <div className="view-shell">
      <Breadcrumbs items={[{ label: "Home", to: "/" }, { label: "Saved questions" }]} />
      <header className="page-head">
        <div className="page-head-copy">
          <span className="eyebrow">{formatNumber(savedQuestions.length)} saved</span>
          <h1 className="page-title">Saved questions</h1>
          <p className="page-lede">Find questions you saved and return to them for focused revision.</p>
        </div>
        {counts[subjectFilter] > 0 && (
          <Link
            className="button primary"
            to={studyHref({ subject: subjectFilter === "all" ? undefined : subjectFilter, filter: "saved" })}
          >
            Study saved in {filteredSubjectLabel}
          </Link>
        )}
      </header>

      <div className="saved-toolbar">
        <div className="filter-pills" aria-label="Filter saved questions by subject">
          {filters.map((filter) => {
            const label = filter === "all" ? "All" : catalogue.getSubject(filter)?.title || filter;
            return (
              <button
                className="filter-pill"
                type="button"
                key={filter}
                aria-pressed={subjectFilter === filter}
                onClick={() => setSubjectFilter(filter)}
              >
                {label} · {formatNumber(counts[filter])}
              </button>
            );
          })}
        </div>
        <label className="search-field">
          <span className="sr-only">Search saved questions</span>
          <input
            type="search"
            value={search}
            placeholder="Search saved questions…"
            autoComplete="off"
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
      </div>

      <p className="result-count" aria-live="polite">{formatNumber(filtered.length)} matching saved questions</p>

      {groups.length ? (
        <div className="saved-groups">
          {groups.map(({ first, questions: groupQuestions }) => (
            <article className="saved-group" key={`${first.subject}:${first.chapter}:${first.category}`}>
              <header className="saved-group-head">
                <div>
                  <span>{catalogue.getSubject(first.subject)?.title || first.subject} · {catalogue.getChapter(first.subject, first.chapter)?.title || first.chapterTitle || first.chapter}</span>
                  <h2>{catalogue.getCategory(first.subject, first.category)?.title || first.categoryTitle || first.category}</h2>
                </div>
                <span className="saved-group-count">{formatNumber(groupQuestions.length)} saved</span>
              </header>
              <div className="saved-list">
                {groupQuestions.map((question, index) => (
                  <div className="saved-question" key={question.id}>
                    <span className="saved-index" aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
                    <div className="saved-question-copy">
                      <h3>{question.prompt}</h3>
                      <p>{question.type === "mcq" ? "One best answer" : "Written answer"} · Bank item {question.order}</p>
                    </div>
                    <Link
                      className="button secondary"
                      to={studyHref({ subject: question.subject, chapter: question.chapter, category: question.category, filter: "saved", question: question.id })}
                      aria-label={`Study saved question: ${question.prompt}`}
                    >
                      Study
                    </Link>
                  </div>
                ))}
              </div>
            </article>
          ))}
        </div>
      ) : (
        <section className="empty-panel">
          <div className="empty-copy">
            <div className="empty-symbol" aria-hidden="true">☆</div>
            <h2>{savedQuestions.length ? "No saved questions match." : "No questions saved yet."}</h2>
            <p>
              {savedQuestions.length
                ? "Choose another subject or try a shorter search."
                : "Select Save on any study question and it will appear here."}
            </p>
            <div className="hero-actions">
              {savedQuestions.length ? (
                <button className="button secondary" type="button" onClick={() => { setSearch(""); setSubjectFilter("all"); }}>
                  Clear filters
                </button>
              ) : (
                catalogue.subjects.map((subject, index) => (
                  <Link className={`button ${index === 0 ? "primary" : "secondary"}`} to={`/subject/${encodeURIComponent(subject.id)}`} key={subject.id}>
                    Browse {subject.title}
                  </Link>
                ))
              )}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}

export default SavedPage;
