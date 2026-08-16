import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { formatNumber } from "../config.js";
import { Breadcrumbs } from "../components/Breadcrumbs.jsx";
import { ProgressBar } from "../components/ProgressBar.jsx";
import { useToast } from "../components/ToastProvider.jsx";
import { useStudy } from "../context/StudyContext.jsx";
import { createStudyPool } from "../utils/catalogue.js";
import { isAttempted, statsFor } from "../utils/progress.js";
import { writeLastStudyRoute } from "../utils/preferences.js";

function descriptorFromParams(params) {
  return {
    subject: params.get("subject") || "",
    chapter: params.get("chapter") || "",
    category: params.get("category") || "",
    filter: params.get("filter") || "all",
    session: params.get("session") || "direct",
  };
}

function railIndices(total, current) {
  if (total <= 85) return Array.from({ length: total }, (_, index) => index);
  const start = Math.max(0, Math.min(total - 85, current - 40));
  return Array.from({ length: 85 }, (_, index) => start + index);
}

function QuestionStatus({ question, result, revealed, progress }) {
  let status = "unseen";
  if (result) status = result.isCorrect ? "correct" : "incorrect";
  else if (revealed) status = "revealed";
  else if (question.type === "mcq" && progress.attemptCount) status = progress.lastIsCorrect ? "correct" : "incorrect";
  else if (question.type === "written" && progress.writtenRevealed) status = "revealed";
  return status;
}

function McqQuestion({ question, result, onAnswer, busy }) {
  return (
    <>
      <ol className="option-list">
        {question.options.map((option, index) => {
          const letter = String.fromCharCode(65 + index);
          const selected = result?.selectedOptionId === letter;
          const isAnswer = Boolean(result) && question.answer === letter;
          const resultValue = isAnswer ? "correct" : (selected && !result?.isCorrect ? "incorrect" : undefined);
          return (
            <li key={letter}>
              <button
                className="option-button"
                type="button"
                disabled={Boolean(result) || busy}
                data-selected={selected || undefined}
                data-result={resultValue}
                aria-checked={selected}
                onClick={() => onAnswer(letter)}
              >
                <span className="option-letter">{letter}</span>
                <span className="option-text">{option}</span>
                {isAnswer && <span className="option-result">Correct answer</span>}
                {selected && !isAnswer && <span className="option-result">Your answer</span>}
              </button>
            </li>
          );
        })}
      </ol>

      {result && (
        <section className={`feedback-panel ${result.isCorrect ? "correct" : "incorrect"}`} tabIndex="-1" aria-labelledby={`feedback-${question.id}`}>
          <div className="feedback-heading" id={`feedback-${question.id}`} role="status">
            <span className="result-mark" aria-hidden="true">{result.isCorrect ? "✓" : "×"}</span>
            <span>{result.isCorrect ? "Correct." : `Incorrect. The correct answer is ${question.answer}.`}</span>
          </div>
          <p className="correct-rationale">{question.explanation || question.correctOption}</p>
          {question.objective && <span className="objective-line">Learning focus: {question.objective}</span>}
          {question.distractorExplanations && (
            <section className="distractor-review" aria-labelledby={`distractors-${question.id}`}>
              <div className="distractor-review-head">
                <span className="distractor-review-kicker">Option analysis</span>
                <h3 id={`distractors-${question.id}`}>Why the other options are incorrect</h3>
              </div>
              <div className="distractor-grid">
                {Object.entries(question.distractorExplanations)
                  .filter(([letter]) => letter !== question.answer)
                  .map(([letter, explanation]) => (
                    <article className="distractor-item" key={letter}>
                      <span className="distractor-letter" aria-label={`Option ${letter}`}>{letter}</span>
                      <div><strong>{question.options[letter.charCodeAt(0) - 65]}</strong><p>{explanation}</p></div>
                    </article>
                  ))}
              </div>
            </section>
          )}
        </section>
      )}
    </>
  );
}

function WrittenQuestion({ question, revealed, rating, onReveal, onRate, busy }) {
  if (!revealed) {
    return (
      <section className="thinking-panel">
        <strong>Think about your answer before checking.</strong>
        <p>Recall the main mechanism, important findings and clinical link.</p>
        <label className="reveal-check">
          <input type="checkbox" checked={false} disabled={busy} onChange={onReveal} />
          <span>I have finished thinking. Show the model answer.</span>
        </label>
      </section>
    );
  }
  const labels = ["Review again", "Partly recalled", "Recalled well"];
  return (
    <section className="answer-panel" tabIndex="-1" aria-labelledby={`model-answer-${question.id}`}>
      <h3 id={`model-answer-${question.id}`}>Model answer</h3>
      <p className="answer-copy">{question.explanation}</p>
      {question.objective && <span className="objective-line">Learning focus: {question.objective}</span>}
      <div className="confidence-row" aria-label="Rate your recall">
        {labels.map((label, value) => (
          <button className="confidence-button" type="button" aria-pressed={rating === value} disabled={busy} onClick={() => onRate(value)} key={label}>{label}</button>
        ))}
      </div>
    </section>
  );
}

