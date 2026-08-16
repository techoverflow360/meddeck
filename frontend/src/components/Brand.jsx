import { Link } from "react-router-dom";

export function Brand({ compact = false }) {
  return (
    <Link className={compact ? "auth-mobile-brand brand-link" : "brand brand-link"} to="/" aria-label="Go to MedDeck home">
      <span className="brand-mark" aria-hidden="true"><span /><span /><span /></span>
      <span className="brand-copy">
        <strong>MedDeck</strong>
        {!compact && <small>Second Year MBBS Question Bank</small>}
      </span>
    </Link>
  );
}
