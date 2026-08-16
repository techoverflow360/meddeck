import { useState } from "react";

const USERNAME_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9._-]{3,30}[A-Za-z0-9])$/;

function BrandMark() {
  return <span className="brand-mark" aria-hidden="true"><span /><span /><span /></span>;
}

export function AuthPage({ auth }) {
  const [mode, setMode] = useState("login");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState("");

  if (auth.status === "checking") {
    return (
      <main className="auth-view">
        <div className="auth-shell auth-checking">
          <section className="auth-brand-panel" aria-hidden="true">
            <div className="auth-brand-lockup"><BrandMark /><strong>MedDeck</strong></div>
            <div><span className="eyebrow">Second Year MBBS</span><h1>Questions, answers and progress in one place.</h1></div>
            <p>Your progress is linked to your account.</p>
          </section>
          <section className="auth-card" aria-live="polite">
            <span className="auth-spinner" aria-hidden="true" />
            <span className="eyebrow">Account</span>
            <h2>Checking your session</h2>
            <p>Please wait.</p>
          </section>
        </div>
      </main>
    );
  }

  const registering = mode === "register";

  function switchMode(nextMode) {
    setMode(nextMode);
    setFormError("");
    auth.clearError?.();
    setPassword("");
    setConfirmPassword("");
  }

  async function submit(event) {
    event.preventDefault();
    const normalizedUsername = username.normalize("NFKC").trim();
    if (!USERNAME_PATTERN.test(normalizedUsername)) {
      setFormError("Username must be 5–32 characters and start and end with a letter or number.");
      return;
    }
    const passwordLength = [...password].length;
    if (passwordLength < 5 || passwordLength > 128) {
      setFormError("Password must be 5–128 characters.");
      return;
    }
    if (registering && password !== confirmPassword) {
      setFormError("The passwords do not match.");
      return;
    }
    setBusy(true);
    setFormError("");
    try {
      if (registering) await auth.register(normalizedUsername, password);
      else await auth.login(normalizedUsername, password);
    } catch (error) {
      setFormError(error.message || "Unable to sign in. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth-view">
      <div className="auth-shell">
        <section className="auth-brand-panel">
          <div className="auth-brand-lockup"><BrandMark /><strong>MedDeck</strong></div>
          <div className="auth-promise">
            <span className="eyebrow">Second Year MBBS</span>
            <h1>Study questions and keep your progress.</h1>
            <p>Use one account on your phone, tablet or computer.</p>
          </div>
          <div className="auth-benefits" aria-label="Account benefits">
            <span><b aria-hidden="true">✓</b> Organised question banks for focused MBBS revision</span>
            <span><b aria-hidden="true">✓</b> Answers and option-by-option explanations</span>
            <span><b aria-hidden="true">✓</b> Progress saved to your account</span>
          </div>
        </section>

        <section className="auth-card" aria-labelledby="auth-title">
          <div className="auth-mobile-brand"><BrandMark /><strong>MedDeck</strong></div>
          <span className="eyebrow">{registering ? "New account" : "Account access"}</span>
          <h2 id="auth-title">{registering ? "Create your account" : "Sign in"}</h2>
          <p className="auth-intro">{registering ? "Choose a unique username and password." : "Enter your username and password to continue."}</p>

          <div className="auth-tabs" role="tablist" aria-label="Account options">
            <button type="button" role="tab" aria-selected={!registering} onClick={() => switchMode("login")}>Sign in</button>
            <button type="button" role="tab" aria-selected={registering} onClick={() => switchMode("register")}>Create account</button>
          </div>

          {(formError || auth.error) && <div className="auth-alert" role="alert">{formError || auth.error}</div>}

          <form className="auth-form" onSubmit={submit} noValidate>
            <label className="auth-field">
              <span>Username</span>
              <input value={username} onChange={(event) => setUsername(event.target.value)} type="text" inputMode="text" autoCapitalize="none" autoComplete="username" spellCheck="false" minLength="5" maxLength="32" required />
              <small>5–32 characters. Use letters, numbers, dot, underscore or hyphen.</small>
            </label>

            <label className="auth-field">
              <span>Password</span>
              <span className="password-control">
                <input value={password} onChange={(event) => setPassword(event.target.value)} type={showPassword ? "text" : "password"} autoComplete={registering ? "new-password" : "current-password"} minLength="5" maxLength="128" required />
                <button className="password-toggle" type="button" onClick={() => setShowPassword((shown) => !shown)} aria-pressed={showPassword}>{showPassword ? "Hide" : "Show"}</button>
              </span>
              <small>5–128 characters.</small>
            </label>

            {registering && (
              <label className="auth-field">
                <span>Confirm password</span>
                <input value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} type={showPassword ? "text" : "password"} autoComplete="new-password" minLength="5" maxLength="128" required />
              </label>
            )}

            <button className="button primary auth-submit" type="submit" disabled={busy}>
              {busy && <span className="button-spinner" aria-hidden="true" />}
              {busy ? (registering ? "Creating account…" : "Signing in…") : (registering ? "Create account" : "Sign in")}
            </button>
          </form>

          {auth.retry && <button className="auth-retry" type="button" onClick={auth.retry}>Try connecting again</button>}
          <p className="auth-footnote">Do not share your password with anyone.</p>
        </section>
      </div>
    </main>
  );
}
