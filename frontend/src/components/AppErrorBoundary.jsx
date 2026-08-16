import { Component } from "react";

export class AppErrorBoundary extends Component {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error) {
    console.error("MedDeck could not render the page.", error);
  }

  render() {
    if (this.state.failed) {
      return (
        <main className="startup-fallback fatal-screen" role="alert">
          <strong>MedDeck could not load this page</strong>
          <p>Refresh the page. Your saved progress will not be removed.</p>
          <button type="button" onClick={() => window.location.reload()}>Refresh MedDeck</button>
        </main>
      );
    }
    return this.props.children;
  }
}
