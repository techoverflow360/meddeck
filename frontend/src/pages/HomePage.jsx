import { useMemo } from "react";
import { Link } from "react-router-dom";
import { formatNumber } from "../config.js";
import { ProgressBar } from "../components/ProgressBar.jsx";
import { useStudy } from "../context/StudyContext.jsx";
import { questionsForSubject } from "../utils/catalogue.js";
import { computeStreak, statsFor } from "../utils/progress.js";
import { readLastStudyRoute } from "../utils/preferences.js";

function studyHref(parameters) {
  const search = new URLSearchParams();
  Object.entries(parameters).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== "") search.set(key, value);
  });
  return `/study?${search.toString()}`;
}

function formattedList(values) {
  if (globalThis.Intl?.ListFormat) {
    return new Intl.ListFormat("en-IN", { style: "long", type: "conjunction" }).format(values);
  }
  if (values.length < 2) return values[0] || "";
  return `${values.slice(0, -1).join(", ")} and ${values.at(-1)}`;
}

export function HomePage() {
  const { questions, catalogue, getProgress, store, revision } = useStudy();
  const overall = useMemo(
    () => statsFor(questions, getProgress),
    [questions, getProgress, revision],
  );
  const subjects = useMemo(
    () => catalogue.subjects.map((subject) => {
      const subjectQuestions = questionsForSubject(questions, subject.id);
      return {
        ...subject,
        stats: statsFor(subjectQuestions, getProgress),
      };
    }),
    [questions, catalogue, getProgress, revision],
  );
  const streak = useMemo(() => computeStreak(store), [store, revision]);
  const lastStudyRoute = useMemo(() => readLastStudyRoute(), []);
  const subjectNames = useMemo(
    () => formattedList(catalogue.subjects.map((subject) => subject.title)),
    [catalogue],
  );

  return (
    <div className="view-shell">
      <section className="home-hero" aria-labelledby="home-heading">
        <div className="hero-panel">
          <span className="eyebrow">MBBS question bank</span>
          <h1 className="hero-title" id="home-heading">Study, check, and <em>improve.</em></h1>
          <p className="hero-copy">
            Review {formatNumber(questions.length)} questions across {subjectNames || "your subjects"}.
            Answers, saved questions and progress are kept with your account.
          </p>
          <div className="hero-actions">
            <Link className="button primary" to={lastStudyRoute || studyHref({ filter: "unseen" })}>
              {lastStudyRoute ? "Continue last session" : "Study unseen questions"} <span aria-hidden="true">→</span>
            </Link>
            <Link className="button secondary" to="/dashboard">View progress</Link>
          </div>
        </div>

        <aside className="momentum-panel" aria-label="Overall study progress">
          <div>
            <span className="eyebrow">Overall progress</span>
            <div className="momentum-value">{overall.completion}%</div>
            <p className="momentum-caption">
              {formatNumber(overall.attempted)} studied and {formatNumber(overall.remaining)} remaining.
            </p>
          </div>
          <div className="mini-progress">
            <ProgressBar value={overall.completion} label={`${overall.completion}% of all questions studied`} />
            <div className="mini-progress-row">
              <span>{streak} day streak</span>
              <span>{overall.accuracy}% MCQ accuracy</span>
            </div>
          </div>
        </aside>
      </section>

      <section className="home-grid" aria-label="Choose a subject" style={{ "--subject-count": Math.max(1, subjects.length) }}>
        {subjects.map((subject) => (
          <Link
            className={`subject-home-card ${subject.className}`}
            to={`/subject/${encodeURIComponent(subject.id)}`}
            key={subject.id}
            style={{ "--subject": subject.accent, "--subject-soft": subject.softAccent }}
          >
            <span className="card-topline">
              <span className="subject-orb" aria-hidden="true">{subject.short}</span>
              <span className="arrow-mark" aria-hidden="true">→</span>
            </span>
            <span>
              <h2>{subject.title}</h2>
              <p>{subject.description}</p>
            </span>
            <span className="card-statline">
              <span>{formatNumber(subject.stats.total)} questions · {subject.stats.completion}% complete</span>
              <span>{formatNumber(subject.stats.saved)} saved</span>
            </span>
          </Link>
        ))}
      </section>
    </div>
  );
}

export default HomePage;
