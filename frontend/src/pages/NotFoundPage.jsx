import { Link } from "react-router-dom";

export function NotFoundPage() {
  return (
    <div className="view-shell">
      <section className="empty-panel" aria-labelledby="not-found-heading">
        <div className="empty-copy">
          <div className="empty-symbol" aria-hidden="true">?</div>
          <h1 id="not-found-heading">This page was not found.</h1>
          <p>The link may be incomplete, or the question set may have changed.</p>
          <div className="hero-actions">
            <Link className="button primary" to="/">Go to home</Link>
          </div>
        </div>
      </section>
    </div>
  );
}

export default NotFoundPage;
