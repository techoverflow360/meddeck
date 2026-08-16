import { useMemo } from "react";
import { Link, useParams } from "react-router-dom";
import { formatNumber } from "../config.js";
import { Breadcrumbs } from "../components/Breadcrumbs.jsx";
import { ProgressBar } from "../components/ProgressBar.jsx";
import { useStudy } from "../context/StudyContext.jsx";
import { questionsForChapter, uniqueCategories } from "../utils/catalogue.js";
import { statsFor } from "../utils/progress.js";
import { NotFoundPage } from "./NotFoundPage.jsx";

function studyHref(parameters) {
  const search = new URLSearchParams();
  Object.entries(parameters).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== "") search.set(key, value);
  });
  return `/study?${search.toString()}`;
}

export function ChapterPage() {
  const parameters = useParams();
  const subjectId = parameters.subjectId || parameters.subject;
  const chapterId = parameters.chapterId || parameters.chapter;
  const { questions, catalogue, getProgress, revision } = useStudy();
  const subject = catalogue.getSubject(subjectId);
  const chapterQuestions = useMemo(
    () => questionsForChapter(questions, subjectId, chapterId),
    [questions, subjectId, chapterId],
  );
  const chapter = catalogue.getChapter(subjectId, chapterId);
  const categories = useMemo(() => uniqueCategories(chapterQuestions, catalogue), [chapterQuestions, catalogue]);
  const chapterStats = useMemo(
    () => statsFor(chapterQuestions, getProgress),
    [chapterQuestions, getProgress, revision],
  );

  if (!subject || !chapter) return <NotFoundPage />;

  return (
    <div className="view-shell" style={{ "--accent": subject.accent }}>
      <Breadcrumbs items={[
        { label: "Home", to: "/" },
        { label: subject.title, to: `/subject/${encodeURIComponent(subjectId)}` },
        { label: chapter.title },
      ]} />
      <header className="page-head">
        <div className="page-head-copy">
          <span className="eyebrow">{chapter.collectionTitle} · {formatNumber(chapterStats.total)} questions</span>
          <h1 className="page-title">{chapter.title}</h1>
          <p className="page-lede">
            {chapter.description || `Choose a category or study every question in this ${catalogue.unitLabel(subjectId, 1)}.`}
            {" "}Your answers and saved questions are recorded automatically.
          </p>
        </div>
        <Link className="button primary" to={studyHref({ subject: subjectId, chapter: chapterId })}>
          Study all {formatNumber(chapterStats.total)}
        </Link>
      </header>

      {categories.length ? <div className="category-grid">
        {categories.map((category, index) => {
          const categoryQuestions = chapterQuestions.filter((question) => question.category === category.id);
          const stats = statsFor(categoryQuestions, getProgress);
          return (
            <Link
              className="category-card"
              to={studyHref({ subject: subjectId, chapter: chapterId, category: category.id })}
              key={category.id}
              style={{ "--accent": subject.accent, color: "inherit", textDecoration: "none" }}
              aria-label={`${category.title}: ${stats.total} questions, ${stats.completion}% complete`}
            >
              <span className="category-number" aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
              <span>
                <h3>{category.title}</h3>
                <p>{category.description}</p>
              </span>
              <span className="category-footer">
                <span className="category-footer-row">
                  <span>{formatNumber(stats.total)} questions</span>
                  <span>{stats.completion}% complete</span>
                </span>
                <ProgressBar value={stats.completion} label={`${stats.completion}% of ${category.title} studied`} />
              </span>
            </Link>
          );
        })}
      </div> : (
        <section className="empty-panel">
          <div className="empty-copy"><h2>No questions added yet</h2><p>Questions for {chapter.title} will appear here when they are added to the catalogue.</p></div>
        </section>
      )}
    </div>
  );
}

export default ChapterPage;
