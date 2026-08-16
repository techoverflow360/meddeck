import { useMemo } from "react";
import { Link } from "react-router-dom";
import { formatNumber } from "../config.js";
import { Breadcrumbs } from "../components/Breadcrumbs.jsx";
import { ProgressBar } from "../components/ProgressBar.jsx";
import { useStudy } from "../context/StudyContext.jsx";
import { questionsForChapter, questionsForSubject, uniqueChapters } from "../utils/catalogue.js";
import {
  activityByDay,
  computeStreak,
  formatStudyTime,
  percentage,
  recentDateKeys,
  statsFor,
} from "../utils/progress.js";

function studyHref(parameters) {
  const search = new URLSearchParams();
  Object.entries(parameters).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== "") search.set(key, value);
  });
  return `/study?${search.toString()}`;
}

function buildFocusRows(questions, getProgress, catalogue) {
  const rows = uniqueChapters(questions, catalogue).map((chapter) => {
    const chapterQuestions = questionsForChapter(questions, chapter.subject, chapter.id);
    const stats = statsFor(chapterQuestions, getProgress);
    const attempts = chapterQuestions.reduce(
      (sum, question) => sum + Number(getProgress(question.id).attemptCount || 0),
      0,
    );
    const correct = chapterQuestions.reduce(
      (sum, question) => sum + Number(getProgress(question.id).correctCount || 0),
      0,
    );
    return { ...chapter, stats, attempts, accuracy: percentage(correct, attempts) };
  });

  const practiced = rows
    .filter((row) => row.attempts >= 5)
    .sort((left, right) => left.accuracy - right.accuracy || right.attempts - left.attempts);
  if (practiced.length) return practiced.slice(0, 5);
  return rows
    .filter((row) => row.stats.remaining > 0)
    .sort((left, right) => right.stats.remaining - left.stats.remaining)
    .slice(0, 5);
}