export function StudyPage() {
  const study = useStudy();
  const { notify } = useToast();
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [results, setResults] = useState(() => new Map());
  const [reveals, setReveals] = useState(() => new Set());
  const [ratings, setRatings] = useState(() => new Map());
  const [busy, setBusy] = useState(false);
  const pools = useRef(new Map());
  const shownAt = useRef(Date.now());
  const descriptor = descriptorFromParams(searchParams);
  const descriptorKey = [descriptor.subject, descriptor.chapter, descriptor.category, descriptor.filter, descriptor.session].join("|");
  if (!pools.current.has(descriptorKey)) {
    pools.current.set(descriptorKey, createStudyPool(study.questions, descriptor, study.getProgress).map((question) => question.id));
  }
  const pool = pools.current.get(descriptorKey).map((id) => study.questionById.get(id)).filter(Boolean);
  const requestedQuestion = searchParams.get("question");
  const requestedIndex = Number.parseInt(searchParams.get("index") || "0", 10);
  const questionIndex = requestedQuestion ? pool.findIndex((question) => question.id === requestedQuestion) : -1;
  const index = Math.max(0, Math.min(pool.length - 1, questionIndex >= 0 ? questionIndex : (Number.isFinite(requestedIndex) ? requestedIndex : 0)));
  const question = pool[index] || null;

  useEffect(() => {
    writeLastStudyRoute(`${location.pathname}${location.search}`);
  }, [location.pathname, location.search]);

  useEffect(() => {
    shownAt.current = Date.now();
    window.scrollTo({ top: 0, behavior: "auto" });
  }, [question?.id]);

  const poolStats = statsFor(pool, study.getProgress);
  const chapterPool = question ? study.questions.filter((item) => item.subject === question.subject && item.chapter === question.chapter) : [];
  const chapterStats = statsFor(chapterPool, study.getProgress);
  const questionSubject = question ? study.catalogue.getSubject(question.subject) : null;
  const questionChapter = question ? study.catalogue.getChapter(question.subject, question.chapter) : null;
  const questionCategory = question ? study.catalogue.getCategory(question.subject, question.category) : null;
  const title = question
    ? descriptor.category
      ? questionCategory?.title || question.categoryTitle || question.category
      : descriptor.chapter
        ? questionChapter?.title || question.chapterTitle || question.chapter
        : questionSubject?.title || question.subject
    : "Study session";

  function routeFor(nextIndex) {
    const params = new URLSearchParams(searchParams);
    params.set("index", String(nextIndex));
    params.delete("question");
    return `/study?${params}`;
  }

  async function answer(option) {
    if (!question || results.has(question.id)) return;
    const result = { selectedOptionId: option, isCorrect: option === question.answer };
    setResults((current) => new Map(current).set(question.id, result));
    setBusy(true);
    try {
      await study.record(question, "mcq_submitted", { selectedOptionId: option }, Math.min(7200, Math.round((Date.now() - shownAt.current) / 1000)));
      requestAnimationFrame(() => document.querySelector(".feedback-panel")?.focus());
    } catch (error) {
      setResults((current) => { const next = new Map(current); next.delete(question.id); return next; });
      notify(error.message || "The answer could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  async function revealAnswer() {
    if (!question || reveals.has(question.id)) return;
    setReveals((current) => new Set(current).add(question.id));
    setBusy(true);
    try {
      await study.record(question, "written_revealed", {}, Math.min(7200, Math.round((Date.now() - shownAt.current) / 1000)));
      requestAnimationFrame(() => document.querySelector(".answer-panel")?.focus());
    } catch (error) {
      setReveals((current) => { const next = new Set(current); next.delete(question.id); return next; });
      notify(error.message || "The answer reveal could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  async function rateAnswer(rating) {
    if (!question || ratings.get(question.id) === rating) return;
    setRatings((current) => new Map(current).set(question.id, rating));
    setBusy(true);
    try {
      await study.record(question, "written_rated", { rating }, 0);
      notify("Recall rating saved.");
    } catch (error) {
      setRatings((current) => { const next = new Map(current); next.delete(question.id); return next; });
      notify(error.message || "The rating could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  async function toggleSaved() {
    if (!question) return;
    setBusy(true);
    const saved = !study.getProgress(question.id).saved;
    try {
      await study.setBookmark(question, saved);
      notify(saved ? "Question saved." : "Question removed from saved questions.");
    } catch (error) {
      notify(error.message || "The saved status could not be changed.");
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    function handleKey(event) {
      if (
        !question
        || busy
        || event.defaultPrevented
        || event.metaKey
        || event.ctrlKey
        || event.altKey
        || document.querySelector('[role="dialog"][aria-modal="true"]')
        || event.target.matches("input, textarea, select, [contenteditable='true']")
      ) return;
      const key = event.key.toLowerCase();
      if (/^[1-4]$/.test(key) && question.type === "mcq" && !results.has(question.id)) {
        event.preventDefault();
        answer(String.fromCharCode(64 + Number(key)));
      } else if (key === "n" && index < pool.length - 1) {
        event.preventDefault();
        navigate(routeFor(index + 1));
      } else if (key === "p" && index > 0) {
        event.preventDefault();
        navigate(routeFor(index - 1));
      } else if (key === "s" || key === "b") {
        event.preventDefault();
        toggleSaved();
      }
    }
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  });

  if (!question) {
    return (
      <div className="study-shell">
        <Breadcrumbs items={[{ label: "Home", to: "/" }, { label: "Study" }]} />
        <section className="empty-panel"><div className="empty-copy"><div className="empty-symbol" aria-hidden="true">✓</div><h2>No questions match this selection</h2><p>Choose another category or filter.</p><div className="hero-actions"><Link className="button primary" to={descriptor.subject ? `/subject/${descriptor.subject}` : "/"}>Back to question bank</Link></div></div></section>
      </div>
    );
  }

  const progress = study.getProgress(question.id);
  const result = results.get(question.id);
  const revealed = reveals.has(question.id);
  const rating = ratings.get(question.id);
  const subject = questionSubject;

  return (
    <div className="study-shell" style={{ "--accent": subject.accent }}>
      <Breadcrumbs items={[
        { label: subject.title, to: `/subject/${encodeURIComponent(question.subject)}` },
        { label: questionChapter?.title || question.chapterTitle, to: `/subject/${encodeURIComponent(question.subject)}/chapter/${encodeURIComponent(question.chapter)}` },
        { label: title },
      ]} />
      <div className="study-layout">
        <aside className="study-sidebar" aria-label="Question navigator">
          <div className="study-sidebar-head"><span className="eyebrow">Questions</span><h2>{index + 1} of {formatNumber(pool.length)}</h2></div>
          <div className="question-rail">
            {railIndices(pool.length, index).map((railIndex) => {
              const railQuestion = pool[railIndex];
              const railProgress = study.getProgress(railQuestion.id);
              return (
                <button className="rail-button" type="button" key={railQuestion.id} aria-current={railIndex === index ? "true" : undefined} data-status={QuestionStatus({ question: railQuestion, result: results.get(railQuestion.id), revealed: reveals.has(railQuestion.id), progress: railProgress })} onClick={() => navigate(routeFor(railIndex))} aria-label={`Open question ${railIndex + 1}`}>{railIndex + 1}</button>
              );
            })}
          </div>
        </aside>

        <div className="study-main">
          <article className="question-card" aria-busy={busy}>
            <div className="question-card-head">
              <div className="question-meta">
                <span>{questionCategory.title}</span>
                <span className="meta-dot" />
                <span>{question.type === "mcq" ? "One best answer" : "Written answer"}</span>
                {question.difficulty && <><span className="meta-dot" /><span>{`${question.difficulty.charAt(0).toUpperCase()}${question.difficulty.slice(1)}`}</span></>}
              </div>
              <button className="save-button" type="button" aria-pressed={progress.saved} disabled={busy} onClick={toggleSaved}><span className="star" aria-hidden="true">{progress.saved ? "★" : "☆"}</span><span>{progress.saved ? "Saved" : "Save"}</span></button>
            </div>
            <p className="question-number">Question {index + 1} of {formatNumber(pool.length)} · Bank item {question.order}</p>
            <h1 className="question-prompt">{question.prompt}</h1>
            {question.type === "mcq"
              ? <McqQuestion question={question} result={result} onAnswer={answer} busy={busy} />
              : <WrittenQuestion question={question} revealed={revealed} rating={rating} onReveal={revealAnswer} onRate={rateAnswer} busy={busy} />}
          </article>
          <nav className="study-actions" aria-label="Question navigation">
            <button className="button secondary" type="button" disabled={index === 0} onClick={() => navigate(routeFor(index - 1))}>← Previous</button>
            <span className="keyboard-hint">Keys: 1–4 answer · N/P move · S save</span>
            <button className="button primary" type="button" disabled={index === pool.length - 1} onClick={() => navigate(routeFor(index + 1))}>Next →</button>
          </nav>
        </div>

        <aside className="study-context" aria-label="Session details">
          <section className="context-card"><h3>Current set</h3><p>{title}</p><div className="context-stat"><strong>{poolStats.completion}%</strong><span>completed</span></div><ProgressBar value={poolStats.completion} /></section>
          <section className="context-card"><h3>{study.catalogue.unitLabel(question.subject, 1)} progress</h3><p>{questionChapter?.title || question.chapterTitle}</p><div className="context-stat"><strong>{chapterStats.attempted}/{chapterStats.total}</strong><span>studied</span></div></section>
          <section className="context-card"><h3>How to answer</h3><p>{question.type === "mcq" ? "Choose one option. The explanation will show why each other option is incorrect." : "Think or write your answer first, then tick the checkbox to see the model answer."}</p></section>
          {question.source && <section className="context-card"><h3>Source</h3><p>{question.source}</p></section>}
        </aside>
      </div>
    </div>
  );
}
