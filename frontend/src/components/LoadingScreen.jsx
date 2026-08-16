export function LoadingScreen({ title = "Loading your question bank", message = "Restoring your saved progress." }) {
  return (
    <section className="loading-view shell" aria-live="polite">
      <div className="loading-copy">
        <span className="eyebrow">MedDeck</span>
        <h1>{title}</h1>
        <p>{message}</p>
      </div>
      <div className="loading-stack" aria-hidden="true"><span /><span /><span /></div>
    </section>
  );
}
