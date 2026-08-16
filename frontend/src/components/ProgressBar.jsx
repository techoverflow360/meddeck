export function ProgressBar({ value, label }) {
  const progress = Math.max(0, Math.min(100, Number(value || 0)));
  return (
    <div className="progress-track" role="progressbar" aria-label={label || `${progress}% complete`} aria-valuemin="0" aria-valuemax="100" aria-valuenow={progress}>
      <span style={{ "--progress": `${progress}%` }} />
    </div>
  );
}
