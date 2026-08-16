export function emptyProgress(questionId) {
  return {
    questionId,
    questionRevision: 1,
    attemptCount: 0,
    correctCount: 0,
    wrongCount: 0,
    lastSelectedOption: null,
    lastIsCorrect: null,
    writtenRevealed: false,
    selfRating: null,
    saved: false,
    totalSeconds: 0,
    firstActivityAt: null,
    lastActivityAt: null,
    nextReviewAt: null,
    lastEventSeq: 0,
  };
}

export function isAttempted(progress) {
  return Boolean(progress && (progress.attemptCount > 0 || progress.writtenRevealed));
}

export function percentage(part, total) {
  return total ? Math.round((Number(part || 0) / Number(total)) * 100) : 0;
}

export function statsFor(questions, progressSource) {
  const getProgress = typeof progressSource === "function"
    ? progressSource
    : (questionId) => progressSource?.getProgress?.(questionId) || emptyProgress(questionId);
  const rows = questions.map((question) => getProgress(question.id) || emptyProgress(question.id));
  const attempted = rows.filter(isAttempted).length;
  const attempts = rows.reduce((sum, row) => sum + Number(row.attemptCount || 0), 0);
  const correctAttempts = rows.reduce((sum, row) => sum + Number(row.correctCount || 0), 0);
  const totalSeconds = rows.reduce((sum, row) => sum + Number(row.totalSeconds || 0), 0);
  const now = Math.floor(Date.now() / 1000);
  return {
    total: questions.length,
    attempted,
    remaining: Math.max(0, questions.length - attempted),
    saved: rows.filter((row) => row.saved).length,
    correct: rows.filter((row) => row.attemptCount > 0 && row.lastIsCorrect === true).length,
    wrong: rows.filter((row) => row.attemptCount > 0 && row.lastIsCorrect === false).length,
    due: rows.filter((row) => row.nextReviewAt && row.nextReviewAt <= now).length,
    confident: rows.filter((row) => row.selfRating === 2).length,
    attempts,
    correctAttempts,
    accuracy: percentage(correctAttempts, attempts),
    completion: percentage(attempted, questions.length),
    totalSeconds,
  };
}

export function dateKeyFromSeconds(seconds) {
  const indiaOffsetMilliseconds = 5.5 * 60 * 60 * 1000;
  return new Date((Number(seconds) * 1000) + indiaOffsetMilliseconds).toISOString().slice(0, 10);
}

export function recentDateKeys(dayCount) {
  const indiaOffsetMilliseconds = 5.5 * 60 * 60 * 1000;
  const today = new Date(Date.now() + indiaOffsetMilliseconds);
  const keys = [];
  for (let offset = Math.max(0, dayCount - 1); offset >= 0; offset -= 1) {
    const date = new Date(today);
    date.setUTCDate(today.getUTCDate() - offset);
    keys.push(date.toISOString().slice(0, 10));
  }
  return keys;
}

export function activityByDay(store) {
  const activity = new Map();
  for (const row of store?.dailyActivity || []) {
    activity.set(row.day, {
      count: Number(row.count || 0),
      correct: Number(row.correct || 0),
    });
  }
  for (const event of store?.pendingEvents?.() || []) {
    if (event.type !== "mcq_submitted" && event.type !== "written_revealed") continue;
    const day = dateKeyFromSeconds(event.occurredAt);
    const current = activity.get(day) || { count: 0, correct: 0 };
    current.count += 1;
    if (event.type === "mcq_submitted" && event.payload?.isCorrect) current.correct += 1;
    activity.set(day, current);
  }
  return activity;
}

export function computeStreak(store, maximumDays = 366) {
  const activity = activityByDay(store);
  const keys = recentDateKeys(maximumDays).reverse();
  let cursor = activity.get(keys[0])?.count ? 0 : 1;
  let streak = 0;
  for (; cursor < keys.length; cursor += 1) {
    if (!activity.get(keys[cursor])?.count) break;
    streak += 1;
  }
  return streak;
}

export function formatStudyTime(totalSeconds) {
  const seconds = Math.max(0, Number(totalSeconds || 0));
  if (seconds < 60) return `${Math.round(seconds)} sec`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  return remainingMinutes ? `${hours} hr ${remainingMinutes} min` : `${hours} hr`;
}