export function DashboardPage() {
  const { questions, catalogue, getProgress, store, revision } = useStudy();
  const overall = useMemo(
    () => statsFor(questions, getProgress),
    [questions, getProgress, revision],
  );
  const streak = useMemo(() => computeStreak(store), [store, revision]);
  const subjectRows = useMemo(
    () => catalogue.subjects.map((subject) => ({
      subject,
      stats: statsFor(questionsForSubject(questions, subject.id), getProgress),
    })),
    [questions, catalogue, getProgress, revision],
  );
  const focusRows = useMemo(
    () => buildFocusRows(questions, getProgress, catalogue),
    [questions, catalogue, getProgress, revision],
  );
  const activity = useMemo(() => {
    const byDay = activityByDay(store);
    const days = recentDateKeys(7);
    const maximum = Math.max(1, ...days.map((day) => byDay.get(day)?.count || 0));
    return days.map((day) => {
      const count = byDay.get(day)?.count || 0;
      const label = new Intl.DateTimeFormat("en-IN", {
        weekday: "short",
        timeZone: "Asia/Kolkata",
      }).format(new Date(`${day}T12:00:00+05:30`));
      return {
        day,
        label,
        count,
        height: count ? Math.max(4, Math.round((count / maximum) * 100)) : 0,
      };
    });
  }, [store, revision]);

  return (
    <div className="view-shell">
      <Breadcrumbs items={[{ label: "Home", to: "/" }, { label: "Dashboard" }]} />
      <header className="page-head">
        <div className="page-head-copy">
          <span className="eyebrow">{streak} day study streak</span>
          <h1 className="page-title">Your progress</h1>
          <p className="page-lede">Review your coverage, MCQ accuracy, recent activity and suggested next sections.</p>
        </div>
        <Link className="button primary" to={studyHref({ filter: overall.due ? "due" : "unseen" })}>
          {overall.due ? `Review ${formatNumber(overall.due)} due` : "Study unseen questions"}
        </Link>
      </header>

      <section className="metric-grid" aria-label="Progress summary">
        <article className="metric-card">
          <span className="metric-label">Questions studied</span>
          <strong>{formatNumber(overall.attempted)}</strong>
          <small>{formatNumber(overall.remaining)} of {formatNumber(overall.total)} remaining</small>
        </article>
        <article className="metric-card" data-tone="correct">
          <span className="metric-label">MCQ accuracy</span>
          <strong>{overall.accuracy}%</strong>
          <small>{formatNumber(overall.correctAttempts)} correct in {formatNumber(overall.attempts)} attempts</small>
        </article>
        <article className="metric-card" data-tone="wrong">
          <span className="metric-label">Latest MCQ answers</span>
          <strong>{formatNumber(overall.correct)} / {formatNumber(overall.wrong)}</strong>
          <small>correct / incorrect</small>
        </article>
        <article className="metric-card" data-tone="saved">
          <span className="metric-label">Review and saved</span>
          <strong>{formatNumber(overall.due)} / {formatNumber(overall.saved)}</strong>
          <small>due / saved · {formatStudyTime(overall.totalSeconds)} studied</small>
        </article>
      </section>

      <div className="dashboard-grid">
        <div>
          <section className="panel" aria-labelledby="activity-heading">
            <div className="panel-head">
              <h2 id="activity-heading">Last seven days</h2>
              <span>Questions completed</span>
            </div>
            <div className="activity-chart">
              {activity.map((day) => (
                <div
                  className="activity-day"
                  key={day.day}
                  title={`${day.count} ${day.count === 1 ? "question" : "questions"} on ${day.day}`}
                  aria-label={`${day.label}: ${day.count} questions`}
                >
                  <div className="activity-bar-wrap">
                    <span
                      className="activity-bar"
                      data-empty={day.count === 0 ? "true" : undefined}
                      style={{ "--height": `${day.height}%` }}
                    />
                  </div>
                  <label>{day.label}</label>
                </div>
              ))}
            </div>
          </section>

          <section className="panel" aria-labelledby="coverage-heading">
            <div className="panel-head">
              <h2 id="coverage-heading">Subject coverage</h2>
              <span>{overall.completion}% overall</span>
            </div>
            <div className="subject-progress-list">
              {subjectRows.map(({ subject, stats }) => (
                <Link
                  className="subject-progress-row"
                  to={`/subject/${encodeURIComponent(subject.id)}`}
                  key={subject.id}
                  style={{ "--accent": subject.accent, color: "inherit", textDecoration: "none" }}
                >
                  <div className="row-main">
                    <strong>{subject.title}</strong>
                    <span>{formatNumber(stats.attempted)}/{formatNumber(stats.total)} · {stats.completion}%</span>
                  </div>
                  <ProgressBar value={stats.completion} label={`${stats.completion}% of ${subject.title} studied`} />
                </Link>
              ))}
            </div>
          </section>
        </div>

        <aside className="panel" aria-labelledby="focus-heading">
          <div className="panel-head">
            <h2 id="focus-heading">Study next</h2>
            <span>{focusRows.some((row) => row.attempts >= 5) ? "Lowest practiced accuracy" : "Coverage suggestions"}</span>
          </div>
          <div className="focus-list">
            {focusRows.length ? focusRows.map((row) => (
              <div className="focus-row" key={`${row.subject}:${row.id}`}>
                <div className="row-main">
                  <strong>{row.title}</strong>
                  <span>{row.attempts >= 5 ? `${row.accuracy}% accuracy` : `${formatNumber(row.stats.remaining)} unseen`}</span>
                </div>
                <small>{catalogue.getSubject(row.subject)?.title || row.subject} · {row.attempts >= 5 ? `${formatNumber(row.attempts)} MCQ attempts` : "Suggested for coverage"}</small>
                <Link className="button ghost" to={studyHref({
                  subject: row.subject,
                  chapter: row.id,
                  filter: row.attempts >= 5 ? (row.stats.wrong ? "wrong" : "studied") : "unseen",
                })}>
                  {row.attempts >= 5 ? "Review this section" : "Start this section"}
                </Link>
              </div>
            )) : <p>Suggestions will appear after your first study session.</p>}
          </div>
        </aside>
      </div>
    </div>
  );
}

export default DashboardPage;
