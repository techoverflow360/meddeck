import { useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { formatNumber } from "../config.js";
import { Breadcrumbs } from "../components/Breadcrumbs.jsx";
import { ProgressBar } from "../components/ProgressBar.jsx";
import { useStudy } from "../context/StudyContext.jsx";
import { collectionGroups, questionsForSubject } from "../utils/catalogue.js";
import { statsFor } from "../utils/progress.js";
import { NotFoundPage } from "./NotFoundPage.jsx";

function studyHref(parameters) {
  const search = new URLSearchParams();
  Object.entries(parameters).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== "") search.set(key, value);
  });
  return `/study?${search.toString()}`;
}

export function SubjectPage() {
  const parameters = useParams();
  const subjectId = parameters.subjectId || parameters.subject;
  const navigate = useNavigate();
  const { questions, catalogue, getProgress, revision } = useStudy();
  const subject = catalogue.getSubject(subjectId);
  const [search, setSearch] = useState("");

  const subjectQuestions = useMemo(
    () => questionsForSubject(questions, subjectId),
    [questions, subjectId],
  );
  const subjectStats = useMemo(
    () => statsFor(subjectQuestions, getProgress),
    [subjectQuestions, getProgress, revision],
  );
  const groups = useMemo(() => {
    const term = search.trim().toLocaleLowerCase();
    return collectionGroups(subjectQuestions, catalogue, subjectId)
      .map((group) => ({
        ...group,
        chapters: group.chapters.filter((chapter) => (
          !term || chapter.title.toLocaleLowerCase().includes(term)
        )),
      }))
      .filter((group) => group.chapters.length > 0);
  }, [subjectQuestions, catalogue, subjectId, search]);

  if (!subject) return <NotFoundPage />;

  const searchLabel = subject.unitPlural;

  return (
    <div className="view-shell" style={{ "--accent": subject.accent }}>
      <Breadcrumbs items={[{ label: "Home", to: "/" }, { label: subject.title }]} />
      <header className="page-head">
        <div className="page-head-copy">
          <span className="eyebrow">{subjectStats.completion}% complete · {formatNumber(subjectStats.saved)} saved</span>
          <h1 className="page-title">{subject.title}</h1>
          <p className="page-lede">
            {subject.description} Choose a {catalogue.unitLabel(subjectId, 1)}, then select a question category.
          </p>
        </div>
        {subjectStats.total > 0 && (
          <Link className="button primary" to={studyHref({ subject: subjectId, filter: "unseen" })}>
            Study unseen questions
          </Link>
        )}
      </header>

      <div className="toolbar">
        <label className="search-field">
          <span className="sr-only">Search {subject.title} {searchLabel}</span>
          <input
            type="search"
            value={search}
            placeholder={`Search ${searchLabel}…`}
            autoComplete="off"
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
        <div className="segmented" aria-label={`${subject.title} study sets`}>
          <button type="button" onClick={() => navigate(studyHref({ subject: subjectId }))}>
            {formatNumber(subjectStats.total)} total
          </button>
          <button type="button" onClick={() => navigate(studyHref({ subject: subjectId, filter: "studied" }))}>
            {formatNumber(subjectStats.attempted)} studied
          </button>
          <button type="button" onClick={() => navigate(studyHref({ subject: subjectId, filter: "due" }))}>
            {formatNumber(subjectStats.due)} due
          </button>
        </div>
      </div>

      <p className="result-count" aria-live="polite">
        {groups.reduce((total, group) => total + group.chapters.length, 0)} matching {searchLabel}
      </p>

      {groups.length ? (
        <div className="section-stack">
          {groups.map((group) => {
            const collectionQuestions = subjectQuestions.filter((question) => question.collection === group.id);
            return (
              <section className="volume-section" key={group.id} aria-labelledby={`collection-${group.id}`}>
                <div className="section-heading">
                  <div className="section-heading-copy">
                    <h2 id={`collection-${group.id}`}>{group.title}</h2>
                    {group.description && <p>{group.description}</p>}
                  </div>
                  <span>{group.chapters.length} {catalogue.unitLabel(subjectId, group.chapters.length)} · {formatNumber(collectionQuestions.length)} questions</span>
                </div>
                <div className="chapter-grid">
                  {group.chapters.map((chapter) => {
                    const chapterQuestions = subjectQuestions.filter((question) => question.chapter === chapter.id);
                    const stats = statsFor(chapterQuestions, getProgress);
                    const kicker = catalogue.unitKicker(subjectId, chapter);
                    return (
                      <Link
                        className="chapter-card"
                        to={`/subject/${encodeURIComponent(subjectId)}/chapter/${encodeURIComponent(chapter.id)}`}
                        key={chapter.id}
                        style={{ "--accent": subject.accent, color: "inherit", textDecoration: "none" }}
                      >
                        <span>
                          <span className="chapter-kicker">{kicker}</span>
                          <h3>{chapter.title}</h3>
                        </span>
                        <span className="chapter-footer">
                          <span className="chapter-footer-row">
                            <span>{formatNumber(stats.attempted)}/{formatNumber(stats.total)} studied</span>
                            <span>{formatNumber(stats.saved)} saved</span>
                          </span>
                          <ProgressBar value={stats.completion} label={`${stats.completion}% of ${chapter.title} studied`} />
                        </span>
                      </Link>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      ) : (
        <section className="empty-panel">
          <div className="empty-copy">
            <div className="empty-symbol" aria-hidden="true">⌕</div>
            <h2>{subjectQuestions.length ? `No matching ${searchLabel}` : "No questions added yet"}</h2>
            <p>{subjectQuestions.length ? "Check the spelling or try a shorter search." : `Questions for ${subject.title} will appear here when they are added to the catalogue.`}</p>
            {subjectQuestions.length > 0 && (
              <div className="hero-actions">
                <button className="button secondary" type="button" onClick={() => setSearch("")}>Clear search</button>
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
}

export default SubjectPage;
