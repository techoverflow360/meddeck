import { useEffect, useRef, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { formatNumber } from "../config.js";
import { useAuth } from "../context/AuthContext.jsx";
import { useStudy } from "../context/StudyContext.jsx";
import { Brand } from "./Brand.jsx";
import { Modal } from "./Modal.jsx";
import { useToast } from "./ToastProvider.jsx";

function NavItem({ to, icon, children, count }) {
  return (
    <NavLink className="utility-link" to={to}>
      <span className="utility-icon" aria-hidden="true">{icon}</span>
      <span>{children}</span>
      {count !== undefined && <span className="nav-count">{formatNumber(count)}</span>}
    </NavLink>
  );
}

function titleForRoute(pathname, catalogue) {
  const segments = pathname.split("/").filter(Boolean).map((segment) => decodeURIComponent(segment));
  if (!segments.length) return "MedDeck | Second Year MBBS Question Bank";
  if (segments[0] === "dashboard") return "Progress dashboard | MedDeck";
  if (segments[0] === "saved") return "Saved questions | MedDeck";
  if (segments[0] === "study") return "Study questions | MedDeck";
  const subject = catalogue.getSubject(segments[1]);
  if (segments[0] === "subject" && subject) {
    if (segments[2] === "chapter" && segments[3]) {
      const chapter = catalogue.getChapter(subject.id, segments[3]);
      return `${chapter?.title || "Question bank"} | MedDeck`;
    }
    return `${subject.title} | MedDeck`;
  }
  return "Page not found | MedDeck";
}

export function AppLayout() {
  const auth = useAuth();
  const study = useStudy();
  const { notify } = useToast();
  const location = useLocation();
  const [accountOpen, setAccountOpen] = useState(false);
  const [dataOpen, setDataOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const importInput = useRef(null);
  const mainRef = useRef(null);
  const previousPath = useRef("");
  const savedCount = study.questions.filter((question) => study.getProgress(question.id).saved).length;
  const subjects = study.catalogue.subjects;
  const activeSubject = location.pathname.startsWith("/subject/")
    ? location.pathname.split("/")[2]
    : new URLSearchParams(location.search).get("subject");
  const initial = Array.from(auth.user?.username || "M")[0]?.toUpperCase() || "M";

  function openDataDialog() {
    setAccountOpen(false);
    setDataOpen(true);
  }

  function openAccountDialog() {
    setDataOpen(false);
    setAccountOpen(true);
  }

  function skipToContent(event) {
    event.preventDefault();
    mainRef.current?.focus({ preventScroll: true });
    mainRef.current?.scrollIntoView({ block: "start", behavior: "auto" });
  }

  useEffect(() => {
    document.title = titleForRoute(location.pathname, study.catalogue);
    const priorPath = previousPath.current;
    previousPath.current = location.pathname;
    if (priorPath === location.pathname && location.pathname === "/study") return;
    window.scrollTo({ top: 0, behavior: "auto" });
    requestAnimationFrame(() => mainRef.current?.focus({ preventScroll: true }));
  }, [location.pathname, location.search, study.catalogue]);

  useEffect(() => {
    setAccountOpen(false);
    setDataOpen(false);
  }, [location.pathname, location.search]);

  async function downloadBackup() {
    setBusy(true);
    try {
      const payload = await study.exportBackup();
      const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }));
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `meddeck-backup-${new Date().toISOString().slice(0, 10)}.json`;
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      notify("Backup downloaded.");
    } catch (error) {
      notify(error.message || "The backup could not be downloaded.");
    } finally {
      setBusy(false);
    }
  }

  async function restoreBackup(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    setBusy(true);
    try {
      const count = await study.importBackup(JSON.parse(await file.text()));
      notify(`${formatNumber(count)} records restored.`);
    } catch (error) {
      notify(error.message || "This backup could not be restored.");
    } finally {
      setBusy(false);
      event.target.value = "";
    }
  }

  async function signOut() {
    setBusy(true);
    try {
      await auth.logout();
      setAccountOpen(false);
    } catch (error) {
      notify(error.message || "Sign out failed. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="app-shell">
      <a className="skip-link" href="/" onClick={skipToContent}>Skip to study content</a>
      <header className="site-header">
        <div className="brand-row shell">
          <Brand />
          <nav className="utility-nav" aria-label="Study tools">
            <NavItem to="/dashboard" icon="▦">Dashboard</NavItem>
            <NavItem to="/saved" icon="☆" count={savedCount}>Saved</NavItem>
            <button className="sync-pill" data-state={study.syncState} type="button" onClick={openDataDialog} aria-label="Open progress and backup settings">
              <span className="sync-dot" aria-hidden="true" />
              <span>{study.syncMessage}</span>
            </button>
            <button className="account-button" type="button" onClick={openAccountDialog} aria-label="Open account settings">
              <span className="account-avatar" aria-hidden="true">{initial}</span>
              <span className="account-name">{auth.user?.username}</span>
            </button>
          </nav>
        </div>
        <nav className="subject-nav shell" aria-label="Subjects" style={{ "--subject-count": Math.max(1, subjects.length) }}>
          {subjects.map((subject) => {
            return (
              <NavLink
                className={`subject-tab ${subject.className}`}
                to={`/subject/${encodeURIComponent(subject.id)}`}
                key={subject.id}
                aria-current={activeSubject === subject.id ? "page" : undefined}
                style={{ "--subject": subject.accent, "--subject-soft": subject.softAccent }}
              >
                <span className="subject-glyph" aria-hidden="true">{subject.short}</span>
                <span><strong>{subject.title}</strong><small>{formatNumber(subject.questionCount)} questions</small></span>
              </NavLink>
            );
          })}
        </nav>
      </header>

      <main ref={mainRef} className="app-main" id="main-content" tabIndex="-1"><Outlet /></main>

      <nav className="mobile-nav" aria-label="Mobile study tools">
        <NavLink to="/" end><span aria-hidden="true">⌂</span>Home</NavLink>
        <NavLink to="/dashboard"><span aria-hidden="true">▦</span>Progress</NavLink>
        <NavLink to="/saved"><span aria-hidden="true">☆</span>Saved</NavLink>
        <button type="button" onClick={openDataDialog}><span aria-hidden="true">↻</span>Sync</button>
        <button type="button" onClick={openAccountDialog}><span aria-hidden="true">●</span>Account</button>
      </nav>

      <Modal open={dataOpen} onClose={() => setDataOpen(false)} title="Progress and backup" eyebrow="Your study record">
        <div className="protection-grid">
          <article className="protection-card"><span>Cloud</span><strong>{study.syncState === "synced" ? "Progress saved" : study.syncMessage}</strong></article>
          <article className="protection-card"><span>Waiting</span><strong>{study.store?.pendingEvents?.().length || 0} changes</strong></article>
          <article className="protection-card"><span>Account</span><strong>{auth.user?.username}</strong></article>
        </div>
        <div className="dialog-section">
          <h3>Backup file</h3>
          <p>Download a copy of your study history, or restore a previous MedDeck backup.</p>
          <div className="dialog-actions">
            <button className="button primary" type="button" disabled={busy} onClick={downloadBackup}>Download backup</button>
            <button className="button secondary" type="button" disabled={busy} onClick={() => importInput.current?.click()}>Restore backup</button>
            <input ref={importInput} type="file" accept="application/json,.json" hidden onChange={restoreBackup} />
          </div>
        </div>
      </Modal>

      <Modal open={accountOpen} onClose={() => setAccountOpen(false)} title="Account" eyebrow="MedDeck account" account>
        <div className="account-summary">
          <span className="account-summary-avatar" aria-hidden="true">{initial}</span>
          <div><strong>{auth.user?.username}</strong><span>Progress saved online</span></div>
        </div>
        <p className="account-note">Your answers, saved questions and dashboard are connected to this account.</p>
        <div className="dialog-actions account-actions"><button className="button secondary" type="button" disabled={busy} onClick={signOut}>Sign out</button></div>
      </Modal>
    </div>
  );
}
