export function ErrorScreen({ title = "Unable to load MedDeck", message, onRetry }) {
  return (
    <main className="view-shell">
      <section className="empty-panel" role="alert">
        <div className="empty-copy">
          <div className="empty-symbol" aria-hidden="true">!</div>
          <h2>{title}</h2>
          <p>{message || "Check your connection and try again."}</p>
          {onRetry && <div className="hero-actions"><button className="button primary" type="button" onClick={onRetry}>Try again</button></div>}
        </div>
      </section>
    </main>
  );
}
