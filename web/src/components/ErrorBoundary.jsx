import { Component } from "react";
import { AlertTriangle, RefreshCw } from "lucide-react";

export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error, info) {
    const scope = this.props.scope ? ` (${this.props.scope})` : "";
    console.error(`[FixLoop] Unexpected UI error${scope}:`, error, info?.componentStack || "");
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="error-boundary-card card card-pad" role="alert">
          <div className="empty-state">
            <div className="empty-icon" aria-hidden="true">
              <AlertTriangle size={24} />
            </div>
            <h2 className="empty-title">
              Something went wrong. Reload the page or try again.
            </h2>
            <p className="empty-text">
              The technical details were logged to the browser console.
            </p>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => window.location.reload()}
            >
              <RefreshCw size={15} />
              Reload
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
